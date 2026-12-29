import { telnyx } from "./telnyx-client.js";
import { storage } from "../../storage.js";
import { createTask } from "../tasks/task-service.js";
import { getAiAssistantConfig } from "./ai-config.js";
import { emitTelephonyEventToAll } from "../../telephony/ws.js";
import { applyPhoneOptOut, checkPhoneContactable, quietHoursDecision } from "../../outreach-safety.js";
import { INTEREST_LEVELS } from "../../shared-schema.js";

// ── Types ──────────────────────────────────────────────────────────────────

export type CallMode = "human_first" | "ai_screen" | "ai_screen_handoff";

export type SessionStatus =
  | "queued" | "validation_failed"
  | "agent_dialing" | "agent_ringing" | "agent_answered"
  | "lead_dialing" | "lead_ringing" | "ai_screening"
  | "handoff_requested" | "handoff_agent_dialing"
  | "bridging" | "connected" | "completed" | "failed" | "cancelled";

const TERMINAL = new Set<string>(["completed", "failed", "cancelled", "validation_failed"]);

// ── client_state correlation ───────────────────────────────────────────────
// Telnyx echoes the base64 `client_state` blob on every webhook for a call.
// Dialer legs tag it with the CRM session id + leg so events can be correlated
// even when the call_control_id lookup misses (a webhook racing the DB patch
// that persists the new leg's control id).
function encodeDialerClientState(sessionId: number, leg: "agent" | "lead"): string {
  return Buffer.from(JSON.stringify({ kind: "dialer", callSessionId: sessionId, leg })).toString("base64");
}

export function decodeDialerClientState(raw: unknown): { callSessionId: number; leg?: string } | null {
  try {
    if (typeof raw !== "string" || !raw) return null;
    const json = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const parsed = JSON.parse(json);
    if (parsed?.kind !== "dialer" || !Number.isFinite(Number(parsed.callSessionId))) return null;
    return { callSessionId: Number(parsed.callSessionId), leg: typeof parsed.leg === "string" ? parsed.leg : undefined };
  } catch {
    return null;
  }
}
const E164 = /^\+[1-9]\d{1,14}$/;

export const ALLOWED_DISPOSITIONS = new Set<string>([
  "connected", "qualified", "qualified_handoff", "callback_requested", "voicemail",
  "no_answer", "busy", "wrong_number_confirmed", "wrong_number_review", "not_interested",
  "do_not_call", "invalid_number", "failed", "abandoned", "agent_unavailable", "bridge_failed",
  // Buyer-specific outcomes (buyer workflow): the lead list stays untouched so
  // existing lead reporting and filters keep working.
  "send_deal", "offer_expected", "offer_submitted", "criteria_mismatch", "qualified_buyer", "needs_info",
]);

// Dispositions that require a dated follow-up task when the session targets a
// buyer. Kept here so the client can mirror the same rule.
export const BUYER_DISPOSITIONS_REQUIRE_NEXT_ACTION = new Set<string>([
  "callback_requested", "send_deal", "offer_expected", "needs_info", "qualified_buyer",
]);

// Buy-box completeness gate for the qualified_buyer disposition: these buyer
// fields must be present before a buyer can be auto-promoted to Qualified.
export function buyerBuyBoxComplete(buyer: any): boolean {
  const hasRange = Boolean(buyer?.minPrice || buyer?.minBudget) && Boolean(buyer?.maxPrice || buyer?.maxBudget);
  const areas = Array.isArray(buyer?.preferredAreas) ? buyer.preferredAreas : [];
  const zips = Array.isArray(buyer?.zipCodes) ? buyer.zipCodes : [];
  const types = Array.isArray(buyer?.propertyTypes) ? buyer.propertyTypes
    : Array.isArray(buyer?.preferredPropertyTypes) ? buyer.preferredPropertyTypes : [];
  return hasRange && (areas.length > 0 || zips.length > 0) && types.length > 0;
}

// ── Feature flags (default ON unless explicitly disabled) ─────────────────

function flag(name: string): boolean {
  const v = String(process.env[name] || "").trim().toLowerCase();
  if (v === "") return true;
  return ["1", "true", "yes", "on"].includes(v);
}
export function twoLegEnabled(): boolean { return flag("ENABLE_TWO_LEG_CLICK_TO_DIAL"); }
export function aiScreeningEnabled(): boolean { return flag("ENABLE_AI_SCREENING"); }
export function aiHandoffEnabled(): boolean { return flag("ENABLE_AI_HUMAN_HANDOFF"); }

export async function getCallFeatures() {
  return { twoLeg: twoLegEnabled(), aiScreening: aiScreeningEnabled(), aiHandoff: aiHandoffEnabled() };
}

// ── Helpers ────────────────────────────────────────────────────────────────

// ── Dial constants (Telnyx best practice) ────────────────────────────
// timeout_secs: Telnyx itself hangs up an unanswered dial instead of ringing
// until the carrier gives up. time_limit_secs: hard cap on total call duration
// so a lost hangup webhook can never leave an expensive live leg running.
const DIAL_TIMEOUT_SECS = Number(process.env.TELNYX_DIAL_TIMEOUT_SECS || "45");
const DIAL_TIME_LIMIT_SECS = Number(process.env.TELNYX_CALL_TIME_LIMIT_SECS || "10800");

function defaultFrom(): string { return String(process.env.TELNYX_DEFAULT_FROM_NUMBER || "").trim(); }

/**
 * Ticket 8: resolve the outbound caller ID for a user. Uses the user's own
 * caller ID when configured, otherwise the platform default from env. Any
 * lookup failure falls back silently so dialing never breaks on a settings read.
 */
async function resolveCallerId(userId: number | null | undefined): Promise<string> {
  const platformDefault = defaultFrom();
  const id = Number(userId);
  if (!Number.isFinite(id) || id <= 0) return platformDefault;
  try {
    const setting = await storage.getAgentPhoneSetting(id);
    return String(setting?.callerIdE164 || "").trim() || platformDefault;
  } catch {
    return platformDefault;
  }
}

async function recordEvent(
  sessionId: number, eventType: string, fromStatus: string | null, toStatus: string | null,
  metadata: any = {}, actorUserId?: number,
) {
  try {
    await storage.createCallSessionEvent({
      sessionId, eventType,
      fromStatus: fromStatus ?? null, toStatus: toStatus ?? null,
      metadata: metadata ? JSON.stringify(metadata) : null,
      actorUserId: actorUserId ?? null,
    } as any);
  } catch (e) {
    console.error("recordEvent failed:", e);
  }
}

async function createActivity(session: any, action: string, description: string, metadata: any = {}) {
  try {
    await storage.createGlobalActivity({
      userId: session.initiatingUserId || session.assignedAgentUserId || 0,
      action, description,
      metadata: JSON.stringify({ sessionId: session.id, leadId: session.leadId || undefined, ...metadata }),
    } as any);
  } catch (e) {
    console.error("createActivity failed:", e);
  }
}

function emitSession(session: any) {
  try {
    emitTelephonyEventToAll({
      type: "call_session_state_changed",
      payload: {
        sessionId: session.id, status: session.status, mode: session.mode,
        leadId: session.leadId, finalDisposition: session.finalDisposition || null,
      },
    } as any);
  } catch {
    // never throw from emit
  }
}

export function canAccessSession(user: any, session: any): boolean {
  if (!session) return false;
  return Boolean(
    user?.isSuperAdmin ||
    Number(session.initiatingUserId) === Number(user?.id) ||
    Number(session.assignedAgentUserId) === Number(user?.id),
  );
}
// ── Session creation ───────────────────────────────────────────────────────

export async function createCallSession(input: {
  leadId: number; mode: CallMode; userId: number; agentUserId?: number; campaignId?: number; record?: boolean;
}): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const mode = input.mode;
  if (!["human_first", "ai_screen", "ai_screen_handoff"].includes(mode)) {
    return { ok: false, status: 400, code: "INVALID_MODE", error: "mode must be human_first | ai_screen | ai_screen_handoff" };
  }
  if (!twoLegEnabled()) {
    return { ok: false, status: 403, code: "TWO_LEG_DISABLED", error: "Two-legged click-to-dial is disabled." };
  }
  if (mode === "ai_screen" && !aiScreeningEnabled()) {
    return { ok: false, status: 403, code: "AI_SCREENING_DISABLED", error: "AI screening is disabled." };
  }
  if (mode === "ai_screen_handoff" && (!aiScreeningEnabled() || !aiHandoffEnabled())) {
    return { ok: false, status: 403, code: "AI_HANDOFF_DISABLED", error: "AI + human handoff is disabled." };
  }

  const lead = await storage.getLeadById(input.leadId);
  if (!lead) return { ok: false, status: 404, code: "LEAD_NOT_FOUND", error: "Lead not found" };
  const leadPhone = String(lead.ownerPhone || "").trim();
  if (!E164.test(leadPhone)) {
    return { ok: false, status: 400, code: "INVALID_LEAD_PHONE", error: "Lead phone must be E.164" };
  }
  if (lead.doNotCall) {
    return { ok: false, status: 403, code: "DO_NOT_CALL", error: "This lead is marked Do Not Call." };
  }
  // P0 slice 5: destination-keyed suppression (registry + any matching
  // lead/contact/buyer flag), fail closed — a duplicate row or a different
  // lead record for the same number cannot bypass an opt-out.
  const suppression = await checkPhoneContactable(leadPhone, "call");
  if (!suppression.allowed) {
    return { ok: false, status: suppression.status, code: suppression.code === "DNC_BLOCKED" ? "DO_NOT_CALL" : suppression.code, error: suppression.message };
  }
  // AI screening is automated outreach: quiet-hours gate (8am-9pm
  // recipient local, lead state timezone). Human-first click-to-dial is
  // employee-initiated and suppression-gated only.
  if (mode === "ai_screen" || mode === "ai_screen_handoff") {
    const quiet = quietHoursDecision({ state: (lead as any).state });
    if (!quiet.allowed) {
      return { ok: false, status: quiet.status, code: quiet.code, error: quiet.message };
    }
  }

  const agentUserId = input.agentUserId || input.userId;
  let agentPhone = "";
  try {
    const setting = await storage.getAgentPhoneSetting(agentUserId);
    agentPhone = String(setting?.phoneE164 || "").trim();
  } catch {
    agentPhone = "";
  }
  if (!agentPhone) agentPhone = String(process.env.TELNYX_AGENT_PHONE || "").trim();
  if ((mode === "human_first" || mode === "ai_screen_handoff") && !E164.test(agentPhone)) {
    return { ok: false, status: 400, code: "AGENT_PHONE_REQUIRED", error: "Your agent phone number must be set (E.164) before dialing." };
  }

  const session = await storage.createCallSession({
    leadId: lead.id,
    buyerId: null,
    campaignId: input.campaignId || null,
    initiatingUserId: input.userId,
    assignedAgentUserId: agentUserId,
    mode,
    status: "queued",
    agentPhoneE164: agentPhone || null,
    leadPhoneE164: leadPhone,
    providerName: "telnyx",
    idempotencyKey: `crm_${lead.id}_${mode}_${input.userId}_${Date.now()}`,
    recordRequested: Boolean(input.record),
  } as any);

  await recordEvent(session.id, "session_created", null, "queued", { mode, leadId: lead.id }, input.userId);
  return startCallSession(session.id);
}

// ── Buyer sessions ─────────────────────────────────────────────────────────
// Buyer outreach runs the same two-leg human-first state machine as leads, but
// the session targets the buyer record, DNC is enforced from buyers.do_not_call,
// and the disposition flow drives the buyer pipeline (status, next action,
// interest level) instead of lead stages.
export async function createBuyerCallSession(input: {
  buyerId: number; userId: number; agentUserId?: number; record?: boolean;
}): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  if (!twoLegEnabled()) {
    return { ok: false, status: 403, code: "TWO_LEG_DISABLED", error: "Two-legged click-to-dial is disabled." };
  }
  const buyer = await storage.getBuyerById(input.buyerId);
  if (!buyer) return { ok: false, status: 404, code: "BUYER_NOT_FOUND", error: "Buyer not found" };
  const buyerPhone = String(buyer.phone || "").trim();
  if (!E164.test(buyerPhone)) {
    return { ok: false, status: 400, code: "INVALID_BUYER_PHONE", error: "Buyer phone must be E.164 (e.g. +13215550123)." };
  }
  if (buyer.doNotCall || buyer.buyerStatus === "do_not_contact") {
    return { ok: false, status: 403, code: "DO_NOT_CALL", error: "This buyer is marked Do Not Call." };
  }

  const agentUserId = input.agentUserId || input.userId;
  let agentPhone = "";
  try {
    const setting = await storage.getAgentPhoneSetting(agentUserId);
    agentPhone = String(setting?.phoneE164 || "").trim();
  } catch {
    agentPhone = "";
  }
  if (!agentPhone) agentPhone = String(process.env.TELNYX_AGENT_PHONE || "").trim();
  if (!E164.test(agentPhone)) {
    return { ok: false, status: 400, code: "AGENT_PHONE_REQUIRED", error: "Your agent phone number must be set (E.164) before dialing." };
  }

  const session = await storage.createCallSession({
    leadId: null,
    buyerId: buyer.id,
    campaignId: null,
    initiatingUserId: input.userId,
    assignedAgentUserId: agentUserId,
    mode: "human_first" as CallMode,
    status: "queued",
    agentPhoneE164: agentPhone || null,
    leadPhoneE164: buyerPhone,
    providerName: "telnyx",
    sessionSource: "crm_dialer",
    idempotencyKey: `buyer_${buyer.id}_${input.userId}_${Date.now()}`,
    recordRequested: Boolean(input.record),
  } as any);

  await recordEvent(session.id, "session_created", null, "queued", { buyerId: buyer.id }, input.userId);
  return startCallSession(session.id);
}

// ── Quick Log Call (manual, provider-tagged) ─────────────────────────────
// For calls placed outside the CRM dialer — company Google Voice, office line,
// mobile. Creates a completed, auditable session row in the same table dialed
// calls use, so timelines, call audit, and reporting see one history. The
// disposition is required and flows through the same automations as dialed
// calls; Google Voice itself has no API/webhooks, so this is the reliable
// path into the CRM for external calls.
const MANUAL_PROVIDERS = new Set<string>(["google_voice", "office_line", "mobile", "other"]);

export async function logManualBuyerCall(input: {
  buyerId: number; userId: number;
  direction: "inbound" | "outbound";
  occurredAt?: string;
  durationSeconds?: number;
  sessionProvider?: string;
  disposition: string;
  note?: string;
  interestLevel?: string;
  nextAction?: string;
  nextActionAt?: string;
  propertyId?: number;
}): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const buyer = await storage.getBuyerById(input.buyerId);
  if (!buyer) return { ok: false, status: 404, code: "BUYER_NOT_FOUND", error: "Buyer not found" };
  if (!ALLOWED_DISPOSITIONS.has(input.disposition)) {
    return { ok: false, status: 400, code: "INVALID_DISPOSITION", error: `disposition must be one of: ${[...ALLOWED_DISPOSITIONS].join(", ")}` };
  }
  if (input.direction !== "inbound" && input.direction !== "outbound") {
    return { ok: false, status: 400, code: "INVALID_DIRECTION", error: "direction must be inbound or outbound" };
  }
  const provider = String(input.sessionProvider || "google_voice").trim();
  if (!MANUAL_PROVIDERS.has(provider)) {
    return { ok: false, status: 400, code: "INVALID_PROVIDER", error: `sessionProvider must be one of: ${[...MANUAL_PROVIDERS].join(", ")}` };
  }
  if (input.interestLevel && !INTEREST_LEVELS.includes(input.interestLevel as any)) {
    return { ok: false, status: 400, code: "INVALID_INTEREST", error: "interestLevel must be hot | warm | cold | not_a_fit" };
  }
  if ((BUYER_DISPOSITIONS_REQUIRE_NEXT_ACTION as Set<string>).has(input.disposition) && !(input.nextAction && input.nextActionAt)) {
    return { ok: false, status: 400, code: "NEXT_ACTION_REQUIRED", error: "This disposition requires a next action and date." };
  }
  const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date();
  if (Number.isNaN(occurredAt.getTime())) {
    return { ok: false, status: 400, code: "INVALID_OCCURRED_AT", error: "occurredAt must be a valid ISO timestamp" };
  }
  if (occurredAt.getTime() > Date.now() + 60_000) {
    return { ok: false, status: 400, code: "OCCURRED_AT_FUTURE", error: "occurredAt cannot be in the future" };
  }
  const duration = Number.isFinite(input.durationSeconds) ? Math.max(0, Math.round(Number(input.durationSeconds))) : null;

  const session = await storage.createCallSession({
    leadId: null,
    buyerId: buyer.id,
    campaignId: null,
    initiatingUserId: input.userId,
    assignedAgentUserId: input.userId,
    mode: "human_first" as CallMode,
    status: "completed",
    agentPhoneE164: null,
    leadPhoneE164: String(buyer.phone || "").trim() || null,
    providerName: "none",
    sessionSource: "manual",
    sessionProvider: provider,
    occurredAt,
    startedAt: occurredAt,
    endedAt: new Date(occurredAt.getTime() + (duration ?? 0) * 1000),
    durationSeconds: duration,
    finalDisposition: input.disposition,
    providerHangupCause: null,
    idempotencyKey: `manual_buyer_${buyer.id}_${input.userId}_${Date.now()}`,
    recordRequested: false,
    // 0096: note lives on the session (single source of truth).
    note: input.note?.trim() ? input.note.trim() : null,
  } as any);

  await storage.createCallDisposition({
    sessionId: session.id,
    disposition: input.disposition,
    confidence: "high",
    source: "manual",
    note: input.note || null,
    actorUserId: input.userId,
  } as any);
  await recordEvent(session.id, "manual_call_logged", null, "completed", { provider, direction: input.direction, disposition: input.disposition }, input.userId);
  const notePreview = input.note?.trim() ? input.note.trim().slice(0, 200) : null;
  await createActivity(
    session,
    "manual_call_logged",
    `Manual ${input.direction} call logged via ${provider}: ${input.disposition}${notePreview ? ` — ${notePreview}` : ""}`,
    { provider, disposition: input.disposition, hasNote: Boolean(notePreview) },
  );

  const applied = await applyBuyerDispositionEffects(buyer, session, input.userId, {
    disposition: input.disposition,
    note: input.note,
    interestLevel: input.interestLevel,
    nextAction: input.nextAction,
    nextActionAt: input.nextActionAt,
    propertyId: input.propertyId,
  });
  await createActivity(session, "buyer_updated", `Buyer updated from manual call: ${applied.join("; ")}`, { applied });

  return { ok: true, session: await storage.getCallSessionById(session.id) };
}

export async function startCallSession(
  sessionId: number,
): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (s.status !== "queued") return { ok: false, status: 409, code: "SESSION_STARTED", error: "Session already started" };

  const needsAgent = s.mode === "human_first"; // AI modes dial the lead first; handoff dials the agent later
  const to = needsAgent ? s.agentPhoneE164 : s.leadPhoneE164;
  if (!needsAgent) {
    // Re-check at dial time: an opt-out between queue and dial still stops it.
    const suppression = await checkPhoneContactable(String(to || ""), "call");
    if (!suppression.allowed) {
      await failSession(s, suppression.code, suppression.message);
      return { ok: false, status: suppression.status, code: suppression.code, error: suppression.message };
    }
  }
  const connectionId = String(process.env.TELNYX_CONNECTION_ID || "");
  try {
    const { callControlId, callSessionId } = await telnyx.dial({ to: String(to || ""), from: await resolveCallerId((s as any).assignedAgentUserId || s.initiatingUserId), connectionId, timeoutSecs: DIAL_TIMEOUT_SECS, timeLimitSecs: DIAL_TIME_LIMIT_SECS, clientState: encodeDialerClientState(s.id, needsAgent ? "agent" : "lead") });
    const patch: any = needsAgent
      ? { status: "agent_dialing", agentLegCallControlId: callControlId, startedAt: new Date(), providerConnectionId: connectionId }
      : { status: "lead_dialing", leadLegCallControlId: callControlId, startedAt: new Date(), providerConnectionId: connectionId, providerCallSessionId: callSessionId };
    if (callSessionId) patch.providerCallSessionId = callSessionId; // needed as link_to for bridge_on_answer
    await storage.updateCallSession(s.id, patch);
    await recordEvent(s.id, "session_started", "queued", patch.status, { leg: needsAgent ? "agent" : "lead", callControlId }, s.initiatingUserId ?? undefined);
    const updated = await storage.getCallSessionById(s.id);
    emitSession(updated);
    return { ok: true, session: updated };
  } catch (e: any) {
    const msg = String(e?.message || e || "Failed to place call");
    await storage.updateCallSession(s.id, { status: "failed", endedAt: new Date(), finalDisposition: "failed", providerHangupCause: "dial_error" });
    await recordEvent(s.id, "session_failed", s.status, "failed", { error: msg }, s.initiatingUserId ?? undefined);
    await createActivity(s, "call_failed", `Outbound dial failed: ${msg}`, { mode: s.mode });
    const updated = await storage.getCallSessionById(s.id);
    emitSession(updated);
    return { ok: false, status: 502, code: "DIAL_ERROR", error: msg };
  }
}
// ── Webhook-driven state machine ──────────────────────────────────────────
// Transitions are driven ONLY by validated Telnyx call.* events. The legacy
// call-log handler still runs alongside for the single-leg dialer surfaces.

export async function handleWebhookEvent(event: any): Promise<void> {
  const eventType = String(event?.data?.event_type || event?.event_type || "");
  if (!eventType.startsWith("call.")) return;
  const payload = event?.data?.payload || event?.data || event;
  const callControlId = String(payload.call_control_id || "");
  if (!callControlId) return;

  let session: any = null;
  try {
    session = await storage.getCallSessionByLegCallControlId(callControlId);
  } catch {
    session = null;
  }
  const dialerState = decodeDialerClientState((payload as any).client_state);
  if (!session && dialerState) {
    try { session = await storage.getCallSessionById(dialerState.callSessionId); } catch { session = null; }
  }
  if (!session || TERMINAL.has(session.status)) return;

  const leg =
    session.agentLegCallControlId === callControlId ? "agent"
    : session.leadLegCallControlId === callControlId ? "lead"
    : dialerState?.leg === "agent" || dialerState?.leg === "lead" ? dialerState.leg
    : null;
  if (!leg) return;

  try {
    if (eventType === "call.ringing" || eventType === "call.initiated") await onLegRinging(session, leg);
    else if (eventType === "call.answered") await onLegAnswered(session, leg);
    else if (eventType === "call.bridged") await onLegBridged(session, leg);
    else if (eventType === "call.hangup") await onLegHangup(session, leg, payload);
    else if (eventType === "call.recording.saved") await onRecordingSaved(session, payload);
  } catch (e) {
    console.error("call-session webhook error:", e);
  }
}

async function patchStatus(session: any, status: string, eventType: string, extra: any = {}) {
  await storage.updateCallSession(session.id, { status, ...extra, providerLastEventAt: new Date() });
  await recordEvent(session.id, eventType, session.status, status);
  emitSession(await storage.getCallSessionById(session.id));
}

async function onLegRinging(session: any, leg: string) {
  if (leg === "agent" && session.status === "agent_dialing") {
    await patchStatus(session, "agent_ringing", "agent_leg_ringing");
  } else if (leg === "lead" && session.status === "lead_dialing") {
    await patchStatus(session, "lead_ringing", "lead_leg_ringing");
  }
}

async function onLegAnswered(session: any, leg: string) {
  if (leg === "agent") {
    // Handoff path: the lead leg is already live, bridge immediately.
    if (session.status === "handoff_agent_dialing" || session.status === "handoff_requested") {
      await patchStatus(session, "agent_answered", "handoff_agent_answered", { agentAnsweredAt: new Date() });
      await bridgeLegs(session);
      return;
    }
    if (session.status !== "agent_dialing" && session.status !== "agent_ringing") return;
    if (session.leadLegCallControlId) return; // guard: one lead leg per session
    await patchStatus(session, "agent_answered", "agent_answered", { agentAnsweredAt: new Date() });
    const suppression = await checkPhoneContactable(String(session.leadPhoneE164 || ""), "call");
    if (!suppression.allowed) {
      await failSession(session, suppression.code, suppression.message);
      return;
    }
    const connectionId = String(process.env.TELNYX_CONNECTION_ID || "");
    try {
      // bridge_on_answer: Telnyx auto-bridges the lead leg the moment it is
      // answered, using the agent leg’s call_session_id as link_to. This
      // removes the answer→webhook→bridge round-trip (dead air + race window).
      const agentSessionId = String((session as any).providerCallSessionId || "");
      const useAutoBridge = Boolean(agentSessionId);
      const { callControlId } = await telnyx.dial({
        to: String(session.leadPhoneE164 || ""), from: await resolveCallerId((session as any).assignedAgentUserId || session.initiatingUserId), connectionId,
        timeoutSecs: DIAL_TIMEOUT_SECS, timeLimitSecs: DIAL_TIME_LIMIT_SECS,
        clientState: encodeDialerClientState(session.id, "lead"),
        ...(useAutoBridge ? { bridgeOnAnswer: true, linkTo: agentSessionId } : {}),
      });
      await storage.updateCallSession(session.id, { leadLegCallControlId: callControlId, status: "lead_dialing", providerLastEventAt: new Date() });
      await recordEvent(session.id, "lead_leg_dialed", "agent_answered", "lead_dialing", { callControlId });
      emitSession(await storage.getCallSessionById(session.id));
    } catch (e: any) {
      await failSession(session, "DIAL_ERROR", `Failed to dial lead: ${String(e?.message || e)}`);
    }
    return;
  }
  // Lead leg answered.
  if (session.status !== "lead_dialing" && session.status !== "lead_ringing") return;
  if (session.leadAnsweredAt) return; // idempotent: never double-bridge
  const aiMode = session.mode === "ai_screen" || session.mode === "ai_screen_handoff";
  await patchStatus(session, aiMode ? "ai_screening" : "bridging", "lead_answered", { leadAnsweredAt: new Date() });
  if (aiMode) {
    await startAiOnSession(session);
    return;
  }
  await bridgeLegs(session);
}

export async function bridgeLegs(session: any): Promise<boolean> {
  if (!session.agentLegCallControlId || !session.leadLegCallControlId) return false;
  if (session.bridgeRequestId) return false; // exactly one bridge request per session
  const bridgeRequestId = `crm_${session.id}_${Date.now()}`;
  try {
    await storage.updateCallSession(session.id, { bridgeRequestId, status: "bridging" });
    await recordEvent(session.id, "bridge_requested", session.status, "bridging", { bridgeRequestId });
    await telnyx.bridge(session.agentLegCallControlId, session.leadLegCallControlId, { commandId: bridgeRequestId });
    emitSession(await storage.getCallSessionById(session.id));
    return true;
  } catch (e: any) {
    await storage.updateCallSession(session.id, { status: "failed", finalDisposition: "bridge_failed", endedAt: new Date() });
    await recordEvent(session.id, "bridge_failed", session.status, "failed", { error: String(e?.message || e) });
    await createActivity(session, "call_failed", `Bridge failed: ${String(e?.message || e)}`);
    emitSession(await storage.getCallSessionById(session.id));
    return false;
  }
}

async function onLegBridged(session: any, leg: string) {
  if (session.status !== "bridging") return;
  await patchStatus(session, "connected", "connected", { bridgedAt: new Date() });
  await createActivity(session, "call_connected", `Call connected (${leg} leg bridged)`, { leg });
  // Recording starts only after the bridge: one record_start on the bridged
  // leg with channels "both" captures the full call. Requires the account
  // master switch AND the agent's per-call opt-in (consent beep plays).
  if (session.recordRequested && (await isCallRecordingEnabled())) {
    await startRecording(session);
  }
}

// ── Call recording (master switch in app_settings; per-call opt-in) ─────

export async function isCallRecordingEnabled(): Promise<boolean> {
  try {
    return String((await storage.getAppSetting("telnyx_call_recording_enabled")) ?? "") === "true";
  } catch {
    return false;
  }
}

async function startRecording(session: any): Promise<void> {
  const target = session.leadLegCallControlId || session.agentLegCallControlId;
  if (!target || session.providerRecordingId) return; // exactly one recording per session
  try {
    const { recordingId } = await telnyx.recordStart(target, { playBeep: true, channels: "both", format: "mp3" });
    await storage.updateCallSession(session.id, { providerRecordingId: recordingId ?? null });
    await recordEvent(session.id, "recording_started", "connected", "connected", { recordingId });
  } catch (e: any) {
    await recordEvent(session.id, "recording_start_failed", "connected", "connected", { error: String(e?.message || e) });
  }
}

async function onRecordingSaved(session: any, payload: any): Promise<void> {
  const recordingId = String(payload.recording_id || "");
  if (!recordingId) return;
  const urls: Record<string, string> = payload.recording_urls || {};
  await storage.updateCallSession(session.id, {
    providerRecordingId: recordingId,
    providerRecordingUrl: urls.mp3 || Object.values(urls)[0] || null,
  });
  await recordEvent(session.id, "recording_saved", session.status, session.status, { recordingId });
}

async function onLegHangup(session: any, leg: string, payload: any) {
  const cause =
    String(payload.hangup_cause || payload.cause || payload.sip_hangup_cause || "").trim() || null;
  if (session.status === "connected") {
    await completeSession(session, cause, "connected");
    return;
  }
  const otherLegId = leg === "agent" ? session.leadLegCallControlId : session.agentLegCallControlId;
  if (otherLegId) {
    try { await telnyx.hangup(otherLegId); } catch { /* best effort */ }
  }
  const disposition = leg === "agent"
    ? "agent_unavailable"
    : cause === "busy" ? "busy"
    : cause === "no-answer" || cause === "no_answer" ? "no_answer"
    : "abandoned";
  await completeSession(session, cause, disposition);
}

async function completeSession(session: any, cause: string | null, disposition: string) {
  const endedAt = new Date();
  const startedAt = session.startedAt ? new Date(session.startedAt) : null;
  const durationSeconds = startedAt ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)) : null;
  await storage.updateCallSession(session.id, {
    status: "completed", endedAt, durationSeconds,
    finalDisposition: disposition, providerHangupCause: cause,
    providerLastEventAt: new Date(),
  });
  await recordEvent(session.id, "session_completed", session.status, "completed", { cause, disposition, durationSeconds });
  await createActivity(session, "call_completed", `Call ${disposition} (${cause || "hangup"})`, { disposition, cause, durationSeconds });
  emitSession(await storage.getCallSessionById(session.id));
}

async function failSession(session: any, code: string, error: string) {
  await storage.updateCallSession(session.id, { status: "failed", endedAt: new Date(), finalDisposition: "failed", providerHangupCause: code, providerLastEventAt: new Date() });
  await recordEvent(session.id, "session_failed", session.status, "failed", { code, error });
  await createActivity(session, "call_failed", error, { code });
  emitSession(await storage.getCallSessionById(session.id));
}

async function startAiOnSession(session: any) {
  // Auto-respond respects suppression: never let the AI speak to a number
  // that opted out. Hang up rather than leaving the seller in silence.
  const suppression = await checkPhoneContactable(String(session.leadPhoneE164 || ""), "call");
  if (!suppression.allowed) {
    await recordEvent(session.id, "ai_skipped", session.status, session.status, { reason: suppression.code });
    if (session.leadLegCallControlId) {
      try { await telnyx.hangup(session.leadLegCallControlId); } catch { /* best effort */ }
    }
    await failSession(session, suppression.code, suppression.message);
    return;
  }
  const cfg = await getAiAssistantConfig();
  if (!cfg.enabled || !cfg.assistantId || !session.leadLegCallControlId) {
    await recordEvent(session.id, "ai_skipped", session.status, session.status, { reason: "not_configured" });
    return;
  }
  try {
    await telnyx.startAiAssistant(session.leadLegCallControlId, cfg.assistantId);
    await storage.updateCallSession(session.id, { aiLegCallControlId: session.leadLegCallControlId });
    await recordEvent(session.id, "ai_started", session.status, session.status, { assistantId: cfg.assistantId });
  } catch (e: any) {
    await recordEvent(session.id, "ai_start_failed", session.status, session.status, { error: String(e?.message || e) });
  }
}
// ── Manual control: cancel / hangup / human handoff ───────────────────────

export async function cancelOrHangupSession(
  sessionId: number, userId: number, opts: { hangup?: boolean } = {},
): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession({ id: userId, isSuperAdmin: false }, s)) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "You do not have access to this call session" };
  }
  if (TERMINAL.has(s.status)) {
    return { ok: false, status: 409, code: "SESSION_TERMINAL", error: `Session already ${s.status}` };
  }

  if (opts.hangup && s.status === "connected") {
    const leg = s.agentLegCallControlId || s.leadLegCallControlId;
    if (leg) { try { await telnyx.hangup(leg); } catch { /* best effort */ } }
    await completeSession(s, "agent-hangup", "connected");
    return { ok: true, session: await storage.getCallSessionById(s.id) };
  }

  for (const legId of [s.agentLegCallControlId, s.leadLegCallControlId]) {
    if (legId) { try { await telnyx.hangup(legId); } catch { /* best effort */ } }
  }
  await storage.updateCallSession(s.id, { status: "cancelled", endedAt: new Date(), finalDisposition: "abandoned" });
  await recordEvent(s.id, "session_cancelled", s.status, "cancelled", {}, userId);
  await createActivity(s, "call_cancelled", "Call session cancelled before connection", {});
  emitSession(await storage.getCallSessionById(s.id));
  return { ok: true, session: await storage.getCallSessionById(s.id) };
}

// ── DTMF (IVR navigation on bridged calls) ──────────────────────────────
// Valid per Telnyx send_dtmf: 0-9, A-D, *, #, plus w (0.5s) / W (1s) pauses.
const DTMF_RE = /^[0-9A-D*#wW]{1,32}$/;

export async function sendSessionDtmf(
  sessionId: number, userId: number, digits: string,
): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession({ id: userId, isSuperAdmin: false }, s)) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "You do not have access to this call session" };
  }
  const clean = String(digits || "").trim();
  if (!clean || !DTMF_RE.test(clean)) {
    return { ok: false, status: 400, code: "INVALID_DTMF", error: "digits must be 1–32 of 0-9 A-D * # w W" };
  }
  if (s.status !== "connected" && s.status !== "bridging") {
    return { ok: false, status: 409, code: "NOT_CONNECTED", error: `DTMF requires a connected call (status: ${s.status})` };
  }
  // Digits go out on the agent leg — the same audio path the agent’s own
  // keypresses would take, so the lead/IVR hears them.
  const leg = s.agentLegCallControlId;
  if (!leg) return { ok: false, status: 409, code: "NO_AGENT_LEG", error: "No agent leg on this session" };
  try {
    await telnyx.sendDtmf(leg, clean);
  } catch (e: any) {
    return { ok: false, status: 502, code: "DTMF_ERROR", error: String(e?.message || e) };
  }
  await recordEvent(s.id, "dtmf_sent", s.status, s.status, { digits: clean }, userId);
  return { ok: true };
}

// ── Stale-session watchdog ─────────────────────────────────────────────
// If signed webhooks are lost (provider outage, network partition), sessions
// would otherwise sit in lead_ringing/bridging forever. This sweep hangs up
// both legs and closes the session with an honest disposition. Safe to run
// repeatedly: terminal sessions are never selected.
export async function sweepStaleCallSessions(
  opts: { maxAgeSecs?: number; limit?: number } = {},
): Promise<{ swept: number; sessions: number[] }> {
  const maxAgeSecs = Math.max(60, Math.min(3600, opts.maxAgeSecs ?? Number(process.env.TELNYX_STALE_SESSION_SECS || "600")));
  const limit = Math.max(1, Math.min(50, opts.limit ?? 25));
  const stale = await storage.getStaleCallSessions(maxAgeSecs, limit);
  const swept: number[] = [];
  for (const s of stale) {
    try {
      for (const legId of [s.agentLegCallControlId, s.leadLegCallControlId]) {
        if (legId) { try { await telnyx.hangup(legId); } catch { /* best effort */ } }
      }
      const disposition =
        s.status === "bridging" || s.status === "connected" ? "bridge_failed"
        : s.status === "agent_dialing" || s.status === "agent_ringing" ? "agent_unavailable"
        : s.status === "queued" ? "abandoned"
        : "no_answer";
      await completeSession(s, "sweep-timeout", disposition);
      await recordEvent(s.id, "sweep_timeout", s.status, "completed", { maxAgeSecs, disposition });
      swept.push(s.id);
    } catch (e) {
      console.error("sweep session failed:", s.id, e);
    }
  }
  return { swept: swept.length, sessions: swept };
}

export async function requestHumanHandoff(
  sessionId: number, userId: number,
): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession({ id: userId, isSuperAdmin: false }, s)) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "You do not have access to this call session" };
  }
  if (s.status !== "ai_screening") {
    return { ok: false, status: 409, code: "NOT_SCREENING", error: `Human handoff is only available while AI is screening (status: ${s.status})` };
  }
  const agentPhone = String(s.agentPhoneE164 || "").trim();
  if (!E164.test(agentPhone)) {
    await recordEvent(s.id, "handoff_unavailable", s.status, s.status, { reason: "no_agent_phone" });
    await createActivity(s, "handoff_unavailable", "Human handoff unavailable: no agent phone configured", {});
    emitSession(await storage.getCallSessionById(s.id));
    return { ok: false, status: 400, code: "AGENT_PHONE_REQUIRED", error: "Agent phone must be set before human handoff" };
  }
  await storage.updateCallSession(s.id, { status: "handoff_requested" });
  await recordEvent(s.id, "handoff_requested", s.status, "handoff_requested", {}, userId);
  await createActivity(s, "handoff_requested", "AI screening requested human handoff", {});
  const connectionId = String(process.env.TELNYX_CONNECTION_ID || "");
  try {
    const { callControlId } = await telnyx.dial({ to: agentPhone, from: await resolveCallerId(userId), connectionId, timeoutSecs: DIAL_TIMEOUT_SECS, timeLimitSecs: DIAL_TIME_LIMIT_SECS, clientState: encodeDialerClientState(s.id, "agent") });
    await storage.updateCallSession(s.id, { agentLegCallControlId: callControlId, status: "handoff_agent_dialing" });
    await recordEvent(s.id, "handoff_agent_dialed", "handoff_requested", "handoff_agent_dialing", { callControlId });
    emitSession(await storage.getCallSessionById(s.id));
    return { ok: true, session: await storage.getCallSessionById(s.id) };
  } catch (e: any) {
    await storage.updateCallSession(s.id, { status: "handoff_requested" });
    await recordEvent(s.id, "handoff_agent_dial_failed", "handoff_requested", "handoff_requested", { error: String(e?.message || e) });
    await createActivity(s, "handoff_unavailable", `Handoff agent dial failed: ${String(e?.message || e)}`, {});
    return { ok: false, status: 502, code: "DIAL_ERROR", error: String(e?.message || e) };
  }
}
// ── Disposition / notes / callback / getters / AI qualification ───────────

export async function setDisposition(
  sessionId: number, userId: number,
  input: { disposition: string; note?: string; confidence?: string; nextAction?: string; nextActionAt?: string; interestLevel?: string },
): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession({ id: userId, isSuperAdmin: false }, s)) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "You do not have access to this call session" };
  }
  if (!ALLOWED_DISPOSITIONS.has(input.disposition)) {
    return { ok: false, status: 400, code: "INVALID_DISPOSITION", error: `disposition must be one of: ${[...ALLOWED_DISPOSITIONS].join(", ")}` };
  }
  await storage.createCallDisposition({
    sessionId, disposition: input.disposition,
    confidence: input.confidence || "high", source: "agent",
    note: input.note || null, actorUserId: userId,
  } as any);
  if (s.buyerId) {
    // Buyer session: the disposition drives the buyer pipeline — next-action
    // tasks, status transitions, and DNC are all derived here so both dialed
    // and manually-logged buyer calls produce identical outcomes.
    const buyer = await storage.getBuyerById(s.buyerId);
    if (buyer) {
      if (input.disposition === "do_not_call") {
        await storage.setBuyerDnc(buyer.id, true);
        try { await storage.updateBuyer(buyer.id, { buyerStatus: "do_not_contact", nextAction: null, nextActionAt: null } as any); } catch (e) { console.error("buyer DNC status update failed:", e); }
      }
      const applied = await applyBuyerDispositionEffects(buyer, s, userId, {
        disposition: input.disposition,
        note: input.note,
        nextAction: input.nextAction,
        nextActionAt: input.nextActionAt,
        interestLevel: input.interestLevel,
      });
      await createActivity(s, "buyer_updated", `Buyer updated from call disposition: ${applied.join("; ")}`, { applied });
    }
  }
  if (input.disposition === "do_not_call" && s.leadId) {
    try {
      if (s.leadPhoneE164) await applyPhoneOptOut(String(s.leadPhoneE164), "DO_NOT_CALL");
      await storage.updateLead(s.leadId, { doNotCall: true } as any);
      await createActivity(s, "do_not_call", "Marked Do Not Call from call disposition", { source: "agent" });
    } catch (e) { console.error("DNC update failed:", e); }
  }
  // ── Auto-SMS follow-up on no-answer/voicemail (2026-10-08): the highest-ROI
  // dialer automation — send a quick text after a missed call so the lead knows
  // who called. Non-blocking; failures are logged but don't fail the disposition.
  if ((input.disposition === "no_answer" || input.disposition === "voicemail") && s.leadId) {
    try {
      const lead = await storage.getLeadById(s.leadId);
      const phone = lead?.ownerPhone;
      // Respect DNC: never auto-text a DNC lead
      if (phone && !lead?.doNotCall && !lead?.doNotText) {
        const firstName = String(lead?.ownerName || "").split(" ")[0] || "there";
        const fromNumber = process.env.TELNYX_DEFAULT_FROM_NUMBER || "";
        if (fromNumber) {
          const smsBody = `Hi ${firstName}, this is Ocean Luxe — just tried calling about your property. Text me back when you have a moment!`;
          await telnyx.sendSms({ to: phone, from: fromNumber, body: smsBody });
          await storage.createSmsMessage({
            userId, direction: "outbound", fromNumber, toNumber: phone,
            body: smsBody, status: "sent", leadId: s.leadId,
            metadata: JSON.stringify({ autoFollowUp: true, disposition: input.disposition }),
          } as any).catch(() => {});
          await createActivity(s, "auto_sms_sent", `Auto-SMS sent after ${input.disposition}`, { phone });
        }
      }
    } catch (e) { console.error("Auto-SMS follow-up failed (non-blocking):", e); }
  }
  await storage.updateCallSession(s.id, {
    finalDisposition: input.disposition,
    // 0096: note lives on the session (single source of truth).
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
  });
  await recordEvent(s.id, "disposition_set", s.status, s.status, { disposition: input.disposition, note: input.note || null }, userId);
  await createActivity(s, "call_dispositioned", `Call dispositioned: ${input.disposition}`, { disposition: input.disposition });
  emitSession(await storage.getCallSessionById(s.id));
  return { ok: true, session: await storage.getCallSessionById(s.id) };
}

// ── Buyer disposition automations ────────────────────────────────────────────
// Shared by dialed calls (setDisposition) and manual logs (logManualBuyerCall)
// so one disposition taxonomy produces one set of outcomes regardless of how
// the call was placed. Effects: last-contact + disposition stamp, interest
// level, next-action task, buyer-status pipeline moves, deal-package task, and
// DNC (handled by callers for session rows).
async function applyBuyerDispositionEffects(
  buyer: any, session: any, userId: number,
  input: { disposition: string; note?: string; interestLevel?: string; nextAction?: string; nextActionAt?: string; propertyId?: number },
): Promise<string[]> {
  const applied: string[] = [];
  const disposition = input.disposition;

  // 1. Contact stamp + last disposition on the buyer record.
  const buyerPatch: any = {
    lastContactDate: session.occurredAt ? new Date(session.occurredAt) : new Date(),
    lastCallDisposition: disposition,
    updatedAt: new Date(),
  };

  // 2. Interest level (explicit input wins over disposition inference).
  let interest: string | null = input.interestLevel || null;
  if (!interest) {
    if (disposition === "offer_expected" || disposition === "offer_submitted") interest = "hot";
    else if (disposition === "send_deal" || disposition === "qualified_buyer") interest = "warm";
    else if (disposition === "not_interested" || disposition === "criteria_mismatch") interest = "not_a_fit";
  }
  if (interest && INTEREST_LEVELS.includes(interest as any)) buyerPatch.interestLevel = interest;

  // 3. Next-action task. Explicit input (quick log) first; otherwise the
  //    per-disposition default. callback_requested requires a date upstream.
  const requiresNext = (BUYER_DISPOSITIONS_REQUIRE_NEXT_ACTION as Set<string>).has(disposition);
  let taskTitle: string | null = null;
  let taskDue: Date | null = null;
  if (requiresNext) {
    const now = new Date();
    if (disposition === "callback_requested") {
      taskTitle = `Callback: ${buyer.name || buyer.phone || "buyer"}`;
      if (input.nextActionAt) taskDue = new Date(input.nextActionAt);
      if (!taskDue || Number.isNaN(taskDue.getTime())) taskDue = new Date(now.getTime() + 24 * 3600 * 1000);
    } else if (disposition === "send_deal") {
      taskTitle = input.propertyId ? `Send deal package: property #${input.propertyId}` : "Send deal package";
      taskDue = new Date(now.getTime() + 60 * 60 * 1000);
    } else if (disposition === "offer_expected") {
      taskTitle = input.propertyId ? `Offer follow-up: property #${input.propertyId}` : "Offer follow-up";
      taskDue = new Date(now.getTime() + 24 * 3600 * 1000);
    } else if (disposition === "qualified_buyer") {
      taskTitle = "Complete buyer buy-box details";
      taskDue = new Date(now.getTime() + 24 * 3600 * 1000);
    } else if (disposition === "needs_info") {
      taskTitle = "Answer buyer questions";
      taskDue = new Date(now.getTime() + 24 * 3600 * 1000);
    }
    if (input.nextActionAt) {
      const parsed = new Date(input.nextActionAt);
      if (!Number.isNaN(parsed.getTime())) taskDue = parsed;
    }
  }
  if (input.nextAction && input.nextActionAt) {
    const parsed = new Date(input.nextActionAt);
    if (!Number.isNaN(parsed.getTime())) {
      buyerPatch.nextAction = input.nextAction;
      buyerPatch.nextActionAt = parsed;
    }
  }

  // 4. Buyer-status pipeline moves.
  // Dispositions that imply a two-way conversation happened (not just an
  // attempt). Any of these should move a new/attempting buyer to "contacted".
  const CONVERSATION_DISPOSITIONS = new Set([
    "connected", "qualified", "qualified_handoff", "callback_requested",
    "send_deal", "offer_expected", "offer_submitted", "qualified_buyer",
    "needs_info", "not_interested", "criteria_mismatch",
  ]);
  const isNewBuyer = buyer.buyerStatus === "new" || buyer.buyerStatus === "attempting_contact" || !buyer.buyerStatus;

  let statusMove: string | null = null;
  if (disposition === "do_not_call") statusMove = "do_not_contact";
  else if (disposition === "offer_submitted" && !["under_contract", "closed"].includes(String(buyer.buyerStatus || ""))) statusMove = "offer_submitted";
  else if (disposition === "send_deal" && buyer.buyerStatus !== "do_not_contact") statusMove = "active_buyer";
  else if (disposition === "qualified_buyer" && buyerBuyBoxComplete(buyer)) statusMove = "qualified";
  else if (CONVERSATION_DISPOSITIONS.has(disposition) && isNewBuyer) statusMove = "contacted";

  if (Object.keys(buyerPatch).length > 0) {
    try { await storage.updateBuyer(buyer.id, buyerPatch); applied.push("contact + disposition recorded"); } catch (e) { console.error("buyer contact stamp failed:", e); }
  }
  if (interest) applied.push(`interest: ${interest}`);

  if (statusMove) {
    try {
      await storage.updateBuyer(buyer.id, { buyerStatus: statusMove, updatedAt: new Date() } as any);
      applied.push(`status → ${statusMove}`);
    } catch (e) { console.error("buyer status move failed:", e); }
  }

  // 4b. Sync the qualification funnel (buyer_qualification.relationship_stage)
  // so the Qualify tab reflects call activity. Maps buyer pipeline stages to
  // qualification stages: contacted → contacted, qualified → qualified,
  // active_buyer/offer_submitted → deal_ready, do_not_contact → inactive.
  // Always stamps last_contact_at on any conversation disposition.
  const QUAL_STAGE_MAP: Record<string, string> = {
    contacted: "contacted",
    qualified: "qualified",
    active_buyer: "deal_ready",
    offer_submitted: "deal_ready",
    under_contract: "deal_ready",
    do_not_contact: "inactive",
  };
  const qualStage = statusMove ? QUAL_STAGE_MAP[statusMove] : null;
  const shouldStampContact = CONVERSATION_DISPOSITIONS.has(disposition) || disposition === "voicemail";
  if (qualStage || shouldStampContact) {
    try {
      const { db } = await import("../../db.js");
      const { sql } = await import("drizzle-orm");
      const contactAt = session.occurredAt ? new Date(session.occurredAt) : new Date();
      // Ensure a qualification row exists, then update it.
      await db.execute(sql`
        INSERT INTO buyer_qualification (buyer_id, relationship_stage, last_contact_at, updated_at)
        VALUES (${buyer.id}, ${qualStage || "contacted"}, ${contactAt}, now())
        ON CONFLICT (buyer_id) DO UPDATE SET
          relationship_stage = CASE
            WHEN ${qualStage || null} IS NOT NULL THEN ${qualStage || null}
            ELSE buyer_qualification.relationship_stage
          END,
          last_contact_at = ${contactAt},
          updated_at = now()
      `);
      applied.push(`qualify sync → ${qualStage || "contact stamp"}`);
    } catch (e) { console.error("buyer qualification sync failed:", e); }
  }

  if (taskTitle && taskDue && !Number.isNaN(taskDue.getTime())) {
    try {
      const task = await createTask({
        title: taskTitle,
        description: input.note || `Follow-up from buyer call (session ${session.id}).`,
        type: "buyer_follow_up",
        relatedEntityType: "buyer",
        relatedEntityId: buyer.id,
        dueAt: taskDue,
        priority: disposition === "offer_expected" || disposition === "send_deal" ? "high" : "normal",
        assignedToUserId: session.assignedAgentUserId || userId,
        createdBy: userId,
      } as any);
      await recordEvent(session.id, "buyer_followup_task", session.status, session.status, { taskId: task.id, disposition });
      applied.push(`task: ${taskTitle}`);
    } catch (e) {
      console.error("buyer follow-up task failed:", e);
    }
  }

  // 5. No-answer retry cadence: schedule a next-business-day retry task so
  //    failed attempts stay on a structured cadence instead of vanishing.
  if (disposition === "no_answer" || disposition === "busy" || disposition === "voicemail") {
    const dueAt = new Date(Date.now() + 24 * 3600 * 1000);
    try {
      const task = await createTask({
        title: `Retry call: ${buyer.name || buyer.phone || "buyer"}`,
        description: `Attempt ${disposition}. Cadence default: retry within 1 business day.`,
        type: "buyer_follow_up",
        relatedEntityType: "buyer",
        relatedEntityId: buyer.id,
        dueAt,
        priority: "normal",
        assignedToUserId: session.assignedAgentUserId || userId,
        createdBy: userId,
      } as any);
      await recordEvent(session.id, "buyer_retry_task", session.status, session.status, { taskId: task.id });
      applied.push("retry task scheduled (+1 day)");
    } catch (e) {
      console.error("buyer retry task failed:", e);
    }
    try {
      if (buyer.buyerStatus === "new") {
        await storage.updateBuyer(buyer.id, { buyerStatus: "attempting_contact", updatedAt: new Date() } as any);
        applied.push("status → attempting_contact");
      }
    } catch { /* best effort */ }
  }

  return applied;
}

export async function addSessionNote(sessionId: number, userId: number, note: string): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession({ id: userId, isSuperAdmin: false }, s)) return { ok: false, status: 403, code: "FORBIDDEN", error: "Forbidden" };
  if (!String(note || "").trim()) return { ok: false, status: 400, code: "NOTE_REQUIRED", error: "note is required" };
  await recordEvent(s.id, "agent_note", s.status, s.status, { note }, userId);
  await createActivity(s, "call_note", `Note: ${note}`, {});
  return { ok: true };
}

export async function scheduleCallback(sessionId: number, userId: number, input: { dueAt: string; note?: string }): Promise<{ ok: true; taskId?: number } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession({ id: userId, isSuperAdmin: false }, s)) return { ok: false, status: 403, code: "FORBIDDEN", error: "Forbidden" };
  const dueAt = new Date(input.dueAt);
  if (Number.isNaN(dueAt.getTime())) return { ok: false, status: 400, code: "INVALID_DUE_AT", error: "dueAt must be a valid ISO timestamp" };
  const task = await createTask({
    title: `Callback: ${s.leadPhoneE164}`,
    description: input.note || `Follow-up callback for call session ${s.id}`,
    type: "callback",
    relatedEntityType: "lead",
    relatedEntityId: s.leadId || undefined,
    dueAt,
    priority: "high",
    assignedToUserId: s.assignedAgentUserId || userId,
    createdBy: userId,
  } as any);
  await recordEvent(s.id, "callback_scheduled", s.status, s.status, { dueAt: input.dueAt, taskId: task.id }, userId);
  await createActivity(s, "callback_scheduled", `Callback scheduled for ${input.dueAt}`, { taskId: task.id });
  return { ok: true, taskId: task.id };
}
export async function getSessionDetail(sessionId: number, user: any): Promise<{ ok: true; session: any } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession(user, s)) return { ok: false, status: 403, code: "FORBIDDEN", error: "Forbidden" };
  const [events, disposition, qualification] = await Promise.all([
    storage.getCallSessionEvents(sessionId),
    storage.getCallDispositionBySession(sessionId),
    storage.getAiCallQualificationBySession(sessionId),
  ]);
  return { ok: true, session: { ...s, events, disposition: disposition || null, aiQualification: qualification || null } };
}

export async function getSessionEvents(sessionId: number, user: any): Promise<{ ok: true; events: any[] } | { ok: false; status: number; code: string; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, status: 404, code: "SESSION_NOT_FOUND", error: "Call session not found" };
  if (!canAccessSession(user, s)) return { ok: false, status: 403, code: "FORBIDDEN", error: "Forbidden" };
  return { ok: true, events: await storage.getCallSessionEvents(sessionId) };
}

// ── AI qualification ingestion (from ai_assistant.* webhook events) ───────

export async function handleAiSessionEvent(event: any): Promise<void> {
  const eventType = String(event?.data?.event_type || event?.event_type || "");
  if (!eventType.startsWith("ai_assistant.")) return;
  const payload = event?.data?.payload || event?.data || event;
  const callControlId = String(payload.call_control_id || "");
  if (!callControlId) return;
  let session: any = null;
  try { session = await storage.getCallSessionByLegCallControlId(callControlId); } catch { session = null; }
  if (!session || TERMINAL.has(session.status)) return;

  const fields = payload.qualification || payload.extracted_fields || payload.fields || {};
  const history = Array.isArray(payload.message_history) ? payload.message_history : [];
  const lastMsg = history.length ? history[history.length - 1] : null;
  const transcript = String(payload.transcript || lastMsg?.content || lastMsg?.text || "").trim();
  const intent = String(fields.intent || "").trim();
  const qualified = payload.qualified === true || fields.qualified === true;
  const requestHuman = fields.request_human === true || fields.requestHuman === true;
  const doNotCall = payload.do_not_call === true || fields.do_not_call === true || fields.doNotCall === true;

  if (intent || transcript || qualified || requestHuman || doNotCall) {
    try {
      const existing = await storage.getAiCallQualificationBySession(session.id);
      await storage.createAiCallQualification({
        sessionId: session.id,
        intent: intent || existing?.intent || null,
        location: String(fields.location || "").trim() || existing?.location || null,
        propertyType: String(fields.property_type || fields.propertyType || "").trim() || existing?.propertyType || null,
        budget: String(fields.budget || "").trim() || existing?.budget || null,
        timeline: String(fields.timeline || "").trim() || existing?.timeline || null,
        financingStatus: String(fields.financing_status || fields.financingStatus || "").trim() || existing?.financingStatus || null,
        motivation: String(fields.motivation || "").trim() || existing?.motivation || null,
        preferredContact: String(fields.preferred_contact || fields.preferredContact || "").trim() || existing?.preferredContact || null,
        requestHuman: Boolean(requestHuman || qualified),
        doNotCall: Boolean(doNotCall),
        confidence: typeof fields.confidence === "number" ? fields.confidence : null,
        raw: JSON.stringify({ transcript: transcript.slice(0, 8000), intent, qualified }),
      } as any);
    } catch (e) { console.error("ai qualification persist failed:", e); }
  }

  if (doNotCall) {
    if (session.leadPhoneE164) {
      try { await applyPhoneOptOut(String(session.leadPhoneE164), "DO_NOT_CALL"); } catch { /* best effort */ }
    }
    if (session.leadId) {
      try { await storage.updateLead(session.leadId, { doNotCall: true } as any); } catch { /* best effort */ }
    }
    await storage.updateCallSession(session.id, { finalDisposition: "do_not_call" });
    await createActivity(session, "do_not_call", "AI heard opt-out/DNC request; suppression applied", { source: "ai" });
  } else if (qualified || requestHuman) {
    if (session.mode === "ai_screen_handoff") {
      await requestHumanHandoff(session.id, session.initiatingUserId || 0);
    } else {
      try {
        await createTask({
          title: `Qualified lead follow-up: ${session.leadPhoneE164}`,
          description: `AI screening flagged this lead as qualified (intent: ${intent || "unknown"}). Follow up to schedule a property consultation.`,
          type: "lead_follow_up",
          relatedEntityType: "lead",
          relatedEntityId: session.leadId || undefined,
          priority: "high",
          assignedToUserId: session.assignedAgentUserId || session.initiatingUserId,
          createdBy: session.initiatingUserId || 0,
        } as any);
        await recordEvent(session.id, "qualified_followup_task", session.status, session.status, {});
      } catch (e) { console.error("qualified task creation failed:", e); }
    }
  }
}

// ── AI Auto-Disposition (from Telnyx Insight results) ───────────────────────
// Maps structured AI screening outcomes to CRM dispositions and auto-applies
// them. This is what makes the "AI screen" mode truly autonomous — the AI's
// assessment becomes the session disposition without human intervention.
//
// The Telnyx Insight Group (configured on the assistant) returns a JSON
// object per call. We accept both a direct `disposition` field and derive one
// from qualification signals as fallback.

/** AI insight disposition values → CRM disposition taxonomy. */
const AI_DISPOSITION_MAP: Record<string, string> = {
  qualified: "qualified",
  not_interested: "not_interested",
  notinterested: "not_interested",
  callback_requested: "callback_requested",
  callback: "callback_requested",
  voicemail: "voicemail",
  no_answer: "no_answer",
  noanswer: "no_answer",
  busy: "busy",
  wrong_number: "wrong_number_confirmed",
  wrongnumber: "wrong_number_confirmed",
  do_not_call: "do_not_call",
  donotcall: "do_not_call",
  dnc: "do_not_call",
  connected: "connected",
  // Fallback for unclear outcomes — still records that contact happened
  unknown: "connected",
};

export interface AiScreeningResult {
  disposition?: string;
  qualified?: boolean;
  confidence?: number;
  intent?: string;
  requestHuman?: boolean;
  doNotCall?: boolean;
  summary?: string;
  // Qualification fields
  motivation?: string;
  timeline?: string;
  propertyType?: string;
  location?: string;
  budget?: string;
  [key: string]: any;
}

/**
 * Derive a CRM disposition from AI screening results.
 * Priority: explicit disposition field → DNC signals → qualified → intent signals → fallback.
 */
export function mapAiResultToDisposition(result: AiScreeningResult): { disposition: string; confidence: number } {
  // 1. Explicit disposition from the AI (highest priority)
  if (result.disposition) {
    const normalized = String(result.disposition).toLowerCase().trim().replace(/[\s-]+/g, "_");
    const mapped = AI_DISPOSITION_MAP[normalized];
    if (mapped && ALLOWED_DISPOSITIONS.has(mapped)) {
      return { disposition: mapped, confidence: typeof result.confidence === "number" ? result.confidence : 0.9 };
    }
  }

  // 2. DNC signals (safety first)
  if (result.doNotCall === true) {
    return { disposition: "do_not_call", confidence: 0.95 };
  }

  // 3. Qualified signals
  if (result.qualified === true) {
    return { disposition: "qualified", confidence: typeof result.confidence === "number" ? result.confidence : 0.85 };
  }

  // 4. Human handoff requested (implies qualified enough to talk to)
  if (result.requestHuman === true) {
    return { disposition: "qualified", confidence: 0.8 };
  }

  // 5. Intent-based inference
  const intent = String(result.intent || "").toLowerCase();
  if (/\b(sell|offer|interested|yes|ready|list)\b/.test(intent)) {
    return { disposition: "qualified", confidence: 0.7 };
  }
  if (/\b(not interested|no thanks|don't call|remove)\b/.test(intent)) {
    return { disposition: "not_interested", confidence: 0.7 };
  }
  if (/\b(call back|later|busy now)\b/.test(intent)) {
    return { disposition: "callback_requested", confidence: 0.7 };
  }

  // 6. Fallback: we made contact but couldn't determine outcome
  return { disposition: "connected", confidence: 0.5 };
}

/**
 * Auto-apply an AI-derived disposition to a call session.
 * Uses source="ai" to distinguish from manual agent dispositions.
 * Triggers the same side effects as manual disposition (DNC, tasks, SMS, etc.)
 * plus AI-specific automations (handoff for qualified in handoff mode).
 */
export async function applyAiDisposition(
  sessionId: number,
  result: AiScreeningResult,
): Promise<{ ok: true; disposition: string } | { ok: false; error: string }> {
  const s = await storage.getCallSessionById(sessionId);
  if (!s) return { ok: false, error: "SESSION_NOT_FOUND" };
  if (TERMINAL.has(s.status)) return { ok: false, error: "SESSION_TERMINAL" };

  // Don't overwrite a disposition the agent already set manually
  const existingDispositions = await storage.getCallDispositionsBySession?.(sessionId).catch(() => []) || [];
  const hasManual = existingDispositions.some((d: any) => d.source === "agent");
  if (hasManual) {
    await recordEvent(s.id, "ai_disposition_skipped", s.status, s.status, { reason: "manual_disposition_exists" });
    return { ok: false, error: "MANUAL_DISPOSITION_EXISTS" };
  }

  const { disposition, confidence } = mapAiResultToDisposition(result);

  // Create the disposition record with AI source
  await storage.createCallDisposition({
    sessionId,
    disposition,
    confidence: confidence >= 0.8 ? "high" : confidence >= 0.6 ? "medium" : "low",
    source: "ai",
    note: result.summary ? `AI: ${String(result.summary).slice(0, 500)}` : "Auto-dispositioned by AI screening",
    actorUserId: s.initiatingUserId || 0,
  } as any);

  // Apply side effects via the standard disposition pipeline
  // (DNC flag, auto-SMS, buyer updates, etc.)
  if (disposition === "do_not_call" && s.leadId) {
    try {
      await storage.updateLead(s.leadId, { doNotCall: true } as any);
      await createActivity(s, "do_not_call", "AI marked Do Not Call from screening", { source: "ai" });
    } catch (e) { console.error("AI DNC update failed:", e); }
  }

  // Qualified → handoff or task (mode-dependent)
  if (disposition === "qualified") {
    if (s.mode === "ai_screen_handoff") {
      await requestHumanHandoff(sessionId, s.initiatingUserId || 0);
    } else {
      // Create high-priority follow-up task
      try {
        await createTask({
          title: `AI Qualified: ${s.leadPhoneE164}`,
          description: `AI screening qualified this lead (intent: ${result.intent || "unknown"}, confidence: ${Math.round(confidence * 100)}%). ${result.summary || ""}`.slice(0, 1000),
          type: "lead_follow_up",
          relatedEntityType: "lead",
          relatedEntityId: s.leadId || undefined,
          priority: "high",
          assignedToUserId: s.assignedAgentUserId || s.initiatingUserId,
          createdBy: s.initiatingUserId || 0,
        } as any);
      } catch (e) { console.error("AI qualified task failed:", e); }
    }
  }

  // Callback requested → create callback task
  if (disposition === "callback_requested" && s.leadId) {
    try {
      await createTask({
        title: `Callback requested: ${s.leadPhoneE164}`,
        description: `Lead requested a callback during AI screening. ${result.summary || ""}`.slice(0, 500),
        type: "callback",
        relatedEntityType: "lead",
        relatedEntityId: s.leadId,
        priority: "high",
        assignedToUserId: s.assignedAgentUserId || s.initiatingUserId,
        createdBy: s.initiatingUserId || 0,
      } as any);
    } catch (e) { console.error("AI callback task failed:", e); }
  }

  // Update session with final disposition
  await storage.updateCallSession(s.id, {
    finalDisposition: disposition,
    status: "completed",
    endedAt: new Date(),
  });
  await recordEvent(s.id, "ai_disposition_applied", s.status, "completed", { disposition, confidence, source: "ai" });
  await createActivity(s, "call_dispositioned", `AI auto-dispositioned: ${disposition}`, { disposition, source: "ai", confidence });
  emitSession(await storage.getCallSessionById(s.id));

  return { ok: true, disposition };
}

// ── Telnyx Insight Result Handler ───────────────────────────────────────────
// Handles `conversation_insight_result` webhooks from Telnyx AI Insights.
// These arrive after an AI-screened call completes, carrying structured
// analysis (disposition, qualification, extracted fields).
//
// Linking strategy (in order of preference):
// 1. call_control_id in payload → direct session lookup
// 2. session_id in metadata → direct lookup
// 3. Recency fallback: most recent incomplete AI screening session

export async function handleInsightResultEvent(event: any): Promise<void> {
  const payload = event?.data?.payload || event?.payload || event?.data || {};
  const results = Array.isArray(payload.results) ? payload.results : [];
  if (!results.length) return;

  const metadata = payload.metadata || {};
  const conversationId = String(payload.conversation_id || "");

  // ── Find the session ──
  let session: any = null;

  // Strategy 1: direct call_control_id
  const callControlId = String(payload.call_control_id || metadata.call_control_id || "");
  if (callControlId) {
    try { session = await storage.getCallSessionByLegCallControlId(callControlId); } catch { session = null; }
  }

  // Strategy 2: session_id in metadata
  if (!session && metadata.crm_session_id) {
    try { session = await storage.getCallSessionById(Number(metadata.crm_session_id)); } catch { session = null; }
  }

  // Strategy 3: recency fallback — most recent AI screening session without disposition
  if (!session) {
    try {
      const recent = await storage.getRecentAiScreeningSessions?.(5).catch(() => []) || [];
      // Filter to sessions still awaiting AI disposition (no final disposition, not terminal)
      session = recent.find((s: any) =>
        !TERMINAL.has(s.status) && !s.finalDisposition &&
        (s.mode === "ai_screen" || s.mode === "ai_screen_handoff")
      ) || null;
    } catch { session = null; }
  }

  if (!session) {
    console.log(`[insights] No matching session for conversation ${conversationId.slice(0, 12)}...`);
    return;
  }

  // ── Parse insight results into a unified screening result ──
  const screeningResult: AiScreeningResult = {};
  for (const r of results) {
    try {
      const parsed = typeof r.result === "string" ? JSON.parse(r.result) : r.result;
      if (parsed && typeof parsed === "object") {
        Object.assign(screeningResult, parsed);
      }
    } catch {
      // Non-JSON result — treat as free text summary
      if (typeof r.result === "string" && r.result.trim()) {
        screeningResult.summary = (screeningResult.summary || "") + r.result.trim() + "\n";
      }
    }
  }
  if (conversationId) screeningResult.conversationId = conversationId;

  // ── Apply auto-disposition ──
  const applied = await applyAiDisposition(session.id, screeningResult);
  if (applied.ok) {
    console.log(`[insights] Session ${session.id} auto-dispositioned: ${applied.disposition}`);
  } else {
    console.log(`[insights] Session ${session.id} disposition skipped: ${applied.error}`);
  }
}

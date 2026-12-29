import { storage } from "../../storage.js";
import type { Lead, Property, SkipTraceJob, SkipTraceResult, LeadScoreSnapshot } from "../../shared-schema.js";
import { getSkipTraceProvider, resolveJobSkipTraceProvider, normalizeProviderName, isPaidSkipTraceProvider, type SkipTraceOutput } from "./provider.js";
import { computeLeadScore } from "../leadScoring/engine.js";
import { deriveRelasInput } from "../leadScoring/derive.js";
import { getPublicResearchRunner, type PublicResearchRunner } from "./publicResearch/runner.js";
import { candidatesFromOwnedData, rankContactCandidates, type ContactCandidate, type RankedContacts } from "./matching.js";
import { applySuppressionChecks } from "./suppression-check.js";
import { validatePhones, isValidationEnabled } from "./validation.js";
import { checkSpendAllowed, estimatePaidLookupCostCents } from "./spend.js";
import { getSkipTraceRuntimeSettings, getSpendSummary } from "./settings.js";

export type SkipTraceEntityType = "lead" | "opportunity";
export type SkipTraceMode = "provider" | "public_research" | "both";

type HttpErrorInput = { statusCode: number; message: string };

class HttpError extends Error {
  statusCode: number;
  constructor(input: HttpErrorInput) {
    super(input.message);
    this.statusCode = input.statusCode;
  }
}

function skipTraceCacheKey(input: { ownerName: string; address: string; city: string; state: string; zipCode: string }) {
  return `${input.ownerName}|${input.address}|${input.city}|${input.state}|${input.zipCode}`.trim().toLowerCase();
}

function clamp(n: number, min: number, max: number) {
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

function confidenceBucket(v: number) {
  if (v >= 0.75) return "high";
  if (v >= 0.45) return "medium";
  return "low";
}

function urgencyTier(score: number) {
  if (score >= 75) return "hot";
  if (score >= 45) return "warm";
  return "cold";
}

function summarizeReasons(reasons: Array<{ label: string; points: number }>) {
  const parts = reasons.slice(0, 4).map((r) => `${r.label} (+${r.points})`);
  const s = parts.join("; ");
  return s.length > 400 ? s.slice(0, 397) + "..." : s;
}

function safeParseJsonArrayCount(v: unknown): number {
  try {
    const parsed = JSON.parse(String(v || "[]"));
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

function parseJsonArray(v: unknown): string[] {
  try {
    const parsed = JSON.parse(String(v || "[]"));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function uniqStrings(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values.map((s) => String(s || "").trim()).filter(Boolean)) {
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

async function addJobEvent(jobId: number, status: string, message: string | null, metadataJson: Record<string, unknown> = {}) {
  await storage.createSkipTraceJobEvent({
    jobId,
    status,
    message,
    metadataJson,
  } as any);
}

/** Record a paid lookup's cost in the spend ledger. Never throws. */
async function recordPaidSpend(input: { jobId: number; providerName: string; costCents: number }) {
  const costCents = Math.max(0, Math.floor(Number(input.costCents) || 0));
  if (!isPaidSkipTraceProvider(input.providerName) || costCents <= 0) return;
  try {
    await storage.recordSkipTraceSpend({ jobId: input.jobId, provider: input.providerName, costCents } as any);
  } catch (e: any) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_spend_ledger", kind: "record_failed", jobId: input.jobId, message: String(e?.message || e) }));
  }
}

function isInsufficientCredits(out: SkipTraceOutput): boolean {
  return out.status === "fail" && String((out as any).errorMessage || "").startsWith("insufficient_credits");
}

/**
 * Persistent admin alert for 402s. Dedupes on provider so one empty balance
 * doesn't spam the alerts table; emits even when creation races.
 */
async function raiseInsufficientCreditsAlert(input: { jobId: number; providerName: string; entityType: SkipTraceEntityType; entityId: number }) {
  try {
    const existing = await storage.listUnresolvedSkipTraceAlerts(50);
    const dup = existing.some((a: any) => {
      if (String((a as any).type || "") !== "insufficient_credits") return false;
      const meta = (a as any).metadataJson;
      const metaObj = typeof meta === "string" ? (() => { try { return JSON.parse(meta); } catch { return {}; } })() : (meta || {});
      return String(metaObj?.provider || "") === input.providerName;
    });
    if (!dup) {
      await storage.createSkipTraceAlert({
        type: "insufficient_credits",
        message: `Skip-trace provider "${input.providerName}" returned 402 (insufficient credits). Top up credits to resume paid lookups — free public research keeps running.`,
        metadataJson: { provider: input.providerName, jobId: input.jobId, entityType: input.entityType, entityId: input.entityId },
      } as any);
    }
  } catch (e: any) {
    console.error(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_alert", kind: "alert_failed", jobId: input.jobId, message: String(e?.message || e) }));
  }
}

async function loadEntity(input: { entityType: SkipTraceEntityType; entityId: number }) {
  if (input.entityType === "lead") {
    const lead = await storage.getLeadById(input.entityId);
    if (!lead) throw new HttpError({ statusCode: 404, message: "Lead not found" });
    return { lead, property: null as Property | null, sourceLead: null as Lead | null };
  }

  const property = await storage.getPropertyById(input.entityId);
  if (!property) throw new HttpError({ statusCode: 404, message: "Opportunity not found" });
  let sourceLead: Lead | null = null;
  const sourceLeadId = (property as any).sourceLeadId ? Number((property as any).sourceLeadId) : null;
  if (sourceLeadId) {
    try {
      sourceLead = (await storage.getLeadById(sourceLeadId)) ?? null;
    } catch {
      sourceLead = null;
    }
  }
  return { lead: null as Lead | null, property, sourceLead };
}

function requireProviderInput(input: {
  entityType: SkipTraceEntityType;
  lead: Lead | null;
  property: Property | null;
  sourceLead: Lead | null;
  ownerNameOverride?: string | null;
}) {
  if (input.entityType === "lead") {
    const lead = input.lead as any;
    const ownerName = String(lead?.ownerName || "").trim();
    const address = String(lead?.address || "").trim();
    const city = String(lead?.city || "").trim();
    const state = String(lead?.state || "").trim();
    const zipCode = String(lead?.zipCode || "").trim();
    if (!ownerName || !address || !city || !state || !zipCode) throw new HttpError({ statusCode: 400, message: "Lead is missing required fields" });
    return {
      ownerName, address, city, state, zipCode,
      mailingAddress: String(lead?.ownerMailingAddress || "").trim() || null,
      mailingCity: String(lead?.ownerMailingCity || "").trim() || null,
      mailingState: String(lead?.ownerMailingState || "").trim() || null,
      mailingZip: String(lead?.ownerMailingZip || "").trim() || null,
    };
  }

  const property = input.property as any;
  const ownerName = String((input.sourceLead as any)?.ownerName ?? input.ownerNameOverride ?? "").trim();
  const address = String(property?.address || "").trim();
  const city = String(property?.city || "").trim();
  const state = String(property?.state || "").trim();
  const zipCode = String(property?.zipCode || "").trim();
  if (!ownerName || !address || !city || !state || !zipCode) throw new HttpError({ statusCode: 400, message: "Opportunity is missing required fields" });
  const mailSrc: any = input.sourceLead ?? property;
  return {
    ownerName, address, city, state, zipCode,
    mailingAddress: String(mailSrc?.ownerMailingAddress || "").trim() || null,
    mailingCity: String(mailSrc?.ownerMailingCity || "").trim() || null,
    mailingState: String(mailSrc?.ownerMailingState || "").trim() || null,
    mailingZip: String(mailSrc?.ownerMailingZip || "").trim() || null,
  };
}

export async function createSkipTraceJob(input: {
  entityType: SkipTraceEntityType;
  entityId: number;
  mode: SkipTraceMode;
  requestedByUserId: number;
  idempotencyKey?: string | null;
  /** Per-job provider override ("auto" or unset = env/config default). */
  providerName?: string | null;
}): Promise<SkipTraceJob> {
  const normalizedProvider = normalizeProviderName(input.providerName);
  const job = await storage.createSkipTraceJob({
    entityType: input.entityType,
    entityId: input.entityId,
    requestedByUserId: input.requestedByUserId,
    mode: input.mode,
    status: "queued",
    idempotencyKey: input.idempotencyKey ?? null,
    providerName: normalizedProvider === "auto" ? null : (normalizedProvider ?? null),
  } as any);
  await addJobEvent(job.id, "queued", null, { mode: input.mode, providerName: normalizedProvider ?? "auto" });
  return job;
}

async function persistLeadScoreSnapshot(input: {
  job: SkipTraceJob;
  entityType: SkipTraceEntityType;
  entityId: number;
  lead: Lead | null;
  sourceLead: Lead | null;
  providerResult: SkipTraceResult | null;
}) {
  const lead = input.entityType === "lead" ? input.lead : input.sourceLead;
  const leadAny: any = lead as any;
  const tags = Array.isArray(leadAny?.tags) ? leadAny.tags.filter(Boolean) : [];
  const hasPhone =
    Boolean(String(leadAny?.ownerPhone || "").trim()) ||
    (input.providerResult ? safeParseJsonArrayCount((input.providerResult as any).phonesJson) > 0 : false);
  const hasEmail =
    Boolean(String(leadAny?.ownerEmail || "").trim()) ||
    (input.providerResult ? safeParseJsonArrayCount((input.providerResult as any).emailsJson) > 0 : false);
  // RELAS wiring: derive factors from the record itself. The stored
  // relasScore is the OUTPUT of scoring, never an input (the old code
  // fed it back in as "motivation").
  const derived = deriveRelasInput(leadAny || {});
  // Best-candidate confidence from the provider result's contact scores,
  // when present, feeds RELAS contactability (presence alone is weak).
  let bestPhoneConfidence: number | null = derived.input.bestPhoneConfidence ?? null;
  let bestEmailConfidence: number | null = derived.input.bestEmailConfidence ?? null;
  try {
    const raw = JSON.parse(String((input.providerResult as any)?.rawResponseJson || "{}"));
    const scores = raw?.contactScores;
    const top = (list: any) => Array.isArray(list) && list.length
      ? Math.max(...list.map((x: any) => Number(x?.confidence) || 0)) : null;
    bestPhoneConfidence = top(scores?.phones) ?? bestPhoneConfidence;
    bestEmailConfidence = top(scores?.emails) ?? bestEmailConfidence;
  } catch {}
  const r = computeLeadScore(
    {
      ...derived.input,
      tags,
      hasPhone,
      hasEmail,
      bestPhoneConfidence,
      bestEmailConfidence,
    },
    {},
  );

  const scoreTotal = clamp(Math.round(r.score), 0, 100);
  const snapshot = await storage.createLeadScoreSnapshot({
    entityType: input.entityType,
    entityId: input.entityId,
    jobId: input.job.id,
    scoreTotal,
    confidence: confidenceBucket(r.confidence),
    urgencyTier: urgencyTier(scoreTotal),
    reasonSummary: summarizeReasons([...r.reasons, ...r.signalReasons]),
    factorsJson: [
      ...r.factorsJson,
      { key: "contactability", label: `Contactability: ${r.contactability.tier}`, weight: 0, value: r.contactability.score, points: 0, confidenceWeight: 0, urgencyPoints: 0 },
      { key: "effective_score", label: `Effective score (core ${r.score} + signals ${r.signalPoints})`, weight: 0, value: r.effectiveScore, points: 0, confidenceWeight: 0, urgencyPoints: 0 },
    ],
  } as any);

  return snapshot;
}

/** Score candidates (own-code matching) after a fail-closed suppression
 *  check. Only an unsuppressed candidate at/above the confidence threshold
 *  may be written onto the lead — a low-confidence guess stays in the
 *  result/evidence for a human, it does not become the lead's phone. */
async function rankWithSuppression(
  candidates: ContactCandidate[],
  ctx: { ownerName: string; address: string; state: string },
): Promise<{ ranked: RankedContacts; checkErrors: string[] }> {
  const { checkErrors } = await applySuppressionChecks(candidates);
  return { ranked: rankContactCandidates(candidates, ctx), checkErrors };
}

function contactScoresJson(ranked: RankedContacts, checkErrors: string[]) {
  return {
    phones: ranked.phones.map((p) => ({ value: p.value, confidence: p.confidence, grade: p.grade, suppressed: p.suppressed, reasons: p.reasons, warnings: p.warnings })),
    emails: ranked.emails.map((e) => ({ value: e.value, confidence: e.confidence, grade: e.grade, suppressed: e.suppressed, reasons: e.reasons, warnings: e.warnings })),
    bestPhone: ranked.bestPhone?.value ?? null,
    bestEmail: ranked.bestEmail?.value ?? null,
    accuracyReport: ranked.report,
    suppressionCheckErrors: checkErrors,
  };
}

type ProviderStepResult = {
  providerResult: SkipTraceResult | null;
  cached: boolean;
  pending: boolean;
  /** True when the paid lane was skipped by kill switch / spend cap policy. */
  skipped: boolean;
  lead: Lead | null;
  sourceLead: Lead | null;
};

async function runProviderStep(input: {
  job: SkipTraceJob;
  entityType: SkipTraceEntityType;
  entityId: number;
  requestedByUserId: number;
  ownerNameOverride?: string | null;
}): Promise<ProviderStepResult> {
  const entity = await loadEntity({ entityType: input.entityType, entityId: input.entityId });
  const providerInput = requireProviderInput({ entityType: input.entityType, ...entity, ownerNameOverride: input.ownerNameOverride });

  const cacheKey = skipTraceCacheKey(providerInput);
  const existing = await storage.getLatestSkipTraceByCacheKey(cacheKey);

  const now = Date.now();
  const ms90d = 1000 * 60 * 60 * 24 * 90;
  const ms5m = 1000 * 60 * 5;

  if (existing && String((existing as any).status || "") === "success" && (existing as any).completedAt) {
    const completedAtMs = new Date((existing as any).completedAt).getTime();
    // Never reuse mock-provider rows: mock contacts are synthetic and must
    // not leak into live lookups.
    const cacheCompatible = String((existing as any).providerName || "").toLowerCase() !== "mock";
    if (cacheCompatible && Number.isFinite(completedAtMs) && now - completedAtMs < ms90d) {
      const cached = await storage.createSkipTraceResult({
        jobId: input.job.id,
        leadId: input.entityType === "lead" ? input.entityId : (entity.sourceLead as any)?.id ?? null,
        propertyId: input.entityType === "opportunity" ? input.entityId : null,
        providerName: String((existing as any).providerName || "cached"),
        status: "success",
        phonesJson: String((existing as any).phonesJson || "[]"),
        emailsJson: String((existing as any).emailsJson || "[]"),
        costCents: 0,
        cacheKey,
        requestedAt: new Date(),
        completedAt: new Date(),
        rawResponseJson: JSON.stringify({ cachedFromId: (existing as any).id, raw: (existing as any).rawResponseJson ?? null }),
      } as any);

      await storage.updateSkipTraceJob(input.job.id, { providerName: cached.providerName } as any);
      await addJobEvent(input.job.id, "provider_cached", null, { skipTraceResultId: cached.id });
      await storage.createGlobalActivity({
        userId: input.requestedByUserId,
        action: "skip_trace_cached",
        description: `Skip trace cache hit: ${providerInput.address}`,
        metadata: JSON.stringify({ entityType: input.entityType, entityId: input.entityId, skipTraceId: cached.id }),
      } as any);
      return { providerResult: cached, cached: true, pending: false, skipped: false, lead: entity.lead, sourceLead: entity.sourceLead };
    }
  }

  if (existing && String((existing as any).status || "") === "pending" && (existing as any).requestedAt) {
    const requestedAtMs = new Date((existing as any).requestedAt).getTime();
    const pendingCompatible = String((existing as any).providerName || "").toLowerCase() !== "mock";
    if (pendingCompatible && Number.isFinite(requestedAtMs) && now - requestedAtMs < ms5m && (existing as any).jobId) {
      await addJobEvent(input.job.id, "provider_pending", null, { existingJobId: (existing as any).jobId, skipTraceResultId: (existing as any).id });
      return { providerResult: existing, cached: false, pending: true, skipped: false, lead: entity.lead, sourceLead: entity.sourceLead };
    }
  }

  // Per-job provider selection: the job's providerName wins ("auto"/unset =
  // env + config default). Normalized at creation, so an unknown value here
  // falls back safely instead of throwing inside the worker.
  const jobProviderName = normalizeProviderName((input.job as any).providerName) ?? "auto";
  const provider = resolveJobSkipTraceProvider(jobProviderName) ?? getSkipTraceProvider();
  await storage.updateSkipTraceJob(input.job.id, { providerName: provider.name } as any);

  // Spend caps + kill switch: paid lookups need budget headroom. On block the
  // paid lane is skipped (public research still runs in "both" mode).
  if (isPaidSkipTraceProvider(provider.name)) {
    const settings = await getSkipTraceRuntimeSettings();
    const { todaySpendCents, monthSpendCents } = await getSpendSummary();
    const verdict = checkSpendAllowed({
      killSwitch: settings.killSwitch,
      caps: settings.caps,
      dailySpendCents: todaySpendCents,
      monthlySpendCents: monthSpendCents,
      estimatedCostCents: estimatePaidLookupCostCents(provider.name),
    });
    if (verdict.blocked) {
      const eventName = verdict.reason === "kill_switch" ? "kill_switch" : "spend_cap_hit";
      const message =
        verdict.reason === "kill_switch"
          ? "Paid skip-trace lookups are disabled by the kill switch."
          : `Paid skip-trace lookup blocked: ${verdict.reason === "daily_cap" ? "daily" : "monthly"} spend cap reached.`;
      await addJobEvent(input.job.id, eventName, message, {
        provider: provider.name,
        dailySpendCents: todaySpendCents,
        monthlySpendCents: monthSpendCents,
        dailyCapCents: settings.caps.dailyCapCents,
        monthlyCapCents: settings.caps.monthlyCapCents,
      });
      await storage.createGlobalActivity({
        userId: input.requestedByUserId,
        action: eventName,
        description: `Skip trace ${verdict.reason === "kill_switch" ? "kill switch" : "spend cap"} blocked paid lookup: ${providerInput.address}`,
        metadata: JSON.stringify({ entityType: input.entityType, entityId: input.entityId, provider: provider.name, reason: verdict.reason }),
      } as any);
      return { providerResult: null, cached: false, pending: false, skipped: true, lead: entity.lead, sourceLead: entity.sourceLead };
    }
  }

  const pendingRow = await storage.createSkipTraceResult({
    jobId: input.job.id,
    leadId: input.entityType === "lead" ? input.entityId : (entity.sourceLead as any)?.id ?? null,
    propertyId: input.entityType === "opportunity" ? input.entityId : null,
    providerName: provider.name,
    status: "pending",
    phonesJson: "[]",
    emailsJson: "[]",
    cacheKey,
    requestedAt: new Date(),
  } as any);

  await addJobEvent(input.job.id, "provider_requested", null, { skipTraceResultId: pendingRow.id, provider: provider.name });
  await storage.createGlobalActivity({
    userId: input.requestedByUserId,
    action: "skip_trace_requested",
    description: `Skip trace requested: ${providerInput.address}`,
    metadata: JSON.stringify({ entityType: input.entityType, entityId: input.entityId, skipTraceId: pendingRow.id, provider: provider.name }),
  } as any);

  let updated: SkipTraceResult = pendingRow as any;
  try {
    let out = await provider.skipTrace(providerInput);
    // Optional free-tier validation waterfall: cleans/annotates the provider's
    // phones before they reach the dialer. Never blocks enrichment on error.
    if (out.status === "success" && isValidationEnabled()) {
      try {
        const v = await validatePhones(out.phones || []);
        out = { ...out, phones: v.phones, evidence: [...(out.evidence || []), ...v.evidence] };
      } catch (e: any) {
        await addJobEvent(input.job.id, "validation_skipped", String(e?.message || e).slice(0, 200), {});
      }
    }
    if (out.status === "success") {
      const candidates: ContactCandidate[] = [
        ...(out.phones || []).map((value) => ({ kind: "phone" as const, value, sources: [{ sourceType: provider.name, nameOnSource: providerInput.ownerName, addressOnSource: providerInput.address, seenAt: new Date().toISOString() }] })),
        ...(out.emails || []).map((value) => ({ kind: "email" as const, value, sources: [{ sourceType: provider.name, nameOnSource: providerInput.ownerName, addressOnSource: providerInput.address, seenAt: new Date().toISOString() }] })),
      ];
      const { ranked, checkErrors } = await rankWithSuppression(candidates, providerInput);
      const rawObj = out.raw && typeof out.raw === "object" ? out.raw as Record<string, unknown> : { raw: out.raw ?? null };
      updated = (await storage.updateSkipTraceResult(pendingRow.id, {
        status: "success",
        // Ranked best-first; suppressed candidates stay visible for audit.
        phonesJson: JSON.stringify(ranked.phones.filter((p) => p.valid).map((p) => p.value)),
        emailsJson: JSON.stringify(ranked.emails.filter((e) => e.valid).map((e) => e.value)),
        costCents: out.costCents,
        completedAt: new Date(),
        rawResponseJson: JSON.stringify({ ...rawObj, contactScores: contactScoresJson(ranked, checkErrors) }),
      } as any)) as any;

      await recordPaidSpend({ jobId: input.job.id, providerName: provider.name, costCents: out.costCents });

      const leadToPatch = input.entityType === "lead" ? entity.lead : entity.sourceLead;
      const leadId = (leadToPatch as any)?.id ? Number((leadToPatch as any).id) : null;
      // Mock contacts are synthetic — never write them onto real lead records.
      // Only the best unsuppressed, above-threshold candidate is written.
      if (leadId && provider.name !== "mock") {
        const leadPatch: any = {};
        if (!String((leadToPatch as any).ownerPhone || "").trim() && ranked.bestPhone) leadPatch.ownerPhone = ranked.bestPhone.value;
        if (!String((leadToPatch as any).ownerEmail || "").trim() && ranked.bestEmail) leadPatch.ownerEmail = ranked.bestEmail.value;
        if (Object.keys(leadPatch).length) await storage.updateLead(leadId, leadPatch);
      }

      for (const ev of (out as any).evidence || []) {
        await storage.createSkipTraceEvidence({
          jobId: input.job.id,
          entityType: input.entityType,
          entityId: input.entityId,
          sourceType: String(ev?.sourceType || "other"),
          sourceUrl: ev?.sourceUrl ? String(ev.sourceUrl) : null,
          extractedJson: ev?.extracted ?? {},
          confidenceJson: ev?.confidence ?? {},
          notes: ev?.notes ? String(ev.notes) : null,
          screenshotRef: ev?.screenshotRef ? String(ev.screenshotRef) : null,
        } as any);
      }

      await addJobEvent(input.job.id, "provider_success", null, { skipTraceResultId: updated.id, phones: out.phones?.length || 0, emails: out.emails?.length || 0, costCents: out.costCents });
      await storage.createGlobalActivity({
        userId: input.requestedByUserId,
        action: "skip_trace_success",
        description: `Skip trace success: ${providerInput.address}`,
        metadata: JSON.stringify({ entityType: input.entityType, entityId: input.entityId, skipTraceId: updated.id, phones: out.phones?.length || 0, emails: out.emails?.length || 0, costCents: out.costCents }),
      } as any);
    } else {
      updated = (await storage.updateSkipTraceResult(pendingRow.id, {
        status: "fail",
        phonesJson: JSON.stringify(out.phones || []),
        emailsJson: JSON.stringify(out.emails || []),
        costCents: out.costCents,
        completedAt: new Date(),
        rawResponseJson: JSON.stringify(out.raw ?? null),
      } as any)) as any;

      await recordPaidSpend({ jobId: input.job.id, providerName: provider.name, costCents: out.costCents });
      if (isInsufficientCredits(out)) {
        await raiseInsufficientCreditsAlert({ jobId: input.job.id, providerName: provider.name, entityType: input.entityType, entityId: input.entityId });
      }
      for (const ev of (out as any).evidence || []) {
        await storage.createSkipTraceEvidence({
          jobId: input.job.id,
          entityType: input.entityType,
          entityId: input.entityId,
          sourceType: String(ev?.sourceType || "other"),
          sourceUrl: ev?.sourceUrl ? String(ev.sourceUrl) : null,
          extractedJson: ev?.extracted ?? {},
          confidenceJson: ev?.confidence ?? {},
          notes: ev?.notes ? String(ev.notes) : null,
          screenshotRef: ev?.screenshotRef ? String(ev.screenshotRef) : null,
        } as any);
      }

      await addJobEvent(input.job.id, "provider_fail", String((out as any).errorMessage || "failed") || null, { skipTraceResultId: updated.id, costCents: out.costCents });
      await storage.createGlobalActivity({
        userId: input.requestedByUserId,
        action: "skip_trace_failed",
        description: `Skip trace failed: ${providerInput.address}`,
        metadata: JSON.stringify({ entityType: input.entityType, entityId: input.entityId, skipTraceId: updated.id, error: (out as any).errorMessage || "failed", costCents: out.costCents }),
      } as any);
    }
  } catch (e: any) {
    updated = (await storage.updateSkipTraceResult(pendingRow.id, {
      status: "fail",
      completedAt: new Date(),
      rawResponseJson: JSON.stringify({ error: String(e?.message || e) }),
    } as any)) as any;
    await addJobEvent(input.job.id, "provider_fail", String(e?.message || e) || null, { skipTraceResultId: updated.id });
    await storage.createGlobalActivity({
      userId: input.requestedByUserId,
      action: "skip_trace_failed",
      description: `Skip trace failed: ${providerInput.address}`,
      metadata: JSON.stringify({ entityType: input.entityType, entityId: input.entityId, skipTraceId: updated.id, error: String(e?.message || e) }),
    } as any);
  }

  return { providerResult: updated, cached: false, pending: false, skipped: false, lead: entity.lead, sourceLead: entity.sourceLead };
}

async function runPublicResearchStep(input: {
  job: SkipTraceJob;
  entityType: SkipTraceEntityType;
  entityId: number;
  ownerNameOverride?: string | null;
  runner: PublicResearchRunner;
}) {
  const entity = await loadEntity({ entityType: input.entityType, entityId: input.entityId });
  const providerInput = requireProviderInput({ entityType: input.entityType, ...entity, ownerNameOverride: input.ownerNameOverride });

  const out = await input.runner.run({
    entityType: input.entityType,
    entityId: input.entityId,
    ownerName: providerInput.ownerName,
    address: providerInput.address,
    city: providerInput.city,
    state: providerInput.state,
    zipCode: providerInput.zipCode,
  });

  for (const ev of out.evidence || []) {
    await storage.createSkipTraceEvidence({
      jobId: input.job.id,
      entityType: input.entityType,
      entityId: input.entityId,
      sourceType: String(ev.sourceType || "other"),
      sourceUrl: ev.sourceUrl ? String(ev.sourceUrl) : null,
      extractedJson: ev.extracted ?? {},
      confidenceJson: ev.confidence ?? {},
      notes: ev.notes ? String(ev.notes) : null,
      screenshotRef: ev.screenshotRef ? String(ev.screenshotRef) : null,
    } as any);
  }

  const publicStatus = String(out.status || "unknown").toLowerCase();
  await addJobEvent(input.job.id, `public_${publicStatus}`, out.message ? String(out.message) : null, { runner: input.runner.name, evidenceCount: (out.evidence || []).length });
  return out;
}

export async function runSkipTraceJob(jobId: number, input?: { ownerNameOverride?: string | null }): Promise<{ job: SkipTraceJob; scoreSnapshot: LeadScoreSnapshot | null }> {
  const job = await storage.getSkipTraceJobById(jobId);
  if (!job) throw new HttpError({ statusCode: 404, message: "Job not found" });

  if (job.status === "completed" || job.status === "failed") {
    const existing = (await storage.listLeadScoreSnapshotsByJobId(job.id))[0] ?? null;
    return { job, scoreSnapshot: existing };
  }

  if (job.status === "running") {
    const existing = (await storage.listLeadScoreSnapshotsByJobId(job.id))[0] ?? null;
    return { job, scoreSnapshot: existing };
  }

  if (job.status !== "queued") {
    const existing = (await storage.listLeadScoreSnapshotsByJobId(job.id))[0] ?? null;
    return { job, scoreSnapshot: existing };
  }

  const startedAt = new Date();
  const running = await storage.claimSkipTraceJobForRun(job.id, startedAt);
  if (!running) {
    const refreshed = await storage.getSkipTraceJobById(job.id);
    if (!refreshed) throw new HttpError({ statusCode: 404, message: "Job not found" });
    const existing = (await storage.listLeadScoreSnapshotsByJobId(refreshed.id))[0] ?? null;
    return { job: refreshed, scoreSnapshot: existing };
  }
  await addJobEvent(running.id, "running", null);

  let providerResult: SkipTraceResult | null = null;
  let lead: Lead | null = null;
  let sourceLead: Lead | null = null;

  const runner = getPublicResearchRunner();

  try {
    const mode = String(running.mode || "").trim().toLowerCase();
    const entityType = String(running.entityType || "").trim().toLowerCase() as SkipTraceEntityType;
    const entityId = Number(running.entityId);
    const requestedByUserId = (running as any).requestedByUserId ? Number((running as any).requestedByUserId) : 0;
    let providerPending = false;

    if (mode === "provider" || mode === "both") {
      const out = await runProviderStep({ job: running, entityType, entityId, requestedByUserId, ownerNameOverride: input?.ownerNameOverride ?? null });
      providerResult = out.providerResult;
      lead = out.lead;
      sourceLead = out.sourceLead;
      providerPending = out.pending;
      if (out.skipped) {
        await addJobEvent(running.id, "provider_skipped", "Paid provider lane skipped by spend policy (kill switch / cap).", { mode });
      }
    }

    if (mode === "public_research" || mode === "both") {
      const pubOut = await runPublicResearchStep({ job: running, entityType, entityId, ownerNameOverride: input?.ownerNameOverride ?? null, runner });

      // Surface free-research contacts alongside provider contacts: collect the
      // phones/emails the runner extracted (owner-anchored) and merge them into
      // the provider result row — or synthesize one for public-only mode.
      let pubPhones = uniqStrings((pubOut.evidence || []).flatMap((ev) => Array.isArray(ev.extracted?.phones) ? (ev.extracted.phones as unknown[]).map(String) : []));
      const pubEmails = uniqStrings((pubOut.evidence || []).flatMap((ev) => Array.isArray(ev.extracted?.emails) ? (ev.extracted.emails as unknown[]).map(String) : []));

      // Free-lane validation: clean + annotate public-research phones with the
      // same waterfall as the paid lane, before they reach the dialer.
      // Never blocks enrichment on error.
      if (isValidationEnabled() && pubPhones.length) {
        try {
          const v = await validatePhones(pubPhones);
          pubPhones = v.phones;
          for (const ev of v.evidence) {
            await storage.createSkipTraceEvidence({
              jobId: running.id,
              entityType,
              entityId,
              sourceType: String(ev.sourceType || "other"),
              sourceUrl: ev.sourceUrl ? String(ev.sourceUrl) : null,
              extractedJson: ev.extracted ?? {},
              confidenceJson: ev.confidence ?? {},
              notes: ev.notes ? String(ev.notes) : null,
              screenshotRef: ev.screenshotRef ? String(ev.screenshotRef) : null,
            } as any);
          }
        } catch (e: any) {
          await addJobEvent(running.id, "validation_skipped", String(e?.message || e).slice(0, 200), {});
        }
      }

      if (pubPhones.length || pubEmails.length) {
        if (providerResult) {
          const mergedPhones = uniqStrings([...parseJsonArray((providerResult as any).phonesJson), ...pubPhones]);
          const mergedEmails = uniqStrings([...parseJsonArray((providerResult as any).emailsJson), ...pubEmails]);
          let rawNote: Record<string, unknown> = {};
          try {
            const prevRaw = JSON.parse(String((providerResult as any).rawResponseJson || "{}"));
            if (prevRaw && typeof prevRaw === "object") rawNote = prevRaw;
          } catch {}
          providerResult = (await storage.updateSkipTraceResult((providerResult as any).id, {
            phonesJson: JSON.stringify(mergedPhones),
            emailsJson: JSON.stringify(mergedEmails),
            rawResponseJson: JSON.stringify({ ...rawNote, publicResearchContacts: { phones: pubPhones, emails: pubEmails, runner: runner.name } }),
          } as any)) as any;
        } else {
          let pubCacheKey = "";
          try {
            const ent = await loadEntity({ entityType, entityId });
            const pi = requireProviderInput({ entityType, ...ent, ownerNameOverride: input?.ownerNameOverride ?? null });
            pubCacheKey = skipTraceCacheKey(pi);
          } catch {
            pubCacheKey = `public_research|${entityType}|${entityId}`;
          }
          const created = await storage.createSkipTraceResult({
            jobId: running.id,
            leadId: entityType === "lead" ? entityId : (sourceLead as any)?.id ?? null,
            propertyId: entityType === "opportunity" ? entityId : null,
            providerName: runner.name,
            status: "success",
            phonesJson: JSON.stringify(pubPhones),
            emailsJson: JSON.stringify(pubEmails),
            costCents: 0,
            cacheKey: pubCacheKey,
            requestedAt: new Date(),
            completedAt: new Date(),
            rawResponseJson: JSON.stringify({ provider: runner.name, source: "public_research" }),
          } as any);
          providerResult = created as any;
          await storage.updateSkipTraceJob(running.id, { providerName: runner.name } as any);
        }

        // Fill empty lead contact fields from public research: only the
        // best unsuppressed, above-threshold candidate (same rule as the
        // provider step), scored from the evidence that produced it.
        const leadToPatch = entityType === "lead" ? lead : sourceLead;
        const leadId = (leadToPatch as any)?.id ? Number((leadToPatch as any).id) : null;
        if (leadId && runner.name !== "mock") {
          const ent2 = await loadEntity({ entityType, entityId });
          const pi2 = requireProviderInput({ entityType, ...ent2, ownerNameOverride: input?.ownerNameOverride ?? null });
          const { ranked } = await rankWithSuppression(
            candidatesFromOwnedData({ evidence: (pubOut.evidence || []).map((ev) => ({ sourceType: ev.sourceType, sourceUrl: ev.sourceUrl, extracted: ev.extracted ?? null })) }),
            pi2,
          );
          const leadPatch: any = {};
          if (!String((leadToPatch as any).ownerPhone || "").trim() && ranked.bestPhone) leadPatch.ownerPhone = ranked.bestPhone.value;
          if (!String((leadToPatch as any).ownerEmail || "").trim() && ranked.bestEmail) leadPatch.ownerEmail = ranked.bestEmail.value;
          if (Object.keys(leadPatch).length) await storage.updateLead(leadId, leadPatch);
        }
      }
    }

    if (providerPending) {
      const requeued = await storage.updateSkipTraceJob(running.id, { status: "queued", startedAt: null, errorMessage: null } as any);
      await addJobEvent(running.id, "waiting", "Waiting for provider result", { providerPending: true });
      return { job: requeued, scoreSnapshot: null };
    }

    const scoreSnapshot = await persistLeadScoreSnapshot({ job: running, entityType, entityId, lead, sourceLead, providerResult });
    const completed = await storage.updateSkipTraceJob(running.id, { status: "completed", completedAt: new Date() } as any);
    await addJobEvent(running.id, "completed", null, { leadScoreSnapshotId: scoreSnapshot.id });
    return { job: completed, scoreSnapshot };
  } catch (e: any) {
    const errorMessage = String(e?.message || e || "Job failed");
    const failed = await storage.updateSkipTraceJob(running.id, { status: "failed", completedAt: new Date(), errorMessage } as any);
    await addJobEvent(running.id, "failed", errorMessage);
    throw Object.assign(e instanceof Error ? e : new Error(errorMessage), { statusCode: (e as any)?.statusCode ?? 500, job: failed });
  }
}

export async function runProviderSkipTraceForEntity(input: {
  entityType: SkipTraceEntityType;
  entityId: number;
  requestedByUserId: number;
  ownerNameOverride?: string | null;
}): Promise<
  | { cached: true; pending?: false; jobId: number; providerResult: SkipTraceResult }
  | { cached: false; pending: true; providerResult: SkipTraceResult }
  | { cached: false; pending?: false; jobId: number; providerResult: SkipTraceResult }
> {
  const entity = await loadEntity({ entityType: input.entityType, entityId: input.entityId });
  const providerInput = requireProviderInput({ entityType: input.entityType, ...entity, ownerNameOverride: input.ownerNameOverride });
  const cacheKey = skipTraceCacheKey(providerInput);
  const existing = await storage.getLatestSkipTraceByCacheKey(cacheKey);

  const now = Date.now();
  const ms90d = 1000 * 60 * 60 * 24 * 90;
  const ms5m = 1000 * 60 * 5;

  if (existing && String((existing as any).status || "") === "success" && (existing as any).completedAt) {
    const completedAtMs = new Date((existing as any).completedAt).getTime();
    // Never reuse mock-provider rows: mock contacts are synthetic and must
    // not leak into live lookups.
    const cacheCompatible = String((existing as any).providerName || "").toLowerCase() !== "mock";
    if (cacheCompatible && Number.isFinite(completedAtMs) && now - completedAtMs < ms90d) {
      const job = await createSkipTraceJob({ entityType: input.entityType, entityId: input.entityId, mode: "provider", requestedByUserId: input.requestedByUserId });
      await runSkipTraceJob(job.id, { ownerNameOverride: input.ownerNameOverride ?? null });
      const providerResult = input.entityType === "lead" ? await storage.getLatestSkipTraceForLead(input.entityId) : await storage.getLatestSkipTraceForProperty(input.entityId);
      if (!providerResult) throw new HttpError({ statusCode: 500, message: "Skip trace result missing" });
      return { cached: true, jobId: job.id, providerResult };
    }
  }

  if (existing && String((existing as any).status || "") === "pending" && (existing as any).requestedAt) {
    const requestedAtMs = new Date((existing as any).requestedAt).getTime();
    const pendingCompatible = String((existing as any).providerName || "").toLowerCase() !== "mock";
    if (pendingCompatible && Number.isFinite(requestedAtMs) && now - requestedAtMs < ms5m) {
      return { cached: false, pending: true, providerResult: existing };
    }
  }

  const job = await createSkipTraceJob({ entityType: input.entityType, entityId: input.entityId, mode: "provider", requestedByUserId: input.requestedByUserId });
  await runSkipTraceJob(job.id, { ownerNameOverride: input.ownerNameOverride ?? null });
  const providerResult = input.entityType === "lead" ? await storage.getLatestSkipTraceForLead(input.entityId) : await storage.getLatestSkipTraceForProperty(input.entityId);
  if (!providerResult) throw new HttpError({ statusCode: 500, message: "Skip trace result missing" });
  return { cached: false, jobId: job.id, providerResult };
}

export function isHttpError(e: any): e is HttpError {
  return !!e && typeof e.statusCode === "number";
}

import crypto from "node:crypto";
import { storage } from "../../storage.js";
import { createTask } from "../tasks/task-service.js";
import { sendEmail } from "../messaging/email-router.js";
import { telnyx } from "../telecom/telnyx-client.js";
import {
  checkEmailContactable, checkPhoneContactable, minimizeEventForStorage,
  quietHoursDecision, redactSecretsDeep, withUnsubscribeFooter,
} from "../../outreach-safety.js";

type AutomationEvent = {
  eventType: string;
  occurredAt: string;
  teamId: number;
  actorUserId: number | null;
  entity: { type: string; id: number | null };
  payload: unknown;
}

const MAX_AUTOMATION_DEPTH = 5;

export type DryRunResult = {
  matched: boolean;
  actions: { actionType: string; wouldRun: boolean; reason?: string; config?: Record<string, unknown> }[];
  conditions: { field: string; op: string; value: string; met: boolean }[];
};;

function getByPath(root: any, path: string): any {
  const parts = String(path || "")
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  let cur: any = root;
  for (const p of parts) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = cur[p];
  }
  return cur;
}

function evalRule(event: AutomationEvent, rule: any): boolean {
  const path = String(rule?.path || rule?.field || "").trim();
  const operator = String(rule?.operator || rule?.op || "eq").trim().toLowerCase();
  const expected = rule?.value;
  const actual = path ? getByPath({ event }, path.startsWith("event.") ? path.slice("event.".length) : `event.${path}`) : undefined;

  if (operator === "exists") return typeof actual !== "undefined" && actual !== null;
  if (operator === "eq") return JSON.stringify(actual ?? null) === JSON.stringify(expected ?? null);
  if (operator === "neq") return JSON.stringify(actual ?? null) !== JSON.stringify(expected ?? null);
  if (operator === "contains") return String(actual ?? "").toLowerCase().includes(String(expected ?? "").toLowerCase());
  if (operator === "in") return Array.isArray(expected) && expected.some((v) => JSON.stringify(v) === JSON.stringify(actual));
  if (operator === "includes") return Array.isArray(actual) && actual.some((v) => JSON.stringify(v) === JSON.stringify(expected));
  return false;
}

function evalCondition(event: AutomationEvent, configJson: string | null | undefined): boolean {
  const raw = String(configJson || "").trim();
  if (!raw || raw === "{}") return true;
  let cfg: any;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return false;
  }

  if (Array.isArray(cfg?.rules)) {
    const op = String(cfg?.op || "and").toLowerCase();
    const results = cfg.rules.map((r: any) => evalRule(event, r));
    return op === "or" ? results.some(Boolean) : results.every(Boolean);
  }

  if (cfg && typeof cfg === "object" && (cfg.path || cfg.field)) {
    return evalRule(event, cfg);
  }

  return true;
}

function hmacSha256Hex(secret: string, rawBody: string) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

async function postWebhook(input: { url: string; secret: string; body: any; timeoutMs: number; retries: number }) {
  const deliveryId = crypto.randomUUID();
  const rawBody = JSON.stringify(input.body);
  const sig = hmacSha256Hex(input.secret, rawBody);

  for (let attempt = 0; attempt <= input.retries; attempt++) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), input.timeoutMs);
    try {
      const res = await fetch(input.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-luxe-event-type": String(input.body?.eventType || ""),
          "x-luxe-signature": `sha256=${sig}`,
          "x-luxe-delivery-id": deliveryId,
        },
        body: rawBody,
        signal: controller.signal,
      });
      clearTimeout(t);
      if (res.ok) return { ok: true, deliveryId, status: res.status };
      const txt = await res.text().catch(() => "");
      if (attempt >= input.retries) return { ok: false, deliveryId, status: res.status, error: txt || `Webhook failed: ${res.status}` };
    } catch (e: any) {
      clearTimeout(t);
      if (attempt >= input.retries) return { ok: false, deliveryId, status: 0, error: String(e?.message || e) };
    }
  }
  return { ok: false, deliveryId, status: 0, error: "Webhook failed" };
}

async function resolveTargetUserId(event: AutomationEvent, cfg: any): Promise<number | null> {
  const raw = cfg?.toUserId ?? cfg?.assignedToUserId ?? cfg?.userId ?? cfg?.assignTo;
  if (raw === "actor") return event.actorUserId;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    if (s === "actor") return event.actorUserId;
  }
  return event.actorUserId;
}

async function executeAction(event: AutomationEvent, automationName: string, action: any) {
  const actionType = String(action?.actionType || "").trim();
  const rawCfg = String(action?.configJson || "{}");
  let cfg: any = {};
  try {
    cfg = JSON.parse(rawCfg);
  } catch {}

  if (actionType === "task.create") {
    const title = String(cfg.title || `Automation: ${automationName}`).trim();
    const description = typeof cfg.description === "string" ? cfg.description : null;
    const priority = typeof cfg.priority === "string" ? cfg.priority : "medium";
    const type = typeof cfg.type === "string" ? cfg.type : "general";
    const dueInMinutes = typeof cfg.dueInMinutes === "number" && Number.isFinite(cfg.dueInMinutes) ? cfg.dueInMinutes : null;
    const assignedToUserId = await resolveTargetUserId(event, cfg);
    const dueAt = dueInMinutes !== null ? new Date(Date.now() + dueInMinutes * 60 * 1000) : null;

    const task = await createTask({
      title,
      description,
      type,
      priority,
      dueAt,
      relatedEntityType: event.entity?.type || null,
      relatedEntityId: typeof event.entity?.id === "number" ? event.entity.id : null,
      assignedToUserId: assignedToUserId,
      createdBy: typeof event.actorUserId === "number" ? event.actorUserId : 0,
    } as any);
    return { ok: true, kind: "task", taskId: task.id };
  }

  if (actionType === "notification.create") {
    const toUserId = await resolveTargetUserId(event, cfg);
    if (!toUserId) return { ok: false, kind: "notification", error: "Missing target user" };
    const title = String(cfg.title || `Automation: ${automationName}`).trim();
    const description = typeof cfg.description === "string" ? cfg.description : null;
    const relatedType = event.entity?.type ? String(event.entity.type) : null;
    const relatedId = typeof event.entity?.id === "number" ? event.entity.id : null;

    const notif = await storage.createUserNotification({
      userId: toUserId,
      type: typeof cfg.type === "string" ? cfg.type : "system",
      title,
      description,
      relatedType,
      relatedId,
    } as any);

    const delivery: any = { inApp: { ok: true, notificationId: notif.id }, email: null, sms: null };

    if (cfg.email === true) {
      try {
        const u = await storage.getUserById(toUserId);
        const email = String((u as any)?.email || "").trim();
        if (email) {
          // Automation email respects unsubscribe suppression and carries a
          // signed unsubscribe footer (P0 slice 5); fail closed. Sent via
          // the email router (provider selection); the router has no
          // custom-header support yet, so List-Unsubscribe headers are not
          // forwarded — the signed link in the footer body still ships.
          const decision = await checkEmailContactable(email);
          if (!decision.allowed) {
            delivery.email = { ok: false, skipped: true, error: decision.message, code: decision.code };
          } else {
            const footered = withUnsubscribeFooter({ to: email, text: description || "" });
            const sent = await sendEmail({ to: email, subject: title, text: footered.text, html: footered.html });
            delivery.email = { ok: true, id: sent.id };
          }
        } else {
          delivery.email = { ok: false, skipped: true, error: "Missing email" };
        }
      } catch (e: any) {
        delivery.email = { ok: false, skipped: true, error: String(e?.message || e) };
      }
    }

    if (cfg.sms === true) {
      try {
        const u = await storage.getUserById(toUserId);
        const phone = String((u as any)?.phone || "").trim();
        if (phone) {
          // Automated SMS: suppression + quiet-hours gates, fail closed.
          const suppression = await checkPhoneContactable(phone, "sms");
          const quiet = suppression.allowed ? quietHoursDecision({}) : suppression;
          if (!quiet.allowed) {
            delivery.sms = { ok: false, skipped: true, error: quiet.message, code: quiet.code };
          } else {
            const sent = await telnyx.sendSms({ to: phone, body: [title, description].filter(Boolean).join("\n") });
            delivery.sms = { ok: true, sid: sent.messageId };
          }
        } else {
          delivery.sms = { ok: false, skipped: true, error: "Missing phone" };
        }
      } catch (e: any) {
        delivery.sms = { ok: false, skipped: true, error: String(e?.message || e) };
      }
    }

    return { ok: true, kind: "notification", notificationId: notif.id, delivery };
  }

  if (actionType === "webhook.post") {
    const url = String(cfg.url || "").trim();
    const secret = String(cfg.secret || "").trim();
    if (!url || !/^https:\/\//i.test(url)) return { ok: false, kind: "webhook", error: "Invalid url" };
    // M33: block placeholder/example hosts — "Test Auto" pointed at
    // example.com for weeks and every run consumed a raw HTML page.
    try {
      const host = new URL(url).hostname.toLowerCase();
      if (/(^|\.)example\.(com|org|net)$/.test(host) || host === "localhost" || host === "127.0.0.1" || host.endsWith(".local")) {
        return { ok: false, kind: "webhook", error: `Refusing to post to placeholder host "${host}"` };
      }
    } catch {
      return { ok: false, kind: "webhook", error: "Invalid url" };
    }
    if (!secret) return { ok: false, kind: "webhook", error: "Missing secret" };
    const timeoutMs = typeof cfg.timeoutMs === "number" && Number.isFinite(cfg.timeoutMs) ? cfg.timeoutMs : 5000;
    const retries = typeof cfg.retries === "number" && Number.isFinite(cfg.retries) ? cfg.retries : 2;

    const body = {
      eventType: event.eventType,
      occurredAt: event.occurredAt,
      teamId: event.teamId,
      actorUserId: event.actorUserId,
      entity: event.entity,
      payload: event.payload,
    };

    const out = await postWebhook({ url, secret, body, timeoutMs, retries });
    return { ok: out.ok, kind: "webhook", deliveryId: out.deliveryId, status: out.status, error: out.ok ? null : out.error };
  }


  if (actionType === "tag.add" || actionType === "tag.remove") {
    const tag = String(cfg.tag || "").trim();
    if (!tag) return { ok: false, kind: "tag", error: "Missing tag name" };
    // Real implementation (was fake-success): leads carry a tags array.
    if (event.entity?.type !== "lead" || !event.entity?.id) {
      return { ok: false, kind: "tag", error: "Tag actions only apply to leads" };
    }
    try {
      const lead: any = await storage.getLeadById(event.entity.id);
      if (!lead) return { ok: false, kind: "tag", error: "Lead not found" };
      const current: string[] = Array.isArray(lead.tags) ? lead.tags.map(String) : [];
      const next = actionType === "tag.add"
        ? [...new Set([...current, tag])]
        : current.filter((t) => t !== tag);
      if (next.length !== current.length || next.some((t, i) => t !== current[i])) {
        await storage.updateLead(event.entity.id, { tags: next } as any);
      }
      return { ok: true, kind: "tag", operation: actionType === "tag.add" ? "add" : "remove", tag, entityType: "lead", entityId: event.entity.id, tags: next };
    } catch (e: any) {
      return { ok: false, kind: "tag", error: String(e?.message || e) };
    }
  }

  if (actionType === "stage.change") {
    const rawStage = String(cfg.stage || "").trim().toLowerCase();
    const stage = rawStage === "disposition" ? "in_disposition" : rawStage === "negotiation" ? "negotiating" : rawStage;
    if (!stage) return { ok: false, kind: "stage", error: "Missing target stage" };
    if (event.entity?.type !== "opportunity" || !event.entity?.id) return { ok: false, kind: "stage", error: "Stage change only applies to opportunities" };
    // Closed = paid: automations cannot mint a closed deal.
    if (["sold", "closed", "closed_paid"].includes(stage)) {
      return { ok: false, kind: "stage", error: "Automations cannot move a deal to a closed stage (closed = paid)" };
    }
    try {
      const opp: any = await storage.getPropertyById(event.entity.id);
      if (!opp) return { ok: false, kind: "stage", error: "Opportunity not found" };
      if (["dead", "voided"].includes(String(opp.stage || "").toLowerCase())) {
        return { ok: false, kind: "stage", error: `Cannot move out of terminal stage '${opp.stage}'` };
      }
      await storage.updateProperty(event.entity.id, { stage, stageChangedAt: new Date(), lastActivityAt: new Date() } as any);
      return { ok: true, kind: "stage", targetStage: stage, entityType: "opportunity", entityId: event.entity.id };
    } catch (e: any) {
      return { ok: false, kind: "stage", error: String(e?.message || e) };
    }
  }

  if (actionType === "message.internal") {
    const toUserId = await resolveTargetUserId(event, cfg);
    if (!toUserId) return { ok: false, kind: "message", error: "Missing target user" };
    const msgTitle = String(cfg.title || "Internal message").trim();
    const msgBody = typeof cfg.description === "string" ? cfg.description : "";
    try {
      const msg = await storage.createInternalMessage({
        senderUserId: typeof event.actorUserId === "number" ? event.actorUserId : 0,
        recipientUserId: toUserId,
        body: msgBody || msgTitle,
        relatedType: event.entity?.type || null,
        relatedId: typeof event.entity?.id === "number" ? event.entity.id : null,
      } as any);
      return { ok: true, kind: "message", messageId: (msg as any).id };
    } catch (e: any) {
      return { ok: false, kind: "message", error: String(e?.message || e) };
    }
  }

  return { ok: false, kind: "unknown", error: `Unknown actionType: ${actionType}` };
}

export async function dispatchAutomationEvent(input: Omit<AutomationEvent, "occurredAt"> & { occurredAt?: string; _automationDepth?: number; _sourceAutomationId?: number }) {
  const event: AutomationEvent = {
    ...input,
    occurredAt: input.occurredAt || new Date().toISOString(),
  };

  const depth = typeof (input as any)._automationDepth === "number" ? (input as any)._automationDepth : 0;
  if (depth >= MAX_AUTOMATION_DEPTH) return;

  const bundles = await storage.getEnabledAutomationsForEvent(event.teamId, event.eventType);

  for (const b of bundles) {
    const automation = b.automation;
    const autoId = (automation as any).id as number;

    // Loop protection: skip if this automation was the source of the current event
    if (typeof (input as any)._sourceAutomationId === "number" && (input as any)._sourceAutomationId === autoId) {
      continue;
    }

    const conditionJson = b.condition ? String((b.condition as any).configJson || "") : "";
    const run = await storage.createAutomationRun({
      teamId: event.teamId,
      automationId: (automation as any).id,
      eventType: event.eventType,
      eventJson: JSON.stringify(minimizeEventForStorage(event)),
      status: "running",
      error: null,
      deliveryId: null,
      finishedAt: null,
    } as any);

    try {
      const ok = evalCondition(event, conditionJson);
      if (!ok) {
        await storage.updateAutomationRun(run.id, { status: "skipped", finishedAt: new Date() } as any);
        continue;
      }

      const results: any[] = [];
      let deliveryId: string | null = null;
      for (const a of b.actions || []) {
        const r = await executeAction(event, String((automation as any).name || "Automation"), a);
        results.push(r);
        if (r?.kind === "webhook" && r?.deliveryId && !deliveryId) deliveryId = String(r.deliveryId);
        if (!r?.ok) throw new Error(String(r?.error || "Automation action failed"));
      }

      await storage.updateAutomationRun(run.id, {
        status: "success",
        error: null,
        deliveryId,
        finishedAt: new Date(),
      } as any);
    } catch (e: any) {
      await storage.updateAutomationRun(run.id, { status: "error", error: String(e?.message || e), finishedAt: new Date() } as any);
    }
  }
}

export async function dryRunAutomation(
  automationId: number,
  teamId: number,
  testEvent: Omit<AutomationEvent, "occurredAt"> & { occurredAt?: string }
): Promise<DryRunResult> {
  const bundles = await storage.getEnabledAutomationsForEvent(teamId, testEvent.eventType);
  const bundle = bundles.find((b: any) => (b.automation as any).id === automationId);
  if (!bundle) {
    return { matched: false, actions: [], conditions: [] };
  }

  const event: AutomationEvent = {
    ...testEvent,
    occurredAt: testEvent.occurredAt || new Date().toISOString(),
  };

  const conditionJson = bundle.condition ? String((bundle.condition as any).configJson || "") : "";
  const conditionResults: DryRunResult["conditions"] = [];
  let matched = true;
  if (conditionJson && conditionJson !== "{}") {
    try {
      const cfg = JSON.parse(conditionJson);
      if (Array.isArray(cfg?.rules)) {
        for (const rule of cfg.rules) {
          const field = String(rule?.path || rule?.field || "").trim();
          const op = String(rule?.operator || rule?.op || "eq").trim();
          const value = rule?.value;
          const met = evalRule(event, rule);
          conditionResults.push({ field, op, value: String(value ?? ""), met });
          if (!met) matched = false;
        }
      }
    } catch {
      matched = false;
    }
  }

  const actionResults: DryRunResult["actions"] = [];
  for (const a of bundle.actions || []) {
    const actionType = String(a?.actionType || "").trim();
    const rawCfg = String((a as any).configJson || "{}");
    let cfg: Record<string, unknown> = {};
    try { cfg = JSON.parse(rawCfg); } catch { cfg = {}; }
    let wouldRun = matched;
    let reason: string | undefined;
    if (!matched) reason = "Conditions not met";
    if (actionType === "webhook.post" && !cfg.url) { wouldRun = false; reason = "Missing webhook URL"; }
    if ((actionType === "tag.add" || actionType === "tag.remove") && !cfg.tag) { wouldRun = false; reason = "Missing tag name"; }
    if (actionType === "stage.change" && !cfg.stage) { wouldRun = false; reason = "Missing target stage"; }
    actionResults.push({ actionType, wouldRun, reason, config: redactSecretsDeep(cfg) });
  }
  return { matched, actions: actionResults, conditions: conditionResults };
}

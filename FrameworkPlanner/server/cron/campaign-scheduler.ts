import { pool } from "../db.js";
import { telnyx } from "../services/telecom/telnyx-client.js";
import { sendEmail as sendEmailViaRouter } from "../services/messaging/email-router.js";
import { storage } from "../storage.js";
import { onCampaignCompleted } from "../services/tasks/task-service.js";
import { evaluateCampaignRecipient } from "../services/campaigns/consent.js";
import {
  campaignCanSend,
  checkEmailContactable,
  checkPhoneContactable,
  isWithinSendHours,
  nextSendHoursTime,
  outreachNow,
  withUnsubscribeFooter,
  type QueryFn,
} from "../outreach-safety.js";

// Campaign scheduler (P0 slice 5): before EVERY send it re-checks
//   1. campaign status — paused/archived/draft/completed sends nothing
//      (audit R2-01: pause was not an emergency stop);
//   2. destination suppression — registry + legacy flags, by phone/email,
//      fail closed on lookup error (C-P0-1/C-P0-2);
//   3. quiet hours for SMS — 8am–9pm recipient local (lead state timezone;
//      unknown = conservative all-US intersection), rescheduling instead
//      of sending at 2am (C-P0-3).
// Campaign email always carries a signed unsubscribe footer and fails
// closed if one cannot be built (C-P0-4); List-Unsubscribe headers are
// built but not yet forwarded by the email router (see sendEmail below).
// Mail steps stay manual-only: queued for a human, never sent.

function parseHHMM(v: any): { h: number; m: number } | null {
  const s = String(v || "").trim();
  if (!/^\d{2}:\d{2}$/.test(s)) return null;
  const [hh, mm] = s.split(":").map((x) => parseInt(x, 10));
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return { h: hh, m: mm };
}

function atLocalTime(base: Date, hhmm: { h: number; m: number }) {
  const d = new Date(base);
  d.setHours(hhmm.h, hhmm.m, 0, 0);
  return d;
}

function nextSendTime(now: Date, start?: string | null, end?: string | null): Date {
  const s = parseHHMM(start);
  const e = parseHHMM(end);
  if (!s || !e) return now;
  const startToday = atLocalTime(now, s);
  const endToday = atLocalTime(now, e);
  if (now < startToday) return startToday;
  if (now > endToday) {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    return atLocalTime(tomorrow, s);
  }
  return now;
}

function addDays(d: Date, days: number) {
  const out = new Date(d);
  out.setDate(out.getDate() + days);
  return out;
}

export type CampaignSchedulerDeps = {
  query?: QueryFn;
  sendSms?: (input: { to: string; body: string }) => Promise<{ messageId: string }>;
  sendEmail?: (input: { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }) => Promise<{ id: string }>;
  now?: () => Date;
  getLeadById?: (id: number) => Promise<any>;
  createGlobalActivity?: (input: any) => Promise<any>;
  onCompleted?: typeof onCampaignCompleted;
};

export async function runCampaignSchedulerTick(deps: CampaignSchedulerDeps = {}): Promise<void> {
  const query: QueryFn = deps.query || ((text, params) => pool.query(text, params as any) as any);
  const sendSms = deps.sendSms || ((input) => telnyx.sendSms(input));
  const sendEmail = deps.sendEmail || ((input) =>
    // Email router (Telnyx/Resend selection) has no custom-header support
    // yet: List-Unsubscribe headers are dropped here, the signed
    // unsubscribe link in the footer body still ships. Follow-up: add
    // headers to email-router SendEmailInput and forward input.headers.
    sendEmailViaRouter({ to: input.to, subject: input.subject, text: input.text, html: input.html }));
  const nowFn = deps.now || outreachNow;

  const due = await query(
    `SELECT
       ce.id AS enrollment_id, ce.campaign_id, ce.lead_id,
       ce.status AS enrollment_status, ce.started_at,
       ce.next_step_order, ce.next_run_at,
       c.user_id AS campaign_user_id, c.name AS campaign_name, c.status AS campaign_status,
       l.owner_phone, l.owner_email, l.assigned_to, l.do_not_call, l.do_not_text, l.do_not_email,
       l.sms_consent, l.email_consent, l.state
     FROM campaign_enrollments ce
     JOIN campaigns c ON c.id = ce.campaign_id
     JOIN leads l ON l.id = ce.lead_id
     WHERE ce.status = 'active'
       AND ce.next_run_at IS NOT NULL
       AND ce.next_run_at <= NOW()
     ORDER BY ce.next_run_at ASC
     LIMIT 50`,
  );
  const rows = due.rows || [];
  const stepsByCampaign = new Map<number, any[]>();

  const reschedule = async (enrollmentId: number, leadId: number, at: Date) => {
    await query(
      `UPDATE campaign_enrollments SET next_run_at = $2, updated_at = NOW() WHERE id = $1`,
      [enrollmentId, at],
    );
    await query(
      `UPDATE leads SET next_touch_at = $2, updated_at = NOW() WHERE id = $1`,
      [leadId, at],
    );
  };

  for (const r of rows) {
    const enrollmentId = Number(r.enrollment_id);
    const campaignId = Number(r.campaign_id);
    const leadId = Number(r.lead_id);
    const startedAt = new Date(r.started_at);
    const nextStepOrder = Number(r.next_step_order || 0);
    const now = nowFn();

    // Fresh campaign-status check before each send: a pause/archive that
    // landed after the due-list was read still stops this send. Fail
    // closed — if status cannot be read, hold the enrollment.
    let campaignStatus: unknown = r.campaign_status;
    try {
      const statusRes = await query(`SELECT status FROM campaigns WHERE id = $1`, [campaignId]);
      campaignStatus = statusRes.rows?.[0]?.status;
    } catch {
      campaignStatus = null;
    }
    if (!campaignCanSend(campaignStatus)) {
      // Hold (do not advance, do not fail the step). Retry in 5 minutes so
      // paused rows neither send nor starve the due list.
      await reschedule(enrollmentId, leadId, new Date(now.getTime() + 5 * 60_000));
      continue;
    }

    if (!stepsByCampaign.has(campaignId)) {
      const stepsRes = await query(
        `SELECT id, step_order, channel, offset_days, send_window_start, send_window_end, template_text
         FROM campaign_steps WHERE campaign_id = $1 ORDER BY step_order ASC`,
        [campaignId],
      );
      stepsByCampaign.set(campaignId, stepsRes.rows || []);
    }
    const steps = stepsByCampaign.get(campaignId) || [];
    const step = steps.find((s) => Number(s.step_order) === nextStepOrder);
    if (!step) {
      await query(
        `UPDATE campaign_enrollments SET status = 'completed', next_run_at = NULL, updated_at = NOW() WHERE id = $1`,
        [enrollmentId],
      );
      await query(`UPDATE leads SET next_touch_at = NULL, updated_at = NOW() WHERE id = $1`, [leadId]);
      continue;
    }

    const dueAt = addDays(startedAt, Number(step.offset_days || 0));
    if (now < dueAt) {
      await reschedule(enrollmentId, leadId, dueAt);
      continue;
    }

    const gatedNow = nextSendTime(now, step.send_window_start, step.send_window_end);
    if (gatedNow.getTime() > now.getTime()) {
      await reschedule(enrollmentId, leadId, gatedNow);
      continue;
    }

    const channel = String(step.channel || "sms");
    const templateText = String(step.template_text || "");

    // Quiet-hours gate for automated SMS: hold until the recipient-local
    // window opens instead of sending or burning the step.
    if (channel === "sms" && !isWithinSendHours(now, { state: r.state })) {
      await reschedule(enrollmentId, leadId, nextSendHoursTime(now, { state: r.state }));
      continue;
    }

    let deliveryStatus = "failed";
    let providerId: string | null = null;
    let error: string | null = null;
    let suppressed = false;
    let holdForRetry = false;

    // Consent gate (campaigns/consent.ts): positive opt-in required,
    // do_not_call hard-suppresses every channel. Runs in addition to the
    // suppression-registry + quiet-hours checks below, never instead of.
    const consentGate = channel === "sms" || channel === "email"
      ? evaluateCampaignRecipient(channel, {
          ownerPhone: r.owner_phone,
          ownerEmail: r.owner_email,
          smsConsent: r.sms_consent,
          emailConsent: r.email_consent,
          doNotCall: r.do_not_call,
          doNotText: r.do_not_text,
          doNotEmail: r.do_not_email,
        })
      : null;

    if (consentGate && !consentGate.allowed) {
      deliveryStatus = "failed";
      error = `${consentGate.code}: ${consentGate.reason}`;
      // DNC opt-outs stop the enrollment; missing consent just fails the step.
      suppressed = consentGate.code.startsWith("DNC_");
    } else if (channel === "sms") {
      const to = String(r.owner_phone || "").trim();
      if (!to) {
        error = "Missing lead phone";
      } else {
        const decision = r.do_not_text
          ? { allowed: false as const, code: "DNC_BLOCKED", message: "DNC: do_not_text", status: 403 }
          : await checkPhoneContactable(to, "sms", query);
        if (!decision.allowed) {
          suppressed = decision.code === "DNC_BLOCKED";
          holdForRetry = decision.code !== "DNC_BLOCKED";
          error = decision.code === "DNC_BLOCKED" ? "DNC: suppressed" : `Suppression check failed (fail closed)`;
        } else {
          try {
            const out = await sendSms({ to, body: templateText });
            deliveryStatus = "sent";
            providerId = out.messageId || null;
          } catch (e: any) {
            error = String(e?.message || e);
          }
        }
      }
    } else if (channel === "email") {
      const to = String(r.owner_email || "").trim();
      if (!to) {
        error = "Missing lead email";
      } else {
        const decision = r.do_not_email
          ? { allowed: false as const, code: "DNC_BLOCKED", message: "DNC: do_not_email", status: 403 }
          : await checkEmailContactable(to, query);
        if (!decision.allowed) {
          suppressed = decision.code === "DNC_BLOCKED";
          holdForRetry = decision.code !== "DNC_BLOCKED";
          error = decision.code === "DNC_BLOCKED" ? "DNC: suppressed" : `Suppression check failed (fail closed)`;
        } else {
          try {
            const campaignName = String(r.campaign_name || "").trim();
            const subject = campaignName ? `Campaign: ${campaignName}` : "Campaign email";
            const footered = withUnsubscribeFooter({ to, text: templateText });
            const out = await sendEmail({
              to, subject, text: footered.text, html: footered.html, headers: footered.headers,
            });
            deliveryStatus = "sent";
            providerId = out.id || null;
          } catch (e: any) {
            error = String(e?.message || e);
          }
        }
      }
    } else if (channel === "mail") {
      // Mailer: manual send only. Queue for a human; never sends.
      deliveryStatus = "queued";
      error = "Manual send only — awaiting human mailing";
    } else {
      error = `Unknown channel: ${channel}`;
    }

    if (holdForRetry) {
      // Suppression lookup unavailable: fail closed and retry later —
      // never send, never burn the step.
      await reschedule(enrollmentId, leadId, new Date(now.getTime() + 5 * 60_000));
      continue;
    }

    const sentAt = deliveryStatus === "sent" ? nowFn() : null;
    await query(
      `INSERT INTO campaign_deliveries (enrollment_id, campaign_id, lead_id, step_id, channel, status, provider_id, error, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [enrollmentId, campaignId, leadId, Number(step.id), channel, deliveryStatus, providerId, error, sentAt],
    );

    if (suppressed) {
      // Opted-out destination: stop the enrollment, do not advance steps.
      await query(
        `UPDATE campaign_enrollments SET status = 'opted_out', next_run_at = NULL, updated_at = NOW() WHERE id = $1`,
        [enrollmentId],
      );
      await query(`UPDATE leads SET next_touch_at = NULL, updated_at = NOW() WHERE id = $1`, [leadId]);
    } else {
      const nextOrder = nextStepOrder + 1;
      const nextStep = steps.find((s) => Number(s.step_order) === nextOrder);
      const nextRun = nextStep
        ? nextSendTime(addDays(startedAt, Number(nextStep.offset_days || 0)), nextStep.send_window_start, nextStep.send_window_end)
        : null;
      await query(
        `UPDATE campaign_enrollments SET next_step_order = $2, next_run_at = $3, updated_at = NOW() WHERE id = $1`,
        [enrollmentId, nextOrder, nextRun],
      );
      await query(
        `UPDATE leads SET last_touch_at = NOW(), next_touch_at = $2, updated_at = NOW() WHERE id = $1`,
        [leadId, nextRun],
      );
      if (deliveryStatus === "sent" && !nextStep) {
        try {
          const lead = await (deps.getLeadById || ((id: number) => storage.getLeadById(id)))(leadId);
          const createdBy = Number.isFinite(Number(r.campaign_user_id))
            ? Number(r.campaign_user_id)
            : Number.isFinite(Number(r.assigned_to)) ? Number(r.assigned_to) : 0;
          await (deps.onCompleted || onCampaignCompleted)({
            campaignId, leadId,
            leadAddress: String((lead as any)?.address || "").trim(),
            assignedTo: (lead as any)?.assignedTo ?? null,
            createdBy,
          });
        } catch (e: any) {
          console.error(JSON.stringify({ ts: new Date().toISOString(), event: "campaign_scheduler", kind: "on_completed_failed", campaignId, leadId, message: String(e?.message || e), code: e?.code ? String(e.code) : null }));
        }
      }
    }

    try {
      const activityUserId = Number.isFinite(Number(r.campaign_user_id)) ? Number(r.campaign_user_id) : Number.isFinite(Number(r.assigned_to)) ? Number(r.assigned_to) : 0;
      await (deps.createGlobalActivity || ((input: any) => storage.createGlobalActivity(input)))({
        userId: activityUserId,
        action: deliveryStatus === "sent" ? "campaign_step_sent" : "campaign_step_failed",
        description: deliveryStatus === "sent" ? `Campaign step sent (${channel})` : `Campaign step failed (${channel})`,
        metadata: JSON.stringify({ leadId, campaignId, enrollmentId, stepId: Number(step.id), channel, status: deliveryStatus, providerId, error }),
      });
    } catch (e: any) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), event: "campaign_scheduler", kind: "activity_log_failed", campaignId, leadId, message: String(e?.message || e), code: e?.code ? String(e.code) : null }));
    }
  }
}

export function startCampaignScheduler(intervalMs = 60_000) {
  let running = false;
  let lastErrorAt = 0;
  const runTick = async () => {
    if (running) return;
    running = true;
    try {
      await runCampaignSchedulerTick();
    } catch (e: any) {
      const now = Date.now();
      if (now - lastErrorAt >= 60_000) {
        lastErrorAt = now;
        console.error(JSON.stringify({ ts: new Date().toISOString(), event: "campaign_scheduler", kind: "tick_failed", message: String(e?.message || e), code: e?.code ? String(e.code) : null }));
      }
    } finally {
      running = false;
    }
  };
  void runTick();
  return setInterval(() => void runTick(), intervalMs);
}

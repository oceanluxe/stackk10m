// Outreach safety core (P0 slice 5, Dec 27 2026).
//
// One gate every outbound path must pass, keyed by DESTINATION — never by a
// client-supplied lead/buyer ID (audit R1-06: a mismatched ID bypassed DNC;
// C-P0-1/C-P0-2: STOP only flipped one buyer row, duplicates/re-imports
// resurrected contactability).
//
// - Suppression registry: contact_suppressions (migration 0083), phone key =
//   last 10 digits for US numbers, email key = lowercased address. A registry
//   row suppresses that destination across ALL programs/leads/contacts/buyers.
// - Legacy per-row flags (leads/contacts do_not_call/do_not_text/do_not_email,
//   buyers do_not_call) are checked too: ANY matching row flagged blocks.
// - Fail closed: a lookup error blocks the send. "DB down, send anyway" is
//   how opted-out sellers kept getting texts.
// - Quiet hours (automated SMS/call only): 8am–9pm recipient local.
//   Recipient timezone resolution, in order: explicit IANA timezone, then
//   property/lead state (split states must be inside the window in EVERY
//   zone the state spans), then — unknown timezone — inside the window in
//   every US timezone (conservative intersection, roughly 2pm–9pm ET).
//   Manual employee-initiated SMS/dispatch is suppression-gated but not
//   quiet-hours-gated (human judgment); automated paths (campaign
//   scheduler, RVM, AI screening, automation notifications) are both.
import crypto from "node:crypto";
import { pool } from "./db.js";

export type QueryFn = (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;

let queryOverride: QueryFn | null = null;
let clockOverride: (() => Date) | null = null;
/** Test seam: mocked-style suites inject a fake suppression store. */
export function __setSuppressionQueryForTests(fn: QueryFn | null) { queryOverride = fn; }
export function __setOutreachClockForTests(fn: (() => Date) | null) { clockOverride = fn; }
export function outreachNow(): Date { return clockOverride ? clockOverride() : new Date(); }

function defaultQuery(text: string, params?: unknown[]) {
  return pool.query(text, params as any) as Promise<{ rows: any[]; rowCount?: number | null }>;
}
function q(queryFn?: QueryFn): QueryFn { return queryFn || queryOverride || defaultQuery; }

// ── Destination normalization ───────────────────────────────────────────────
export function normalizePhoneKey(phone: unknown): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length < 7) return null;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  if (digits.length === 10) return digits;
  if (digits.length > 10) return digits; // international: full digit string
  return digits;
}
export function normalizeEmailKey(email: unknown): string | null {
  const e = String(email ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** SQL predicate matching a stored phone column against a normalized key. */
function phoneMatchSql(column: string, key: string, paramIdx: number): string {
  const digits = `regexp_replace(COALESCE(${column}, ''), '\\D', '', 'g')`;
  // US 10-digit key: match on last 10 so +1 / formatted variants all hit.
  // Longer (international) key: exact digit match only, no suffix collisions.
  return key.length === 10 ? `right(${digits}, 10) = $${paramIdx}` : `${digits} = $${paramIdx}`;
}

// ── Suppression checks (fail closed) ────────────────────────────────────────
export type ContactDecision =
  | { allowed: true }
  | { allowed: false; code: string; message: string; status: number };

const BLOCKED = (message: string): ContactDecision =>
  ({ allowed: false, code: "DNC_BLOCKED", message, status: 403 });
const CHECK_FAILED: ContactDecision = {
  allowed: false, code: "SUPPRESSION_CHECK_FAILED", status: 503,
  message: "Suppression check unavailable — send blocked (fail closed). Try again shortly.",
};

export async function checkPhoneContactable(
  phone: unknown,
  channel: "sms" | "call" = "sms",
  queryFn?: QueryFn,
): Promise<ContactDecision> {
  const key = normalizePhoneKey(phone);
  if (!key) return { allowed: false, code: "INVALID_DESTINATION", status: 400, message: "Invalid destination number" };
  const leadFlags = channel === "sms" ? "(do_not_call OR do_not_text)" : "do_not_call";
  try {
    const res = await q(queryFn)(
      `SELECT 'registry' AS src FROM contact_suppressions
         WHERE channel = 'phone' AND destination_key = $1
       UNION ALL
       SELECT 'lead' FROM leads WHERE ${leadFlags} AND ${phoneMatchSql("owner_phone", key, 1)}
       UNION ALL
       SELECT 'contact' FROM contacts WHERE ${leadFlags} AND ${phoneMatchSql("phone", key, 1)}
       UNION ALL
       SELECT 'buyer' FROM buyers WHERE do_not_call AND ${phoneMatchSql("phone", key, 1)}
       LIMIT 1`,
      [key],
    );
    if (res.rows?.length) {
      return BLOCKED(channel === "sms"
        ? "This number has opted out / is marked Do Not Contact and cannot be texted."
        : "This number has opted out / is marked Do Not Call and cannot be dialed.");
    }
    return { allowed: true };
  } catch (e) {
    console.error("Suppression check failed (fail closed):", e);
    return CHECK_FAILED;
  }
}

export async function checkEmailContactable(email: unknown, queryFn?: QueryFn): Promise<ContactDecision> {
  const key = normalizeEmailKey(email);
  if (!key) return { allowed: false, code: "INVALID_DESTINATION", status: 400, message: "Invalid destination email" };
  try {
    const res = await q(queryFn)(
      `SELECT 'registry' AS src FROM contact_suppressions
         WHERE channel = 'email' AND destination_key = $1
       UNION ALL
       SELECT 'lead' FROM leads WHERE do_not_email AND lower(trim(COALESCE(owner_email, ''))) = $1
       UNION ALL
       SELECT 'contact' FROM contacts WHERE do_not_email AND lower(trim(COALESCE(email, ''))) = $1
       LIMIT 1`,
      [key],
    );
    if (res.rows?.length) return BLOCKED("This email address has unsubscribed / is marked do-not-email.");
    return { allowed: true };
  } catch (e) {
    console.error("Email suppression check failed (fail closed):", e);
    return CHECK_FAILED;
  }
}

// ── Recording suppressions ──────────────────────────────────────────────────
export async function recordSuppression(
  input: { channel: "phone" | "email"; destination: string; reason?: string; source: string; keyword?: string | null },
  queryFn?: QueryFn,
): Promise<boolean> {
  const key = input.channel === "phone" ? normalizePhoneKey(input.destination) : normalizeEmailKey(input.destination);
  if (!key) return false;
  await q(queryFn)(
    `INSERT INTO contact_suppressions (channel, destination_key, destination_raw, reason, source, keyword)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (channel, destination_key)
     DO UPDATE SET reason = EXCLUDED.reason, source = EXCLUDED.source,
                   keyword = EXCLUDED.keyword, updated_at = NOW()`,
    [input.channel, key, String(input.destination), input.reason || "opt_out", input.source, input.keyword || null],
  );
  return true;
}

/** Inbound STOP/opt-out: suppress the PHONE everywhere — registry row, every
 *  matching lead/contact/buyer flag, and active campaign enrollments for
 *  matching leads are stopped. Works whether or not the sender matches any
 *  existing record (unknown numbers are suppressed too). */
export async function applyPhoneOptOut(
  phone: string, keyword: string, queryFn?: QueryFn,
): Promise<{ suppressed: boolean; leads: number; contacts: number; buyers: number; enrollmentsStopped: number }> {
  const key = normalizePhoneKey(phone);
  const empty = { suppressed: false, leads: 0, contacts: 0, buyers: 0, enrollmentsStopped: 0 };
  if (!key) return empty;
  const run = q(queryFn);
  await recordSuppression({ channel: "phone", destination: phone, reason: "sms_opt_out", source: "sms_keyword", keyword }, run);
  const leads = await run(
    `UPDATE leads SET do_not_call = true, do_not_text = true, updated_at = NOW()
     WHERE ${phoneMatchSql("owner_phone", key, 1)}`, [key]);
  const contacts = await run(
    `UPDATE contacts SET do_not_call = true, do_not_text = true, updated_at = NOW()
     WHERE ${phoneMatchSql("phone", key, 1)}`, [key]);
  const buyers = await run(
    `UPDATE buyers SET do_not_call = true, dnc_updated_at = NOW(), updated_at = NOW()
     WHERE ${phoneMatchSql("phone", key, 1)}`, [key]);
  const enrollments = await run(
    `UPDATE campaign_enrollments SET status = 'opted_out', next_run_at = NULL, updated_at = NOW()
     WHERE status = 'active' AND lead_id IN (
       SELECT id FROM leads WHERE ${phoneMatchSql("owner_phone", key, 1)})`, [key]);
  return {
    suppressed: true,
    leads: leads.rowCount ?? 0, contacts: contacts.rowCount ?? 0,
    buyers: buyers.rowCount ?? 0, enrollmentsStopped: enrollments.rowCount ?? 0,
  };
}

/** Inbound START/UNSTOP: clears ONLY an SMS-keyword suppression (and the
 *  flags that opt-out set). A manual DNC with no SMS suppression behind it
 *  is never silently cleared by a text (audit R1-01). */
export async function applyPhoneOptIn(phone: string, queryFn?: QueryFn): Promise<{ cleared: boolean }> {
  const key = normalizePhoneKey(phone);
  if (!key) return { cleared: false };
  const run = q(queryFn);
  const deleted = await run(
    `DELETE FROM contact_suppressions
     WHERE channel = 'phone' AND destination_key = $1 AND source = 'sms_keyword'`, [key]);
  if (!deleted.rowCount) return { cleared: false };
  await run(`UPDATE leads SET do_not_call = false, do_not_text = false, updated_at = NOW()
             WHERE ${phoneMatchSql("owner_phone", key, 1)}`, [key]);
  await run(`UPDATE contacts SET do_not_call = false, do_not_text = false, updated_at = NOW()
             WHERE ${phoneMatchSql("phone", key, 1)}`, [key]);
  await run(`UPDATE buyers SET do_not_call = false, dnc_updated_at = NOW(), updated_at = NOW()
             WHERE ${phoneMatchSql("phone", key, 1)}`, [key]);
  return { cleared: true };
}

export async function applyEmailUnsubscribe(email: string, source = "unsubscribe_link", queryFn?: QueryFn): Promise<boolean> {
  const key = normalizeEmailKey(email);
  if (!key) return false;
  const run = q(queryFn);
  await recordSuppression({ channel: "email", destination: email, reason: "email_unsubscribe", source }, run);
  await run(`UPDATE leads SET do_not_email = true, updated_at = NOW()
             WHERE lower(trim(COALESCE(owner_email, ''))) = $1`, [key]);
  await run(`UPDATE contacts SET do_not_email = true, updated_at = NOW()
             WHERE lower(trim(COALESCE(email, ''))) = $1`, [key]);
  return true;
}

// ── Inbound keyword detection (robust, not exact whole-message only) ───────
const OPT_OUT_PHRASES = [
  /\bopt[\s-]?out\b/, /\bunsubscribe\b/, /\bdo not (text|call|contact|message)\b/,
  /\bdon'?t (text|call|contact|message)( me)?\b/, /\bstop (texting|calling|contacting|messaging)\b/,
  /\bremove me\b/, /\bleave me alone\b/, /\bno more (texts|messages|calls)\b/,
];
const OPT_OUT_WORDS = new Set(["STOP", "STOPALL", "END", "CANCEL", "QUIT", "UNSUBSCRIBE"]);

export function detectOptOutKeyword(body: unknown): string | null {
  const raw = String(body ?? "").trim();
  if (!raw) return null;
  const lower = raw.toLowerCase().replace(/[.!?,;:]+$/g, "").trim();
  const words = lower.split(/\s+/).filter(Boolean);
  const upperWords = words.map((w) => w.toUpperCase().replace(/[^A-Z]/g, ""));
  // Negated stop ("don't stop", "never stop") is not an opt-out unless an
  // explicit opt-out phrase is also present.
  const negatedStop = /\b(don'?t|do not|never|can'?t|cannot|won'?t|please don'?t)\s+stop\b/.test(lower);
  for (const phrase of OPT_OUT_PHRASES) {
    if (phrase.test(lower)) return "OPT_OUT";
  }
  if (negatedStop) return null;
  // Whole message is a keyword: "STOP", "stop.", "End"
  if (words.length === 1 && OPT_OUT_WORDS.has(upperWords[0])) return upperWords[0];
  // Keyword at start or end: "STOP please", "please stop", "stop texting me"
  // (phrase above), "STOP!!" — but not "stop by tomorrow" / "stop in".
  const first = upperWords[0];
  const last = upperWords[upperWords.length - 1];
  if (OPT_OUT_WORDS.has(first) && !["by", "in", "at", "over"].includes(words[1] || "")) return first;
  if (OPT_OUT_WORDS.has(last) && words.length <= 4) return last;
  return null;
}

export function detectOptInKeyword(body: unknown): string | null {
  const lower = String(body ?? "").trim().toLowerCase().replace(/[.!?,;:]+$/g, "").trim();
  if (["start", "unstop", "opt in", "opt-in", "optin"].includes(lower)) return lower.toUpperCase().replace(/[\s-]/g, "");
  return null;
}

// ── Quiet hours (automated SMS/call: 8am–9pm recipient local) ──────────────
export const QUIET_START_HOUR = 8;
export const QUIET_END_HOUR = 21; // exclusive: 9:00pm is already quiet

const ET = "America/New_York", CT = "America/Chicago", MT = "America/Denver",
  PT = "America/Los_Angeles", AKT = "America/Anchorage", HT = "Pacific/Honolulu";
// Split states list every zone they span; the send must be inside the
// window in all of them (conservative).
export const STATE_TIMEZONES: Record<string, string[]> = {
  AL: [CT, ET], AK: [AKT, "America/Adak"], AZ: ["America/Phoenix", MT], AR: [CT],
  CA: [PT], CO: [MT], CT: [ET], DE: [ET], DC: [ET], FL: [ET, CT], GA: [ET],
  HI: [HT], ID: [MT, PT], IL: [CT], IN: [ET, CT], IA: [CT], KS: [CT, MT],
  KY: [ET, CT], LA: [CT], ME: [ET], MD: [ET], MA: [ET], MI: [ET, CT],
  MN: [CT], MS: [CT], MO: [CT], MT: [MT], NE: [CT, MT], NV: [PT, MT],
  NH: [ET], NJ: [ET], NM: [MT], NY: [ET], NC: [ET], ND: [CT, MT], OH: [ET],
  OK: [CT], OR: [PT, MT], PA: [ET], RI: [ET], SC: [ET], SD: [CT, MT],
  TN: [ET, CT], TX: [CT, MT], UT: [MT], VT: [ET], VA: [ET], WA: [PT],
  WV: [ET], WI: [CT], WY: [MT],
  PR: ["America/Puerto_Rico"], VI: ["America/St_Thomas"], GU: ["Pacific/Guam"],
};
const ALL_US_TIMEZONES = [ET, CT, MT, PT, AKT, HT];

const formatters = new Map<string, Intl.DateTimeFormat>();
function hourInTimezone(now: Date, timeZone: string): number {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" });
    formatters.set(timeZone, fmt);
  }
  return Number(fmt.format(now)) % 24;
}

export function recipientTimezones(input: { state?: string | null; timezone?: string | null }): string[] {
  const tz = String(input.timezone || "").trim();
  if (tz) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return [tz]; } catch { /* fall through */ }
  }
  const state = String(input.state || "").trim().toUpperCase();
  if (state && STATE_TIMEZONES[state]) return STATE_TIMEZONES[state];
  return ALL_US_TIMEZONES; // unknown: conservative intersection
}

export function isWithinSendHours(
  now: Date,
  input: { state?: string | null; timezone?: string | null } = {},
): boolean {
  return recipientTimezones(input).every((tz) => {
    const h = hourInTimezone(now, tz);
    return h >= QUIET_START_HOUR && h < QUIET_END_HOUR;
  });
}

export function quietHoursDecision(
  input: { state?: string | null; timezone?: string | null } = {},
  now: Date = outreachNow(),
): ContactDecision {
  if (isWithinSendHours(now, input)) return { allowed: true };
  return {
    allowed: false, code: "QUIET_HOURS", status: 403,
    message: "Outside allowed send hours (8am–9pm recipient local time). Automated send held.",
  };
}

/** Next instant the quiet-hours gate opens (for scheduler rescheduling). */
export function nextSendHoursTime(
  from: Date,
  input: { state?: string | null; timezone?: string | null } = {},
): Date {
  const d = new Date(from);
  d.setSeconds(0, 0);
  for (let i = 0; i < 60 * 48; i++) {
    if (isWithinSendHours(d, input)) return d;
    d.setMinutes(d.getMinutes() + 1);
  }
  return d;
}

// ── Campaign status gate ────────────────────────────────────────────────────
/** Only an active campaign may send. Paused/archived/draft/completed = no
 *  sends, checked by the scheduler before every individual send (R2-01). */
export function campaignCanSend(status: unknown): boolean {
  return String(status || "").trim().toLowerCase() === "active";
}

// ── Email unsubscribe (signed link + footer) ────────────────────────────────
function unsubscribeSecret(): string {
  const secret = String(process.env.UNSUBSCRIBE_SECRET || process.env.SESSION_SECRET || "").trim();
  if (!secret) throw new Error("UNSUBSCRIBE_SECRET (or SESSION_SECRET) is not configured — refusing to send campaign email without a working unsubscribe link");
  return secret;
}
export function makeUnsubscribeToken(email: string): string {
  const key = normalizeEmailKey(email);
  if (!key) throw new Error("Invalid email for unsubscribe token");
  const payload = Buffer.from(key, "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", unsubscribeSecret()).update(`unsubscribe:${key}`).digest("base64url");
  return `${payload}.${sig}`;
}
export function verifyUnsubscribeToken(token: unknown): string | null {
  const [payload, sig] = String(token || "").split(".");
  if (!payload || !sig) return null;
  let email: string;
  try { email = Buffer.from(payload, "base64url").toString("utf8"); } catch { return null; }
  const key = normalizeEmailKey(email);
  if (!key) return null;
  let expected: string;
  try {
    expected = crypto.createHmac("sha256", unsubscribeSecret()).update(`unsubscribe:${key}`).digest("base64url");
  } catch { return null; }
  const a = Buffer.from(sig), b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? key : null;
}
export function unsubscribeUrl(email: string): string {
  const base = String(process.env.APP_URL || process.env.APP_BASE_URL || process.env.PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("APP_URL is not configured — refusing to send campaign email without a working unsubscribe link");
  return `${base}/api/unsubscribe?token=${encodeURIComponent(makeUnsubscribeToken(email))}`;
}

/** Append the unsubscribe footer (text + html) and List-Unsubscribe headers
 *  to a campaign/automation email. Throws (fail closed) when no signed link
 *  can be built — marketing-shaped email never sends without an exit. */
export function withUnsubscribeFooter(input: {
  to: string; text?: string | null; html?: string | null; senderName?: string | null;
}): { text: string; html?: string; headers: Record<string, string> } {
  const url = unsubscribeUrl(input.to);
  const sender = String(input.senderName || process.env.EMAIL_SENDER_NAME || "Ocean Luxe").trim();
  const text = `${String(input.text || "").trimEnd()}\n\n—\nYou received this email from ${sender}. ` +
    `To stop receiving these emails, unsubscribe here: ${url}`;
  const html = input.html
    ? `${input.html}<hr><p style="font-size:12px;color:#666">You received this email from ${sender}. ` +
      `<a href="${url}">Unsubscribe</a> to stop receiving these emails.</p>`
    : undefined;
  return {
    text, html,
    headers: {
      "List-Unsubscribe": `<${url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

// ── Automation secret redaction (audit R2-03) ───────────────────────────────
const SECRET_KEY_RE = /(secret|password|passwd|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key)/i;
export const REDACTED_SECRET = "[redacted]";

/** Deep-redact secret-shaped values. configJson strings are parsed, redacted,
 *  and re-stringified so API responses / audit logs / dry-runs never ship the
 *  webhook HMAC secret in plaintext. */
export function redactSecretsDeep<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactSecretsDeep(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k) && typeof v === "string" && v) {
        out[k] = REDACTED_SECRET;
      } else if (k === "configJson" && typeof v === "string" && v.trim().startsWith("{")) {
        try { out[k] = JSON.stringify(redactSecretsDeep(JSON.parse(v))); }
        catch { out[k] = v; }
      } else {
        out[k] = redactSecretsDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

/** When an automation is edited from a redacted read, the client sends the
 *  secret back as "[redacted]" (or blank). Preserve the stored secret for the
 *  matching action instead of wiping it — redaction must not break webhooks. */
export function preserveRedactedSecrets<T extends { actionType: string; configJson: string; sortOrder?: number }>(
  incoming: T[],
  existing: Array<{ actionType: string; configJson: string; sortOrder?: number }>,
): T[] {
  return incoming.map((action, idx) => {
    let cfg: any;
    try { cfg = JSON.parse(action.configJson || "{}"); } catch { return action; }
    if (!cfg || typeof cfg !== "object") return action;
    const match = existing.find((e) => e.actionType === action.actionType && (e.sortOrder ?? -1) === (action.sortOrder ?? idx))
      || existing.filter((e) => e.actionType === action.actionType)[0];
    if (!match) return action;
    let existingCfg: any;
    try { existingCfg = JSON.parse(match.configJson || "{}"); } catch { return action; }
    let changed = false;
    for (const k of Object.keys(cfg)) {
      if (SECRET_KEY_RE.test(k) && (!cfg[k] || cfg[k] === REDACTED_SECRET) && existingCfg?.[k]) {
        cfg[k] = existingCfg[k];
        changed = true;
      }
    }
    return changed ? { ...action, configJson: JSON.stringify(cfg) } : action;
  });
}

const PII_KEY_RE = /(phone|email|address|notes?|owner_?name|first_?name|last_?name|mailing|ssn|dob)/i;
/** Minimize what automation_runs.eventJson retains indefinitely: keep the
 *  event shape (type/entity/ids) but strip contact PII values (R2-03). */
export function minimizeEventForStorage(event: unknown): unknown {
  if (Array.isArray(event)) return event.map(minimizeEventForStorage);
  if (event && typeof event === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(event as Record<string, unknown>)) {
      out[k] = PII_KEY_RE.test(k) && (typeof v === "string" || typeof v === "number")
        ? REDACTED_SECRET
        : minimizeEventForStorage(v);
    }
    return out;
  }
  return event;
}

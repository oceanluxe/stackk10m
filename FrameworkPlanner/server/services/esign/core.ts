import crypto from "node:crypto";

/**
 * E-sign slices 2-8 core (2026-12-27): pure, DB-free rules shared by the
 * Store A (contracts/signers) and Store B (documents/envelopes) flows.
 * Self-built only — Node crypto + pdf-lib, no third-party e-sign service.
 *
 * Covers: recipient roles + signing order, access-code auth, field
 * placement model, audit-trail hash chain, certificate of completion data,
 * lifecycle guards, bulk-send validation, webhook signing, API keys, and
 * authz scoping decisions. Route handlers wire these to storage/email.
 *
 * NOT legal advice. Consent/certificate wording and the Spanish consent
 * translation need Florida attorney review before any compliance claim
 * (esign-industry-standard-gap-2026-12-27.md §6). "Sealed" here means
 * tamper-evident (sha256 of the final PDF stored + audit hash chain +
 * optional detached Ed25519 signature when ESIGN_SEALING_PRIVATE_KEY is
 * configured) — it is NOT PAdES/QES and must not be marketed as such.
 */

// ---------------------------------------------------------------- roles
export type RecipientRole = "signer" | "approver" | "cc" | "viewer";
export const RECIPIENT_ROLES: RecipientRole[] = ["signer", "approver", "cc", "viewer"];

export function normalizeRole(role: unknown): RecipientRole {
  const r = String(role || "signer").trim().toLowerCase();
  if (r === "approver" || r === "approve") return "approver";
  if (r === "cc" || r === "copy" || r === "receives_copy") return "cc";
  if (r === "viewer" || r === "view" || r === "in_person") return "viewer";
  return "signer"; // seller/buyer/assignor/assignee/etc. all sign
}

/** CC/viewer recipients never sign and never block completion. */
export function roleMustAct(role: unknown): boolean {
  const r = normalizeRole(role);
  return r === "signer" || r === "approver";
}

export type SigningMode = "serial" | "parallel";
export function normalizeSigningMode(mode: unknown): SigningMode {
  return String(mode || "").trim().toLowerCase() === "serial" ? "serial" : "parallel";
}

type PartyLike = {
  id?: number | null;
  role?: string | null;
  status?: string | null;
  signingOrder?: number | null;
};

function partyDone(p: PartyLike): boolean {
  const s = String(p?.status || "").toLowerCase();
  return s === "signed" || s === "approved";
}

/**
 * Serial order: recipients act group-by-group in ascending signingOrder;
 * everyone sharing the lowest incomplete order may act together. Parallel:
 * everyone may act. Returns the ids allowed to act right now.
 */
export function actionablePartyIds(parties: PartyLike[], mode: SigningMode): Set<number> {
  const actors = (parties || []).filter((p) => roleMustAct(p.role) && !partyDone(p)
    && String(p.status || "").toLowerCase() !== "declined");
  if (mode !== "serial") return new Set(actors.map((p) => Number(p.id)));
  if (actors.length === 0) return new Set();
  const minOrder = Math.min(...actors.map((p) => Number(p.signingOrder) || 0));
  return new Set(
    actors.filter((p) => (Number(p.signingOrder) || 0) === minOrder).map((p) => Number(p.id)),
  );
}

export function canPartyActNow(
  party: PartyLike,
  parties: PartyLike[],
  mode: SigningMode,
): { ok: true } | { ok: false; status: number; message: string } {
  if (!roleMustAct(party.role)) {
    return { ok: false, status: 400, message: "This recipient receives a copy and does not sign" };
  }
  if (mode === "serial" && !actionablePartyIds(parties, mode).has(Number(party.id))) {
    return {
      ok: false, status: 409,
      message: "Waiting on an earlier signer in the signing order",
    };
  }
  return { ok: true };
}

/** Rollup honoring roles: cc/viewer ignored, approver "approved" = done. */
export function rollStatusWithRoles(
  parties: PartyLike[],
): "signed" | "partially_signed" | "declined" | null {
  const actors = (parties || []).filter((p) => roleMustAct(p.role));
  if (actors.length === 0) return null;
  const statuses = actors.map((p) => String(p.status || "").toLowerCase());
  if (statuses.some((s) => s === "declined")) return "declined";
  if (actors.every(partyDone)) return "signed";
  if (actors.some(partyDone)) return "partially_signed";
  return null;
}

// ------------------------------------------------------------ access code
// Access codes are low-entropy (shared out-of-band, e.g. last 4 of phone),
// so they are scrypt-hashed with a per-code salt and verified in constant
// time; the route layer additionally rate-limits attempts per link+IP.
const ACCESS_CODE_MIN = 4;
const ACCESS_CODE_MAX = 64;

export function validateAccessCode(code: unknown): string | null {
  const c = String(code ?? "").trim();
  if (c.length < ACCESS_CODE_MIN) return `Access code must be at least ${ACCESS_CODE_MIN} characters`;
  if (c.length > ACCESS_CODE_MAX) return `Access code must be at most ${ACCESS_CODE_MAX} characters`;
  return null;
}

export function hashAccessCode(code: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(code).trim(), salt, 32);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export function verifyAccessCode(code: unknown, stored: string | null | undefined): boolean {
  if (!stored) return true; // no code set on this recipient
  const parts = String(stored).split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  try {
    const salt = Buffer.from(parts[1], "hex");
    const expected = Buffer.from(parts[2], "hex");
    const derived = crypto.scryptSync(String(code ?? "").trim(), salt, expected.length);
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** In-memory attempt limiter for public signing links (per process; a
 *  multi-instance deploy gets per-instance limits — documented limit). */
export class AttemptLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private maxAttempts = 5,
    private windowMs = 15 * 60 * 1000,
  ) {}
  /** Returns true when the attempt may proceed (and records it). */
  check(key: string, now: number = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    const recent = (this.hits.get(key) || []).filter((t) => t > cutoff);
    if (recent.length >= this.maxAttempts) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
  reset(key: string): void {
    this.hits.delete(key);
  }
}

// ---------------------------------------------------------------- fields
export type FieldType = "signature" | "initials" | "date" | "text" | "checkbox";
export const FIELD_TYPES: FieldType[] = ["signature", "initials", "date", "text", "checkbox"];

export type PlacementField = {
  id?: number | null;
  signerId?: number | null;
  fieldType: FieldType;
  fieldKey: string;
  fieldLabel?: string | null;
  page: number; // 1-based
  x: number; // 0..1 fraction of page width, from left
  y: number; // 0..1 fraction of page height, from top
  width: number; // 0..1
  height: number; // 0..1
  required: boolean;
  fieldValue?: string | null;
};

function clamp01(n: unknown, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(1, Math.max(0, v));
}

export function validatePlacementField(input: any): { ok: true; field: PlacementField } | { ok: false; message: string } {
  const fieldType = String(input?.fieldType || "").trim().toLowerCase() as FieldType;
  if (!FIELD_TYPES.includes(fieldType)) {
    return { ok: false, message: `fieldType must be one of ${FIELD_TYPES.join(", ")}` };
  }
  const page = Math.floor(Number(input?.page) || 1);
  if (page < 1 || page > 500) return { ok: false, message: "page must be between 1 and 500" };
  const field: PlacementField = {
    signerId: input?.signerId != null ? Number(input.signerId) || null : null,
    fieldType,
    fieldKey: String(input?.fieldKey || `${fieldType}_${crypto.randomBytes(3).toString("hex")}`).slice(0, 120),
    fieldLabel: input?.fieldLabel ? String(input.fieldLabel).slice(0, 255) : null,
    page,
    x: clamp01(input?.x, 0.1),
    y: clamp01(input?.y, 0.85),
    width: Math.max(0.02, clamp01(input?.width, 0.3)),
    height: Math.max(0.01, clamp01(input?.height, 0.05)),
    required: input?.required !== false,
    fieldValue: input?.fieldValue != null ? String(input.fieldValue).slice(0, 2000) : null,
  };
  if (field.x + field.width > 1.001 || field.y + field.height > 1.001) {
    return { ok: false, message: "Field extends beyond the page edge" };
  }
  return { ok: true, field };
}

/** Required-field check at sign time. signature/initials/date are satisfied
 *  by the signing act itself; text needs a value, checkbox needs "true". */
export function missingRequiredFields(
  fields: PlacementField[],
  values: Record<string, unknown>,
): PlacementField[] {
  return (fields || []).filter((f) => {
    if (!f.required) return false;
    if (f.fieldType === "signature" || f.fieldType === "initials" || f.fieldType === "date") return false;
    const v = values?.[f.fieldKey] ?? values?.[String(f.id ?? "")] ?? f.fieldValue;
    if (f.fieldType === "checkbox") return !(v === true || String(v).toLowerCase() === "true");
    return !String(v ?? "").trim();
  });
}

/**
 * Anchor fields embedded in template text, e.g. {{SIG_seller}},
 * {{INIT_buyer}}, {{DATE_1}}, {{TEXT_notes}}, {{CHECK_agree}}. The suffix
 * matches a signer role, a slug of the signer name, or a 1-based index.
 * Anchors complement coordinate placement for text-rendered documents:
 * the value replaces the anchor token in the signed PDF.
 */
export type AnchorField = { token: string; fieldType: FieldType; suffix: string };
const ANCHOR_RE = /\{\{(SIG|INIT|DATE|TEXT|CHECK)_([A-Za-z0-9_-]+)\}\}/g;
const ANCHOR_TYPE: Record<string, FieldType> = {
  SIG: "signature", INIT: "initials", DATE: "date", TEXT: "text", CHECK: "checkbox",
};

export function parseAnchorFields(content: string): AnchorField[] {
  const out: AnchorField[] = [];
  const seen = new Set<string>();
  for (const m of String(content || "").matchAll(ANCHOR_RE)) {
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    out.push({ token: m[0], fieldType: ANCHOR_TYPE[m[1]], suffix: m[2] });
  }
  return out;
}

export function slugifyName(name: string): string {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export function anchorMatchesSigner(
  anchor: AnchorField,
  signer: { role?: string | null; name?: string | null },
  signerIndex: number,
): boolean {
  const suffix = anchor.suffix.toLowerCase();
  if (suffix === String(signerIndex + 1)) return true;
  if (suffix === String(signer.role || "").toLowerCase()) return true;
  if (suffix === slugifyName(String(signer.name || ""))) return true;
  return false;
}

// ------------------------------------------------------- hashes + audit
export function sha256HexOf(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

/** Hash of the document exactly as presented to signers (title + text). */
export function documentContentHash(title: string, contentText: string): string {
  return sha256HexOf(`${String(title || "")}\n---\n${String(contentText || "")}`);
}

function canonicalJson(value: any): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

export type AuditEventInput = {
  scope: string; // e.g. "contract:12" | "envelope:34"
  eventType: string;
  actor?: string | null;
  at: string; // ISO timestamp
  payload?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
};

/** Hash-chain link: eventHash = sha256(prevHash + canonical(event)).
 *  Editing or deleting a historical row breaks every later link, which
 *  verifyAuditChain detects. Rows are also append-only at the DB layer
 *  (migration 0084 trigger on contract_events). */
export function auditEventHash(prevHash: string | null, event: AuditEventInput): string {
  return sha256HexOf(`${prevHash || "GENESIS"}|${canonicalJson(event)}`);
}

export function verifyAuditChain(
  events: Array<AuditEventInput & { prevHash?: string | null; eventHash?: string | null }>,
): { ok: boolean; brokenAtIndex: number | null; headHash: string | null } {
  let prev: string | null = null;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (!e.eventHash) continue; // pre-chain legacy rows are skipped, not trusted
    if ((e.prevHash || null) !== prev) return { ok: false, brokenAtIndex: i, headHash: prev };
    const expected = auditEventHash(prev, {
      scope: e.scope, eventType: e.eventType, actor: e.actor ?? null, at: e.at,
      payload: e.payload ?? null, ip: e.ip ?? null, userAgent: e.userAgent ?? null,
    });
    if (expected !== e.eventHash) return { ok: false, brokenAtIndex: i, headHash: prev };
    prev = e.eventHash;
  }
  return { ok: true, brokenAtIndex: null, headHash: prev };
}

// ------------------------------------------------------------ certificate
export type CertificateParty = {
  name: string;
  email: string | null;
  role: RecipientRole;
  status: string;
  signedAt: string | null;
  ip: string | null;
  userAgent: string | null;
  authMethod: "email_link" | "email_link+access_code";
  consentVersion: string | null;
  consentLanguage: string | null;
};

export type CertificateRecord = {
  certificateId: string;
  kind: "contract" | "envelope";
  recordId: number;
  title: string;
  documentHash: string; // sha256 of presented title+content
  completedAt: string; // ISO UTC
  completedAtEastern: string; // human-readable America/New_York
  parties: CertificateParty[];
  auditHeadHash: string | null;
  /** sha256 of the final sealed PDF. Stored on the record + emailed; it
   *  cannot be printed inside the PDF it hashes, so the certificate page
   *  carries documentHash and this value lives in certificate_json. */
  sealedPdfHash: string | null;
  /** Detached Ed25519 signature over sealedPdfHash when a sealing key is
   *  configured; null otherwise (hash-chain tamper evidence only). */
  sealSignature: string | null;
  sealAlgorithm: string | null;
  attorneyReviewRequired: true;
};

export function formatEastern(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", dateStyle: "medium", timeStyle: "long",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildCertificate(input: {
  kind: "contract" | "envelope";
  recordId: number;
  title: string;
  documentHash: string;
  completedAt: Date;
  parties: CertificateParty[];
  auditHeadHash: string | null;
}): CertificateRecord {
  const iso = input.completedAt.toISOString();
  return {
    certificateId: crypto.randomUUID(),
    kind: input.kind,
    recordId: input.recordId,
    title: input.title,
    documentHash: input.documentHash,
    completedAt: iso,
    completedAtEastern: formatEastern(iso),
    parties: input.parties,
    auditHeadHash: input.auditHeadHash,
    sealedPdfHash: null,
    sealSignature: null,
    sealAlgorithm: null,
    attorneyReviewRequired: true,
  };
}

export function certificateLines(cert: CertificateRecord): string[] {
  const lines = [
    `Certificate ID: ${cert.certificateId}`,
    `Document: ${cert.title} (${cert.kind} #${cert.recordId})`,
    `Document SHA-256 (as presented): ${cert.documentHash}`,
    `Completed: ${cert.completedAt} (UTC)`,
    `Completed: ${cert.completedAtEastern} (America/New_York)`,
    cert.auditHeadHash ? `Audit trail head hash: ${cert.auditHeadHash}` : "Audit trail head hash: (none recorded)",
    "",
    "Parties:",
  ];
  for (const p of cert.parties) {
    lines.push(`- ${p.name}${p.email ? ` <${p.email}>` : ""} — ${p.role} — ${p.status}`);
    if (p.signedAt) lines.push(`  Signed/approved at: ${p.signedAt} (UTC)`);
    lines.push(`  Authentication: ${p.authMethod === "email_link+access_code" ? "emailed link + access code" : "emailed link"}`);
    if (p.consentVersion) {
      lines.push(`  Electronic-signing consent: v${p.consentVersion}${p.consentLanguage ? ` (${p.consentLanguage})` : ""}`);
    }
    if (p.ip) lines.push(`  IP: ${p.ip}`);
    if (p.userAgent) lines.push(`  Device: ${p.userAgent.slice(0, 160)}`);
  }
  lines.push(
    "",
    "This certificate records the signing session evidence held by the sender's",
    "system. The SHA-256 of the final sealed PDF is stored with this certificate",
    "record and was emailed to all parties; recomputing it over this file must",
    "match that value or the file has been altered after completion.",
  );
  return lines;
}

/** Optional detached seal: Ed25519 sign the sealed-PDF hash when
 *  ESIGN_SEALING_PRIVATE_KEY (PEM) is configured. Never throws. */
export function sealPdfHash(pdfHash: string): { signature: string; algorithm: string } | null {
  const pem = String(process.env.ESIGN_SEALING_PRIVATE_KEY || "").trim();
  if (!pem) return null;
  try {
    const key = crypto.createPrivateKey(pem.replace(/\\n/g, "\n"));
    const sig = crypto.sign(null, Buffer.from(pdfHash, "utf8"), key);
    return { signature: sig.toString("base64"), algorithm: "Ed25519" };
  } catch (e: any) {
    console.error("[esign] sealing key configured but unusable:", e?.message || e);
    return null;
  }
}

// -------------------------------------------------------------- lifecycle
export const TERMINAL_STATUSES = ["signed", "executed", "voided", "declined", "expired", "closed"];

export function lifecycleGuard(
  action: "void" | "correct" | "resend" | "remind" | "extend",
  status: string | null | undefined,
): { ok: true } | { ok: false; status: number; message: string } {
  const s = String(status || "").toLowerCase();
  if (action === "void") {
    if (["executed", "voided"].includes(s)) {
      return { ok: false, status: 400, message: `Cannot void from status: ${s}` };
    }
    return { ok: true };
  }
  // correct/resend/remind/extend need a live, incomplete request. A declined
  // or expired request can be corrected back to life (industry "correct"
  // flow); a completed one cannot.
  if (["signed", "executed", "voided", "closed"].includes(s)) {
    return { ok: false, status: 400, message: `Cannot ${action} a ${s} signing request` };
  }
  if (action === "extend" && s === "expired") return { ok: true };
  if (action !== "correct" && ["declined", "expired"].includes(s)) {
    return { ok: false, status: 400, message: `Cannot ${action} a ${s} signing request; use correct to re-issue it` };
  }
  return { ok: true };
}

export const REMINDER_HOURS = [24, 72, 168];
export function reminderDue(input: {
  sentAt?: Date | string | null;
  lastReminderAt?: Date | string | null;
  reminderCount?: number | null;
  expiresAt?: Date | string | null;
  now?: Date;
}): boolean {
  const now = input.now || new Date();
  if (input.expiresAt && new Date(input.expiresAt).getTime() < now.getTime()) return false;
  const count = Number(input.reminderCount) || 0;
  if (count >= REMINDER_HOURS.length) return false;
  const thresholdMs = REMINDER_HOURS[count] * 3600 * 1000;
  const sentAt = input.sentAt ? new Date(input.sentAt).getTime() : NaN;
  if (!Number.isFinite(sentAt) || now.getTime() - sentAt < thresholdMs) return false;
  if (input.lastReminderAt) {
    const last = new Date(input.lastReminderAt).getTime();
    if (Number.isFinite(last) && now.getTime() - last < 24 * 3600 * 1000) return false;
  }
  return true;
}

// ------------------------------------------------------------------ bulk
export const BULK_SEND_MAX = 100;
export type BulkRecipient = { name: string; email: string; accessCode?: string | null };

export function validateBulkRecipients(input: unknown): {
  ok: boolean; recipients: BulkRecipient[]; errors: string[];
} {
  const errors: string[] = [];
  if (!Array.isArray(input) || input.length === 0) {
    return { ok: false, recipients: [], errors: ["recipients must be a non-empty array"] };
  }
  if (input.length > BULK_SEND_MAX) {
    errors.push(`Bulk send is capped at ${BULK_SEND_MAX} recipients per request`);
  }
  const seen = new Set<string>();
  const recipients: BulkRecipient[] = [];
  input.slice(0, BULK_SEND_MAX).forEach((raw: any, i: number) => {
    const name = String(raw?.name || "").trim();
    const email = String(raw?.email || "").trim();
    if (!name) errors.push(`recipients[${i}].name is required`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`recipients[${i}].email is not a valid email`);
      return;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) {
      errors.push(`recipients[${i}].email duplicates an earlier recipient`);
      return;
    }
    seen.add(key);
    if (raw?.accessCode != null && String(raw.accessCode).trim() !== "") {
      const err = validateAccessCode(raw.accessCode);
      if (err) errors.push(`recipients[${i}]: ${err}`);
    }
    recipients.push({ name, email, accessCode: raw?.accessCode ? String(raw.accessCode) : null });
  });
  return { ok: errors.length === 0, recipients, errors };
}

// -------------------------------------------------------------- webhooks
export const ESIGN_WEBHOOK_EVENTS = [
  "esign.sent", "esign.viewed", "esign.signed", "esign.approved",
  "esign.completed", "esign.declined", "esign.voided", "esign.expired",
  "esign.reminded", "esign.corrected",
] as const;
export type EsignWebhookEvent = (typeof ESIGN_WEBHOOK_EVENTS)[number];

export function isEsignWebhookEvent(v: unknown): v is EsignWebhookEvent {
  return (ESIGN_WEBHOOK_EVENTS as readonly string[]).includes(String(v || ""));
}

/** Subscription signing secrets are derived, never stored: the receiver is
 *  shown the secret once at creation; the server re-derives it from
 *  ESIGN_WEBHOOK_SECRET + subscription id + owner. Rotating the env secret
 *  invalidates every subscription secret (documented behavior). */
export function deriveWebhookSecret(subscriptionId: number, ownerUserId: number): string | null {
  const master = String(process.env.ESIGN_WEBHOOK_SECRET || "").trim();
  if (!master) return null;
  return crypto.createHmac("sha256", master)
    .update(`esign-webhook:${subscriptionId}:${ownerUserId}`)
    .digest("hex");
}

export function signWebhookPayload(secret: string, timestampSeconds: number, body: string): string {
  const mac = crypto.createHmac("sha256", secret)
    .update(`${timestampSeconds}.${body}`)
    .digest("hex");
  return `t=${timestampSeconds},v1=${mac}`;
}

export function verifyWebhookSignature(
  secret: string,
  header: string,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): boolean {
  const parts = Object.fromEntries(
    String(header || "").split(",").map((kv) => {
      const [k, ...rest] = kv.trim().split("=");
      return [k, rest.join("=")];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = signWebhookPayload(secret, t, body);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header || "").trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildWebhookPayload(input: {
  event: EsignWebhookEvent;
  kind: "contract" | "envelope";
  recordId: number;
  title?: string | null;
  status?: string | null;
  actorEmail?: string | null;
  documentHash?: string | null;
  sealedPdfHash?: string | null;
  at?: Date;
}): Record<string, unknown> {
  // Deliberately no tokens, access codes, IPs, or signature images leave
  // the system in a webhook payload.
  return {
    id: crypto.randomUUID(),
    event: input.event,
    createdAt: (input.at || new Date()).toISOString(),
    data: {
      kind: input.kind,
      recordId: input.recordId,
      title: input.title ?? null,
      status: input.status ?? null,
      actorEmail: input.actorEmail ?? null,
      documentHash: input.documentHash ?? null,
      sealedPdfHash: input.sealedPdfHash ?? null,
    },
  };
}

export function validateWebhookUrl(url: unknown): string | null {
  let parsed: URL;
  try {
    parsed = new URL(String(url || ""));
  } catch {
    return "url must be a valid URL";
  }
  if (parsed.protocol !== "https:" && process.env.NODE_ENV === "production") {
    return "url must use https in production";
  }
  if (!["https:", "http:"].includes(parsed.protocol)) return "url must use http or https";
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || /^(127\.|10\.|192\.168\.|169\.254\.)/.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host === "::1") {
    return "url must not point at a private or loopback address";
  }
  return null;
}

// --------------------------------------------------------------- API keys
export function mintApiKey(): { key: string; keyHash: string; prefix: string } {
  const key = `luxe_esign_${crypto.randomBytes(24).toString("hex")}`;
  return { key, keyHash: sha256HexOf(key), prefix: key.slice(0, 16) };
}
export function hashApiKey(key: string): string {
  return sha256HexOf(String(key || "").trim());
}

// ------------------------------------------------------------------ authz
/**
 * E-sign record access (slice 2). A record is accessible when the caller is
 * a strict admin, the record owner, or an active member of the record's
 * team. Legacy rows with neither owner nor team stay accessible to any
 * authenticated team member (pool rows predating ownership) — new rows are
 * always stamped with owner+team at creation, so the pool only shrinks.
 */
export function canAccessEsignRecord(input: {
  user: any;
  ownerUserId?: number | null;
  teamId?: number | null;
  userTeamIds: number[];
  isStrictAdmin: boolean;
}): boolean {
  if (!input.user) return false;
  if (input.isStrictAdmin) return true;
  const owner = input.ownerUserId != null ? Number(input.ownerUserId) : null;
  const team = input.teamId != null ? Number(input.teamId) : null;
  if (owner != null && owner === Number(input.user.id)) return true;
  if (team != null && input.userTeamIds.map(Number).includes(team)) return true;
  if (owner == null && team == null) return true; // legacy pool row
  return false;
}

/** Strip credential/evidence internals from an envelope before it leaves
 *  the API (list endpoints previously leaked signature + signed PDF). */
export function sanitizeEnvelopeForApi<T extends Record<string, any>>(env: T): Record<string, any> {
  if (!env || typeof env !== "object") return env as any;
  const {
    tokenHash, accessCodeHash, signatureImageBase64, signedPdfBase64,
    auditJson, certificateJson, ...safe
  } = env as any;
  return {
    ...safe,
    hasAccessCode: !!accessCodeHash,
    hasSignedPdf: !!signedPdfBase64,
    certificate: certificateJson ? safeParseJson(certificateJson) : null,
  };
}

export function safeParseJson(v: unknown): any {
  if (v == null) return null;
  if (typeof v === "object") return v;
  try {
    return JSON.parse(String(v));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- consent
export const CONSENT_TEXT_ES =
  "Acepto firmar este documento electrónicamente. Entiendo que mi firma " +
  "electrónica tiene la intención de tener el mismo efecto que una firma " +
  "manuscrita, que esta sesión de firma (incluyendo la hora, la dirección " +
  "IP y la información del dispositivo) quedará registrada, y que debo " +
  "descargar o guardar una copia del documento firmado.";
// ATTORNEY REVIEW REQUIRED: Spanish consent translation + ESIGN consumer
// disclosure wording (see gap doc §6) before marketing Spanish signing.

/** Append a hash-chained entry to an envelope audit_json array (Store B). */
export function appendEnvelopeAudit(env: any, entry: Record<string, unknown>): string {
  let audit: any[] = [];
  try {
    const parsed = JSON.parse(String(env?.auditJson || "[]"));
    audit = Array.isArray(parsed) ? parsed : [];
  } catch { audit = []; }
  const at = new Date().toISOString();
  const prevHash = [...audit].reverse().find((e: any) => e?.eventHash)?.eventHash || null;
  const eventHash = auditEventHash(prevHash, {
    scope: `envelope:${env?.id}`,
    eventType: String(entry.event || "event"),
    actor: entry.actor ? String(entry.actor) : null,
    at,
    payload: entry,
    ip: entry.ip ? String(entry.ip) : null,
    userAgent: entry.ua ? String(entry.ua) : null,
  });
  audit.push({ ...entry, at, prevHash, eventHash });
  return JSON.stringify(audit);
}

export function envelopeAuditHead(env: any): string | null {
  try {
    const audit = JSON.parse(String(env?.auditJson || "[]"));
    if (!Array.isArray(audit)) return null;
    return [...audit].reverse().find((e: any) => e?.eventHash)?.eventHash || null;
  } catch { return null; }
}

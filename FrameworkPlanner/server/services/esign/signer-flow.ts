import crypto from "node:crypto";
import { CONSENT_TEXT_ES, normalizeRole, roleMustAct, rollStatusWithRoles } from "./core.js";
export { CONSENT_TEXT_ES };

/**
 * E-sign Slice 1 core (2026-12-27): the pure, DB-free rules for the Store A
 * multi-signer flow (contracts -> contract_signers -> /sign/signer/:token).
 *
 * Why this module exists: the original send minted
 * `token = signer.tokenHash || sha256(signer.id + Date.now())` and stored that
 * value AS tokenHash, while the public endpoints hash the presented token
 * before lookup — so the presented token could never match the stored hash
 * and every wizard-sent signing link 404'd. The envelope flow (Store B) had
 * the correct pattern all along: mint a random token, store only
 * sha256(token), email the raw token. Everything token/link/status related
 * for signers now goes through here so the pattern lives in exactly one
 * place and is unit-tested (tests/esign-signer-flow.test.ts).
 *
 * Not legal advice: CONSENT_TEXT is process plumbing (explicit consent +
 * attribution record). Wording needs Florida attorney review before any
 * compliance claim is made (see esign-industry-standard-gap-2026-12-27.md §6).
 */

export const DEFAULT_SIGNER_LINK_DAYS = 30;
export const MIN_SIGNER_LINK_DAYS = 1;
export const MAX_SIGNER_LINK_DAYS = 120;

export const CONSENT_VERSION = "2026-12-27.1";
export const CONSENT_TEXT =
  "I agree to sign this document electronically. I understand that my electronic " +
  "signature is intended to have the same effect as a handwritten signature, that " +
  "this signing session (including the time, IP address, and device information) " +
  "will be recorded, and that I should download or keep a copy of the signed document.";

export function consentTextForLanguage(lang: unknown): string {
  return String(lang || "").toLowerCase().startsWith("es") ? CONSENT_TEXT_ES : CONSENT_TEXT;
}

/** Mint a fresh signer token. Only `tokenHash` may be persisted; the raw
 *  `token` goes in the emailed/copied link and is unrecoverable afterwards
 *  (resend/reminder re-mint, which invalidates the previous link). */
export function mintSignerToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString("hex");
  return { token, tokenHash: hashSignerToken(token) };
}

export function hashSignerToken(token: string): string {
  return crypto.createHash("sha256").update(String(token || "").trim()).digest("hex");
}

/** Public signer page URL (NOT the /api/sign/signers/:token JSON endpoint —
 *  emailing that was the other half of the original bug). */
export function signerSigningUrl(origin: string, token: string): string {
  return `${String(origin || "").replace(/\/+$/, "")}/sign/signer/${token}`;
}

export function signerLinkExpiry(now: Date, expiresInDays?: number | null): Date {
  const days = Math.min(
    MAX_SIGNER_LINK_DAYS,
    Math.max(MIN_SIGNER_LINK_DAYS, Math.floor(Number(expiresInDays) || DEFAULT_SIGNER_LINK_DAYS)),
  );
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isLinkExpired(expiresAt: Date | string | null | undefined, now: Date = new Date()): boolean {
  if (!expiresAt) return false;
  const t = new Date(expiresAt).getTime();
  return Number.isFinite(t) && t < now.getTime();
}

export type SignerLinkGuard =
  | { ok: true }
  | { ok: false; status: number; message: string };

const TERMINAL_CONTRACT_STATUSES = ["voided", "expired", "declined"];

/**
 * Server-side validation for acting on a signer link (view/sign/decline):
 * token lookup already happened by hash; this checks expiry + signer status +
 * contract status. GET (rendering the page) is deliberately more lenient so a
 * signer who already signed can still see the completed state.
 */
export function guardSignerLink(input: {
  signerStatus?: string | null;
  contractStatus?: string | null;
  expiresAt?: Date | string | null;
  now?: Date;
}): SignerLinkGuard {
  const signerStatus = String(input.signerStatus || "").toLowerCase();
  const contractStatus = String(input.contractStatus || "").toLowerCase();
  if (signerStatus === "signed" || signerStatus === "approved") return { ok: false, status: 400, message: "Already signed" };
  if (signerStatus === "declined") return { ok: false, status: 400, message: "Declined" };
  if (signerStatus === "cc" || signerStatus === "viewer") {
    return { ok: false, status: 400, message: "This recipient receives a copy and does not sign" };
  }
  if (signerStatus === "waiting") {
    return { ok: false, status: 409, message: "Waiting on an earlier signer in the signing order" };
  }
  if (signerStatus === "voided") return { ok: false, status: 410, message: "This signing request has been voided" };
  if (TERMINAL_CONTRACT_STATUSES.includes(contractStatus)) {
    return { ok: false, status: 410, message: "This signing request is no longer active" };
  }
  if (contractStatus === "signed" || contractStatus === "executed") {
    return { ok: false, status: 400, message: "This contract is already completed" };
  }
  if (isLinkExpired(input.expiresAt, input.now)) {
    return { ok: false, status: 410, message: "Link expired" };
  }
  return { ok: true };
}

/**
 * Roll signer statuses up to the contract status after a sign/decline.
 * - any decline  -> "declined" (terminal, matching envelope semantics and the
 *   expiry sweeper's TERMINAL_STATUSES; sender is notified and must re-send)
 * - all signed   -> "signed"
 * - some signed  -> "partially_signed"
 * - otherwise    -> null (no change; still sent/viewed)
 */
export function rollContractStatus(
  signers: Array<{ status?: string | null; role?: string | null }>,
): "signed" | "partially_signed" | "declined" | null {
  // Roles (slice 7): cc/viewer never block; approver "approved" counts done.
  return rollStatusWithRoles(signers || []);
}

/** Extra send-readiness errors beyond validateContractForSend: a signer flow
 *  without a generated document signs an empty page, and a signer without an
 *  email can never receive a link. */
export function signerSendErrors(contract: any, signers: any[]): string[] {
  const errors: string[] = [];
  if (!contract?.generatedDocumentId) {
    errors.push("Generated document is required before sending for signature");
  }
  const pending = (signers || []).filter(
    (s: any) => s.status !== "signed" && s.status !== "approved" && s.status !== "declined",
  );
  const pendingActors = pending.filter((s: any) => roleMustAct(s.role));
  if (pendingActors.length === 0) errors.push("At least one pending signer is required");
  if (pending.some((s: any) => !String(s.email || "").trim())) {
    errors.push("All recipients must have an email address to receive a signing link or copy");
  }
  void normalizeRole;
  return errors;
}

/** Strip secrets/evidence internals before a signer row leaves the API.
 *  tokenHash must never be exposed: with the old double-hash bug it WAS the
 *  link; even now it is credential material. signatureMetadataJson carries
 *  IP/UA/consent evidence and stays server-side. */
export function sanitizeSignerForApi<T extends Record<string, any>>(signer: T): Record<string, any> {
  if (!signer || typeof signer !== "object") return signer as any;
  const {
    tokenHash, signatureMetadataJson, accessCodeHash,
    signatureImageBase64, fieldValuesJson, ...safe
  } = signer as any;
  return { ...safe, hasAccessCode: !!accessCodeHash };
}

/** Deduped, lowercased recipient list for completion/decline notices. */
export function collectNoticeEmails(
  signers: Array<{ email?: string | null }>,
  extra?: Array<string | null | undefined>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...(extra || []), ...(signers || []).map((s) => s?.email)]) {
    const email = String(raw || "").trim();
    const key = email.toLowerCase();
    if (!email || seen.has(key)) continue;
    seen.add(key);
    out.push(email);
  }
  return out;
}

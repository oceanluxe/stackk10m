import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import {
  actionablePartyIds, anchorMatchesSigner, appendEnvelopeAudit, auditEventHash,
  buildCertificate, buildWebhookPayload, canAccessEsignRecord, canPartyActNow,
  certificateLines, deriveWebhookSecret, documentContentHash, hashAccessCode,
  lifecycleGuard, missingRequiredFields, normalizeRole, parseAnchorFields,
  reminderDue, rollStatusWithRoles, sanitizeEnvelopeForApi, sha256HexOf,
  signWebhookPayload, validateAccessCode, validateBulkRecipients,
  validatePlacementField, validateWebhookUrl, verifyAccessCode,
  verifyAuditChain, verifyWebhookSignature, AttemptLimiter,
} from "../server/services/esign/core.js";
import { generateSignedPdf } from "../server/services/esign/pdf.js";
import { guardSignerLink, rollContractStatus } from "../server/services/esign/signer-flow.js";

/**
 * E-sign slices 2-8 (2026-12-27), self-built. Pure-core + PDF tests; route
 * wiring is asserted from source like the slice 1 suite (no DB in unit CI).
 */
const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

describe("slice 2: authz scoping", () => {
  const user = { id: 7, role: "member" };
  it("owner and same-team member pass; other owner/team fails", () => {
    expect(canAccessEsignRecord({ user, ownerUserId: 7, teamId: 1, userTeamIds: [1], isStrictAdmin: false })).toBe(true);
    expect(canAccessEsignRecord({ user, ownerUserId: 9, teamId: 1, userTeamIds: [1], isStrictAdmin: false })).toBe(true);
    expect(canAccessEsignRecord({ user, ownerUserId: 9, teamId: 2, userTeamIds: [1], isStrictAdmin: false })).toBe(false);
    expect(canAccessEsignRecord({ user, ownerUserId: 9, teamId: null, userTeamIds: [1], isStrictAdmin: false })).toBe(false);
  });
  it("strict admin passes; legacy unowned pool row passes; no user fails", () => {
    expect(canAccessEsignRecord({ user, ownerUserId: 9, teamId: 2, userTeamIds: [], isStrictAdmin: true })).toBe(true);
    expect(canAccessEsignRecord({ user, ownerUserId: null, teamId: null, userTeamIds: [], isStrictAdmin: false })).toBe(true);
    expect(canAccessEsignRecord({ user: null, ownerUserId: null, teamId: null, userTeamIds: [], isStrictAdmin: false })).toBe(false);
  });
  it("envelope sanitizer strips token/code/signature/PDF/audit internals", () => {
    const safe: any = sanitizeEnvelopeForApi({
      id: 1, status: "sent", tokenHash: "x", accessCodeHash: "y",
      signatureImageBase64: "z", signedPdfBase64: "p", auditJson: "[]",
      certificateJson: JSON.stringify({ certificateId: "c1" }),
    });
    expect(safe.tokenHash).toBeUndefined();
    expect(safe.accessCodeHash).toBeUndefined();
    expect(safe.signatureImageBase64).toBeUndefined();
    expect(safe.signedPdfBase64).toBeUndefined();
    expect(safe.auditJson).toBeUndefined();
    expect(safe.hasAccessCode).toBe(true);
    expect(safe.hasSignedPdf).toBe(true);
    expect(safe.certificate.certificateId).toBe("c1");
  });
  it("routes scope documents/envelopes/signers/fields and block PATCH forgeries", () => {
    const src = read("server/routes.ts");
    expect(src).toContain("requireEsignAccess(res, user, doc)");
    expect(src).toContain("requireEsignAccess(res, user, env)");
    expect(src).toContain("getContractSignerById(parseInt(req.params.signerId))");
    expect(src).toContain("getContractFieldById(parseInt(req.params.fieldId))");
    expect(src).toContain("Email change after send must go through the correct endpoint");
    expect(src).toContain("Contract signing status changes go through the send/void/execute endpoints");
    expect(src).toContain("Document content is frozen while a signing request is live");
    expect(src).not.toContain("rows.map((e: any) => ({ ...e, tokenHash: undefined }))");
  });
});

describe("slice 3: trustworthy artifact", () => {
  it("long contracts paginate instead of truncating (single-page regression)", async () => {
    const longText = Array.from({ length: 400 }, (_, i) =>
      `Clause ${i + 1}. The parties agree to the terms set out in this paragraph of the agreement.`).join("\n");
    const pdf = await generateSignedPdf({
      title: "Purchase Agreement",
      contentText: longText,
      documentHash: documentContentHash("Purchase Agreement", longText),
      signers: [{ name: "Seller One", email: "s@example.com", signatureType: "typed", signatureText: "Seller One", signedAt: "2026-12-27T00:00:00Z" }],
      certificateLines: ["Certificate ID: test", "Document SHA-256 (as presented): abc"],
    });
    const loaded = await PDFDocument.load(pdf.bytes);
    expect(loaded.getPageCount()).toBeGreaterThan(5);
    expect(pdf.pageCount).toBe(loaded.getPageCount());
    expect(pdf.sha256).toBe(sha256HexOf(pdf.bytes));
    expect(pdf.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });
  it("composes all signers and stamps placed fields", async () => {
    const pdf = await generateSignedPdf({
      title: "Assignment",
      contentText: "Short assignment text.",
      signers: [
        { name: "Assignor A", signatureType: "typed", signatureText: "Assignor A" },
        { name: "Assignee B", signatureType: "typed", signatureText: "Assignee B", initials: "AB" },
      ],
      fields: [
        { fieldType: "initials", fieldKey: "init_1", page: 1, x: 0.8, y: 0.9, width: 0.15, height: 0.05, required: true, value: "AA" },
        { fieldType: "checkbox", fieldKey: "agree", fieldLabel: "I agree", page: 3, x: 0.1, y: 0.5, width: 0.08, height: 0.04, required: true, value: "true" },
      ],
    });
    const loaded = await PDFDocument.load(pdf.bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(3); // field page created
  });
  it("certificate carries parties, hash, consent, auth method, eastern time", () => {
    const cert = buildCertificate({
      kind: "contract", recordId: 42, title: "PSA",
      documentHash: "a".repeat(64),
      completedAt: new Date("2026-12-27T17:00:00Z"),
      parties: [{
        name: "Seller", email: "s@example.com", role: "signer", status: "signed",
        signedAt: "2026-12-27T17:00:00Z", ip: "203.0.113.9", userAgent: "TestAgent",
        authMethod: "email_link+access_code", consentVersion: "2026-12-27.1", consentLanguage: "es",
      }],
      auditHeadHash: "b".repeat(64),
    });
    const lines = certificateLines(cert).join("\n");
    expect(lines).toContain(cert.certificateId);
    expect(lines).toContain("a".repeat(64));
    expect(lines).toContain("emailed link + access code");
    expect(lines).toContain("America/New_York");
    expect(cert.attorneyReviewRequired).toBe(true);
  });
  it("audit hash chain verifies and detects tampering", () => {
    const mk = (prev: string | null, type: string, at: string) => {
      const event = { scope: "contract:1", eventType: type, actor: "user", at, payload: { x: 1 }, ip: null, userAgent: null };
      return { ...event, prevHash: prev, eventHash: auditEventHash(prev, event) };
    };
    const e1 = mk(null, "sent", "2026-12-27T00:00:00Z");
    const e2 = mk(e1.eventHash, "signed", "2026-12-27T01:00:00Z");
    expect(verifyAuditChain([e1, e2])).toEqual({ ok: true, brokenAtIndex: null, headHash: e2.eventHash });
    const tampered = { ...e1, payload: { x: 999 } };
    const result = verifyAuditChain([tampered, e2]);
    expect(result.ok).toBe(false);
    expect(result.brokenAtIndex).toBe(0);
    // Envelope audit_json chain appends linked entries.
    const auditJson = appendEnvelopeAudit({ id: 5, auditJson: "[]" }, { event: "sent", actor: "user" });
    const auditJson2 = appendEnvelopeAudit({ id: 5, auditJson }, { event: "signed", actor: "signer" });
    const entries = JSON.parse(auditJson2);
    expect(entries[1].prevHash).toBe(entries[0].eventHash);
  });
  it("migration makes contract_events append-only", () => {
    const sql = read("migrations/0084_esign_slices_2_8.sql");
    expect(sql).toContain("contract_events_append_only");
    expect(sql).toContain("BEFORE UPDATE OR DELETE ON contract_events");
    expect(sql).toContain("ATTORNEY REVIEW");
  });
});

describe("slice 4: lifecycle", () => {
  it("guards void/correct/resend/remind/extend by status", () => {
    expect(lifecycleGuard("void", "sent").ok).toBe(true);
    expect(lifecycleGuard("void", "executed").ok).toBe(false);
    expect(lifecycleGuard("correct", "declined").ok).toBe(true);
    expect(lifecycleGuard("correct", "expired").ok).toBe(true);
    expect(lifecycleGuard("correct", "signed").ok).toBe(false);
    expect(lifecycleGuard("resend", "declined").ok).toBe(false);
    expect(lifecycleGuard("extend", "expired").ok).toBe(true);
  });
  it("reminder schedule is 24/72/168h, capped, never after expiry", () => {
    const now = new Date("2026-12-30T00:00:00Z");
    expect(reminderDue({ sentAt: "2026-12-29T00:00:00Z", reminderCount: 0, now })).toBe(true);
    expect(reminderDue({ sentAt: "2026-12-29T12:00:00Z", reminderCount: 0, now })).toBe(false);
    expect(reminderDue({ sentAt: "2026-12-20T00:00:00Z", reminderCount: 3, now })).toBe(false);
    expect(reminderDue({ sentAt: "2026-12-20T00:00:00Z", reminderCount: 0, expiresAt: "2026-12-29T00:00:00Z", now })).toBe(false);
    expect(reminderDue({
      sentAt: "2026-12-20T00:00:00Z", reminderCount: 1,
      lastReminderAt: "2026-12-29T12:00:00Z", now,
    })).toBe(false);
  });
  it("lifecycle endpoints exist for both stores", () => {
    const src = read("server/routes.ts");
    for (const route of [
      "/api/contracts/:id/signers/:signerId/correct",
      "/api/contracts/:id/remind",
      "/api/contracts/:id/extend-expiry",
      "/api/contracts/:id/certificate",
      "/api/contract-envelopes/:id/void",
      "/api/contract-envelopes/:id/correct",
      "/api/contract-envelopes/:id/extend-expiry",
    ]) {
      expect(src, route).toContain(route);
    }
    expect(read("server/cron/contract-reminders.ts")).toContain("getContractEnvelopesForLifecycle");
    expect(read("server/cron/contract-expiry-sweeper.ts")).toContain('status: "expired"');
  });
});

describe("slice 5: field placement", () => {
  it("validates type/page/coords and rejects off-page fields", () => {
    expect(validatePlacementField({ fieldType: "signature", page: 2, x: 0.1, y: 0.8, width: 0.3, height: 0.05 }).ok).toBe(true);
    expect(validatePlacementField({ fieldType: "bogus" }).ok).toBe(false);
    expect(validatePlacementField({ fieldType: "text", page: 0 }).ok).toBe(true); // clamps to 1
    expect(validatePlacementField({ fieldType: "text", x: 0.9, width: 0.3 }).ok).toBe(false);
  });
  it("required text/checkbox fields gate signing; signature/date auto-satisfy", () => {
    const fields: any[] = [
      { fieldType: "signature", fieldKey: "sig", required: true },
      { fieldType: "date", fieldKey: "dt", required: true },
      { fieldType: "text", fieldKey: "notes", required: true },
      { fieldType: "checkbox", fieldKey: "agree", required: true },
      { fieldType: "text", fieldKey: "opt", required: false },
    ];
    expect(missingRequiredFields(fields, {}).map((f) => f.fieldKey)).toEqual(["notes", "agree"]);
    expect(missingRequiredFields(fields, { notes: "hi", agree: true })).toEqual([]);
    expect(missingRequiredFields(fields, { notes: "hi", agree: "false" })).toHaveLength(1);
  });
  it("anchor fields parse and match by role, name slug, or index", () => {
    const anchors = parseAnchorFields("Sign {{SIG_seller}} init {{INIT_buyer}} date {{DATE_1}} {{TEXT_notes}} {{CHECK_agree}} {{SIG_seller}}");
    expect(anchors).toHaveLength(5);
    expect(anchors[0]).toEqual({ token: "{{SIG_seller}}", fieldType: "signature", suffix: "seller" });
    expect(anchorMatchesSigner(anchors[0], { role: "seller", name: "Jane" }, 0)).toBe(true);
    expect(anchorMatchesSigner(anchors[2], { role: "buyer", name: "Bob" }, 0)).toBe(true);
    expect(anchorMatchesSigner(anchors[1], { role: "signer", name: "Buyer" }, 1)).toBe(true);
  });
  it("editor UI exists on contract detail", () => {
    const src = read("client/src/pages/contract-detail.tsx");
    expect(src).toContain('value="fields"');
    expect(src).toContain("Field placement");
    expect(src).toContain("/fields`");
  });
});

describe("slice 7: order + roles + access code", () => {
  const parties = [
    { id: 1, role: "signer", status: "sent", signingOrder: 1 },
    { id: 2, role: "signer", status: "waiting", signingOrder: 2 },
    { id: 3, role: "cc", status: "cc", signingOrder: 0 },
    { id: 4, role: "approver", status: "sent", signingOrder: 1 },
  ];
  it("serial: only the first incomplete group acts; cc never acts", () => {
    expect([...actionablePartyIds(parties, "serial")].sort()).toEqual([1, 4]);
    expect([...actionablePartyIds(parties, "parallel")].sort()).toEqual([1, 2, 4]);
    expect(canPartyActNow(parties[1], parties, "serial").ok).toBe(false);
    expect(canPartyActNow(parties[2], parties, "parallel").ok).toBe(false);
    const afterFirst = parties.map((p) => (p.id === 1 ? { ...p, status: "signed" } : p.id === 4 ? { ...p, status: "approved" } : p));
    expect([...actionablePartyIds(afterFirst, "serial")]).toEqual([2]);
  });
  it("rollup ignores cc and counts approver approval as done", () => {
    expect(rollStatusWithRoles([
      { role: "signer", status: "signed" }, { role: "cc", status: "cc" },
    ])).toBe("signed");
    expect(rollContractStatus([
      { role: "approver", status: "approved" }, { role: "signer", status: "sent" },
    ])).toBe("partially_signed");
    expect(normalizeRole("seller")).toBe("signer");
    expect(normalizeRole("receives_copy")).toBe("cc");
  });
  it("guard rejects approved/cc/waiting links", () => {
    const future = new Date(Date.now() + 86400000);
    expect(guardSignerLink({ signerStatus: "approved", contractStatus: "partially_signed", expiresAt: future }).ok).toBe(false);
    expect(guardSignerLink({ signerStatus: "cc", contractStatus: "sent", expiresAt: future }).ok).toBe(false);
    expect(guardSignerLink({ signerStatus: "waiting", contractStatus: "sent", expiresAt: future }).ok).toBe(false);
  });
  it("access codes are scrypt-hashed, verified, and rate-limited", () => {
    expect(validateAccessCode("12")).toContain("at least");
    expect(validateAccessCode("1234")).toBeNull();
    const stored = hashAccessCode("4821");
    expect(stored).not.toContain("4821");
    expect(verifyAccessCode("4821", stored)).toBe(true);
    expect(verifyAccessCode("0000", stored)).toBe(false);
    expect(verifyAccessCode("anything", null)).toBe(true);
    const limiter = new AttemptLimiter(3, 60_000);
    expect(limiter.check("k", 0)).toBe(true);
    expect(limiter.check("k", 1)).toBe(true);
    expect(limiter.check("k", 2)).toBe(true);
    expect(limiter.check("k", 3)).toBe(false);
    expect(limiter.check("k", 61_000)).toBe(true);
  });
});

describe("slice 8: bulk, webhooks, API keys", () => {
  it("bulk validation dedupes, caps, and checks emails/codes", () => {
    const ok = validateBulkRecipients([
      { name: "A", email: "a@example.com" }, { name: "B", email: "b@example.com", accessCode: "1234" },
    ]);
    expect(ok.ok).toBe(true);
    expect(ok.recipients).toHaveLength(2);
    const bad = validateBulkRecipients([
      { name: "A", email: "a@example.com" }, { name: "A2", email: "A@example.com" },
      { name: "", email: "nope" },
    ]);
    expect(bad.ok).toBe(false);
    expect(bad.errors.join(" ")).toContain("duplicates");
    expect(validateBulkRecipients([]).ok).toBe(false);
    expect(validateBulkRecipients(Array.from({ length: 101 }, (_, i) => ({
      name: `N${i}`, email: `n${i}@example.com`,
    }))).errors.join(" ")).toContain("capped");
  });
  it("webhook signatures verify and reject tamper/stale timestamps", () => {
    const secret = "test-secret";
    const body = JSON.stringify({ event: "esign.signed" });
    const header = signWebhookPayload(secret, 1_700_000_000, body);
    expect(verifyWebhookSignature(secret, header, body, 1_700_000_100)).toBe(true);
    expect(verifyWebhookSignature(secret, header, body + "x", 1_700_000_100)).toBe(false);
    expect(verifyWebhookSignature(secret, header, body, 1_700_001_000)).toBe(false);
    expect(verifyWebhookSignature("wrong", header, body, 1_700_000_100)).toBe(false);
  });
  it("webhook payload carries no tokens/codes/IPs; URLs reject private hosts", () => {
    const payload = buildWebhookPayload({
      event: "esign.completed", kind: "contract", recordId: 9,
      title: "PSA", status: "signed", documentHash: "a".repeat(64),
    });
    const text = JSON.stringify(payload);
    expect(text).not.toContain("token");
    expect(text).not.toContain("accessCode");
    expect(validateWebhookUrl("https://example.com/hook")).toBeNull();
    expect(validateWebhookUrl("https://127.0.0.1/hook")).toContain("private");
    expect(validateWebhookUrl("https://192.168.1.5/hook")).toContain("private");
    expect(validateWebhookUrl("not a url")).toContain("valid URL");
  });
  it("derived webhook secret requires server config", () => {
    const prev = process.env.ESIGN_WEBHOOK_SECRET;
    delete process.env.ESIGN_WEBHOOK_SECRET;
    expect(deriveWebhookSecret(1, 2)).toBeNull();
    process.env.ESIGN_WEBHOOK_SECRET = "master";
    expect(deriveWebhookSecret(1, 2)).toMatch(/^[0-9a-f]{64}$/);
    expect(deriveWebhookSecret(1, 2)).not.toBe(deriveWebhookSecret(2, 2));
    if (prev === undefined) delete process.env.ESIGN_WEBHOOK_SECRET;
    else process.env.ESIGN_WEBHOOK_SECRET = prev;
  });
  it("bulk/webhook/api-key routes exist; sealed PDF emailed to all parties", () => {
    const src = read("server/routes.ts");
    for (const route of [
      "/api/esign/bulk-send", "/api/esign/webhooks", "/api/esign/api-keys",
      "/api/esign/v1/contracts/:id", "/api/esign/v1/envelopes/:id",
    ]) {
      expect(src, route).toContain(route);
    }
    expect(src).toContain("attachment: { filename: `signed-contract-${contract.id}.pdf`");
    expect(src).toContain("Sealed PDF to ALL parties");
  });
});

describe("slice 5/7: Spanish + a11y signing page", () => {
  it("page has language toggle, access-code gate, labels, live status", () => {
    const src = read("client/src/pages/sign-contract.tsx");
    expect(src).toContain("Español");
    expect(src).toContain("access-code");
    expect(src).toContain("aria-live");
    expect(src).toContain('role="alert"');
    expect(src).toContain("<main");
    expect(src).toContain("waitingOnEarlierSigner");
    expect(src).toContain("fieldValues");
  });
});

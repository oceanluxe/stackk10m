import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CONSENT_TEXT,
  CONSENT_VERSION,
  collectNoticeEmails,
  guardSignerLink,
  hashSignerToken,
  isLinkExpired,
  mintSignerToken,
  rollContractStatus,
  sanitizeSignerForApi,
  signerLinkExpiry,
  signerSendErrors,
  signerSigningUrl,
} from "../server/services/esign/signer-flow.js";

/**
 * E-sign Slice 1 (2026-12-27). Regression target: the original Store A send
 * stored the presented token AS tokenHash while the public endpoints hashed
 * the presented token before lookup, so no wizard-sent signer could ever
 * open their link (double-hash 404), and the emailed URL pointed at the raw
 * /api/sign/signers JSON endpoint instead of a signing page.
 */

const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

describe("signer token round-trip (double-hash regression)", () => {
  it("presented token hashes to the stored tokenHash", () => {
    const { token, tokenHash } = mintSignerToken();
    // This is exactly the lookup the public endpoints perform.
    expect(hashSignerToken(token)).toBe(tokenHash);
  });

  it("stored hash is NOT itself a usable token (old bug: token === tokenHash)", () => {
    const { token, tokenHash } = mintSignerToken();
    expect(token).not.toBe(tokenHash);
    // Presenting the hash (what Copy Link used to hand out) must not match.
    expect(hashSignerToken(tokenHash)).not.toBe(tokenHash);
  });

  it("tokens are 24 random bytes hex and unique per mint (resend rotation)", () => {
    const a = mintSignerToken();
    const b = mintSignerToken();
    expect(a.token).toMatch(/^[0-9a-f]{48}$/);
    expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.tokenHash).not.toBe(b.tokenHash);
    // After rotation the old link no longer resolves to the stored hash.
    expect(hashSignerToken(a.token)).not.toBe(b.tokenHash);
  });

  it("hash trims whitespace from a pasted link token", () => {
    const { token, tokenHash } = mintSignerToken();
    expect(hashSignerToken(`  ${token} `)).toBe(tokenHash);
  });
});

describe("signing link format", () => {
  it("points at the public signer page, never the API JSON endpoint", () => {
    const { token } = mintSignerToken();
    const url = signerSigningUrl("https://crm.example.com", token);
    expect(url).toBe(`https://crm.example.com/sign/signer/${token}`);
    expect(url).not.toContain("/api/");
  });

  it("normalizes a trailing slash on the origin", () => {
    expect(signerSigningUrl("https://crm.example.com/", "abc")).toBe(
      "https://crm.example.com/sign/signer/abc",
    );
  });

  it("no client/cron/email code builds an /api/sign/signers link", () => {
    for (const rel of [
      "client/src/pages/contract-detail.tsx",
      "client/src/pages/contract-wizard.tsx",
      "server/cron/contract-reminders.ts",
      "server/services/contracts/email.ts",
    ]) {
      expect(read(rel), rel).not.toContain("/api/sign/signers/");
    }
    // Client code never sees credential material; the cron writes the
    // rotated hash but must never read a stored hash back into a link.
    for (const rel of ["client/src/pages/contract-detail.tsx", "client/src/pages/contract-wizard.tsx"]) {
      expect(read(rel), rel).not.toContain("tokenHash");
    }
    expect(read("server/cron/contract-reminders.ts")).not.toContain("signer.tokenHash");
  });

  it("reminder cron re-mints and links the signer page with the contract title", () => {
    const src = read("server/cron/contract-reminders.ts");
    expect(src).toContain("mintSignerToken()");
    expect(src).toContain("signerSigningUrl(");
    expect(src).toContain("contract.title || contract.notes");
  });

  it("public signer page route exists alongside the envelope route", () => {
    const src = read("client/src/App.tsx");
    expect(src).toContain('path="/sign/signer/:token"');
    expect(src).toContain('path="/sign/:token"');
  });
});

describe("link expiry", () => {
  const now = new Date("2026-12-27T12:00:00Z");

  it("defaults to 30 days and clamps to 1..120", () => {
    expect(signerLinkExpiry(now).toISOString()).toBe("2027-01-26T12:00:00.000Z");
    expect(signerLinkExpiry(now, 7).toISOString()).toBe("2027-01-03T12:00:00.000Z");
    expect(signerLinkExpiry(now, 0).toISOString()).toBe("2027-01-26T12:00:00.000Z");
    expect(signerLinkExpiry(now, 9999).getTime() - now.getTime()).toBe(120 * 24 * 3600 * 1000);
  });

  it("isLinkExpired handles past/future/null", () => {
    expect(isLinkExpired(new Date(now.getTime() - 1), now)).toBe(true);
    expect(isLinkExpired(new Date(now.getTime() + 60_000), now)).toBe(false);
    expect(isLinkExpired(null, now)).toBe(false);
    expect(isLinkExpired(undefined, now)).toBe(false);
  });

  it("guard rejects an expired link with 410", () => {
    const guard = guardSignerLink({
      signerStatus: "sent",
      contractStatus: "sent",
      expiresAt: new Date(now.getTime() - 1000),
      now,
    });
    expect(guard).toEqual({ ok: false, status: 410, message: "Link expired" });
  });
});

describe("signer link guard (status validation)", () => {
  const future = new Date(Date.now() + 24 * 3600 * 1000);

  it("allows a pending signer on a live contract", () => {
    for (const signerStatus of ["sent", "viewed"]) {
      for (const contractStatus of ["sent", "viewed", "partially_signed"]) {
        expect(guardSignerLink({ signerStatus, contractStatus, expiresAt: future }).ok).toBe(true);
      }
    }
  });

  it("rejects already-signed and declined signers", () => {
    expect(guardSignerLink({ signerStatus: "signed", contractStatus: "partially_signed", expiresAt: future }))
      .toEqual({ ok: false, status: 400, message: "Already signed" });
    expect(guardSignerLink({ signerStatus: "declined", contractStatus: "sent", expiresAt: future }))
      .toEqual({ ok: false, status: 400, message: "Declined" });
  });

  it("rejects voided/expired/declined contracts with 410 and completed with 400", () => {
    for (const contractStatus of ["voided", "expired", "declined"]) {
      const guard = guardSignerLink({ signerStatus: "sent", contractStatus, expiresAt: future });
      expect(guard.ok).toBe(false);
      if (!guard.ok) expect(guard.status).toBe(410);
    }
    for (const contractStatus of ["signed", "executed"]) {
      const guard = guardSignerLink({ signerStatus: "sent", contractStatus, expiresAt: future });
      expect(guard.ok).toBe(false);
      if (!guard.ok) expect(guard.status).toBe(400);
    }
  });
});

describe("contract status rollup", () => {
  const s = (status: string) => ({ status });

  it("partially_signed until the last signer signs, then signed", () => {
    expect(rollContractStatus([s("sent"), s("sent")])).toBeNull();
    expect(rollContractStatus([s("signed"), s("sent")])).toBe("partially_signed");
    expect(rollContractStatus([s("signed"), s("viewed")])).toBe("partially_signed");
    expect(rollContractStatus([s("signed"), s("signed")])).toBe("signed");
    expect(rollContractStatus([s("signed")])).toBe("signed");
  });

  it("any decline closes the contract as declined", () => {
    expect(rollContractStatus([s("declined"), s("sent")])).toBe("declined");
    expect(rollContractStatus([s("signed"), s("declined")])).toBe("declined");
    expect(rollContractStatus([s("declined")])).toBe("declined");
  });

  it("no signers means no roll", () => {
    expect(rollContractStatus([])).toBeNull();
  });
});

describe("send readiness", () => {
  it("requires a generated document", () => {
    const errors = signerSendErrors({ generatedDocumentId: null }, [{ status: "sent", email: "a@b.com" }]);
    expect(errors).toContain("Generated document is required before sending for signature");
  });

  it("requires a pending signer with an email", () => {
    expect(signerSendErrors({ generatedDocumentId: 1 }, [])).toContain(
      "At least one pending signer is required",
    );
    expect(signerSendErrors({ generatedDocumentId: 1 }, [{ status: "signed", email: "a@b.com" }]))
      .toContain("At least one pending signer is required");
    expect(signerSendErrors({ generatedDocumentId: 1 }, [{ status: "sent", email: "" }]))
      .toContain("All recipients must have an email address to receive a signing link or copy");
  });

  it("passes a ready contract", () => {
    expect(signerSendErrors(
      { generatedDocumentId: 9 },
      [{ status: "sent", email: "seller@example.com" }, { status: "sent", email: "buyer@example.com" }],
    )).toEqual([]);
  });
});

describe("API sanitization + notice recipients", () => {
  it("strips tokenHash and signature evidence, keeps the rest", () => {
    const safe: any = sanitizeSignerForApi({
      id: 3, name: "Seller", email: "s@example.com", status: "sent",
      tokenHash: "deadbeef", signatureMetadataJson: "{\"ip\":\"1.2.3.4\"}",
    });
    expect(safe).toEqual({ id: 3, name: "Seller", email: "s@example.com", status: "sent", hasAccessCode: false });
    expect("tokenHash" in safe).toBe(false);
    expect("signatureMetadataJson" in safe).toBe(false);
  });

  it("dedupes notice emails case-insensitively, owner first", () => {
    expect(collectNoticeEmails(
      [{ email: "Seller@Example.com" }, { email: "buyer@example.com" }, { email: null }],
      ["owner@example.com", "seller@example.com"],
    )).toEqual(["owner@example.com", "seller@example.com", "buyer@example.com"]);
  });
});

describe("consent capture contract", () => {
  it("consent text/version are explicit and versioned", () => {
    expect(CONSENT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\./);
    expect(CONSENT_TEXT).toContain("sign this document electronically");
    expect(CONSENT_TEXT).toContain("recorded");
  });

  it("signer sign endpoint requires consent and persists to the vault", () => {
    const src = read("server/routes.ts");
    expect(src).toContain("Consent to sign electronically is required");
    expect(src).toContain("persistSignedPdfToVault");
    expect(src).toContain("rollContractStatus(signers)");
    expect(src).toContain('reg("post", "/api/contracts/:id/signers/:signerId/resend")');
  });
});

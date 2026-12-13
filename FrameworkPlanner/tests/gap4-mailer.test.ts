import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import { queueMailer, applyMailerMark, canMarkMailer } from "../server/services/mailer/mailer.js";
import { generateOfferLetterPdf, offerLetterLines, OFFER_LETTER_DISCLOSURE } from "../server/services/mailer/offer-letter.js";

describe("Gap 4 mailer: opportunity-based enrollment", () => {
  it("queues keyed to opportunity with no lead (old 422 path)", () => {
    const q = queueMailer({ opportunityId: 57, ownerName: "Kim Koi", mailingAddress: "Daytona Beach, FL", propertyAddress: "1022 S Lee Ave", offerPrice: 80000 });
    expect(q.opportunityId).toBe(57);
    expect(q.leadId).toBeNull();
    expect(q.manualSendOnly).toBe(true);
    expect(q.followUps.map((f) => f.offsetDays)).toEqual([0, 21, 45]);
  });
  it("still refuses missing mailing address and APPROXIMATE property", () => {
    expect(() => queueMailer({ opportunityId: 1, mailingAddress: null, propertyAddress: "1 Main St" })).toThrow(/mailing address/);
    expect(() => queueMailer({ opportunityId: 1, mailingAddress: "x", propertyAddress: "APPROXIMATE Main St" })).toThrow(/APPROXIMATE/);
  });
});

describe("Gap 4 mailer: human marking transitions", () => {
  it("queued -> sent -> returned/replied; terminal states locked", () => {
    expect(applyMailerMark("queued", "sent")).toBe("sent");
    expect(applyMailerMark("sent", "returned")).toBe("returned");
    expect(applyMailerMark("sent", "replied")).toBe("replied");
    expect(applyMailerMark("returned", "replied")).toBe("replied");
    expect(canMarkMailer("replied", "sent")).toBe(false);
    expect(() => applyMailerMark("queued", "replied")).toThrow(/Cannot mark/);
    expect(() => applyMailerMark("queued", "delivered")).toThrow(/Unknown mailer event/);
  });
});

describe("Gap 4 offer-letter PDF", () => {
  it("generates real PDF bytes with matching sha256", async () => {
    const pdf = await generateOfferLetterPdf({
      ownerName: "Kim Koi", mailingAddress: "Daytona Beach, FL",
      propertyAddress: "1022 S Lee Ave", propertyCity: "Orlando", propertyState: "FL",
      offerPrice: 80000, senderName: "Benjamin Jelleh",
    });
    expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.bytes.length).toBeGreaterThan(800);
    expect(pdf.sha256).toBe(crypto.createHash("sha256").update(pdf.bytes).digest("hex"));
    expect(pdf.filename).toContain("1022-s-lee-ave");
  });
  it("letter carries offer, disclosure; unknown price is never invented", () => {
    const withPrice = offerLetterLines({ ownerName: "Kim Koi", mailingAddress: "x", propertyAddress: "1022 S Lee Ave", offerPrice: 80000 }).join("\n");
    expect(withPrice).toContain("$80,000");
    expect(withPrice).toContain(OFFER_LETTER_DISCLOSURE);
    expect(withPrice).toMatch(/SAMPLE ONLY/);
    const noPrice = offerLetterLines({ mailingAddress: "x", propertyAddress: "1022 S Lee Ave", offerPrice: null }).join("\n");
    expect(noPrice).not.toMatch(/\$\d/);
    expect(noPrice).toContain("Dear Property Owner,");
  });
  it("non-WinAnsi characters do not crash generation", async () => {
    const pdf = await generateOfferLetterPdf({
      ownerName: "José “Pepe” — Ñoño 🏠", mailingAddress: "1 Main St",
      propertyAddress: "2 Oak Ave", offerPrice: 50000,
    });
    expect(pdf.bytes.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

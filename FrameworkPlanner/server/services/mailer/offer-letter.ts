// Gap 4: offer-letter PDF generation (pdf-lib). Real PDF bytes from
// opportunity + owner + offer data. Unknown values are omitted / "no data" —
// never invented. Wording is SAMPLE ONLY pending attorney review; the letter
// is printed and mailed by a human (manual send only, system never mails).
import crypto from "node:crypto";

export type OfferLetterInput = {
  ownerName?: string | null;
  mailingAddress: string;
  propertyAddress: string;
  propertyCity?: string | null;
  propertyState?: string | null;
  propertyZip?: string | null;
  offerPrice?: number | null;
  senderName?: string | null;
  senderCompany?: string | null;
  senderPhone?: string | null;
  senderEmail?: string | null;
  date?: Date;
};

export const OFFER_LETTER_DISCLOSURE =
  "SAMPLE ONLY — pending attorney review. This letter is an expression of " +
  "interest, not a binding contract or a formal offer capable of acceptance. " +
  "Any purchase would be subject to a written agreement signed by both parties.";

function money(v: number | null | undefined): string | null {
  if (v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) <= 0) return null;
  return "$" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/** Plain-text lines of the letter (also what gets drawn into the PDF). */
export function offerLetterLines(input: OfferLetterInput): string[] {
  const date = (input.date || new Date()).toLocaleDateString("en-US", {
    year: "numeric", month: "long", day: "numeric",
  });
  const owner = String(input.ownerName || "").trim();
  const property = [input.propertyAddress, input.propertyCity, input.propertyState, input.propertyZip]
    .map((s) => String(s || "").trim()).filter(Boolean).join(", ");
  const price = money(input.offerPrice);
  const sender = String(input.senderName || "").trim();
  const company = String(input.senderCompany || "").trim();
  const lines: string[] = [];
  if (company) lines.push(company);
  lines.push(date, "");
  if (owner) lines.push(owner);
  lines.push(String(input.mailingAddress || "").trim(), "");
  lines.push(owner ? `Dear ${owner},` : "Dear Property Owner,", "");
  lines.push(
    `I am writing about your property at ${property}. I buy houses in the area ` +
    `in as-is condition, and I would like to discuss purchasing this property.`,
    "",
  );
  if (price) {
    lines.push(
      `Based on the information available to me, I could pay ${price} in cash, ` +
      `as-is, with no repairs or clean-out needed and a closing date that works for you.`,
      "",
    );
  } else {
    lines.push(
      "I would be glad to discuss a cash, as-is purchase price with you — no " +
      "repairs or clean-out needed, and a closing date that works for you.",
      "",
    );
  }
  lines.push(
    "There is no obligation. If you are interested, or if you would simply like " +
    "to know what I could pay, please contact me" +
    (input.senderPhone ? ` at ${input.senderPhone}` : "") +
    (input.senderEmail ? ` or ${input.senderEmail}` : "") +
    ". If you are not interested, please disregard this letter.",
    "",
    "Thank you for your time.",
    "",
  );
  if (sender) lines.push(sender);
  if (company) lines.push(company);
  lines.push("", "—", OFFER_LETTER_DISCLOSURE);
  return lines;
}

/** pdf-lib standard fonts are WinAnsi — fold smart punctuation, drop the rest. */
export function toWinAnsi(s: string): string {
  return String(s)
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
}

function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const out: string[] = [];
  let line = "";
  for (const w of words) {
    if (line && (line + " " + w).length > maxChars) { out.push(line); line = w; }
    else line = line ? line + " " + w : w;
  }
  if (line) out.push(line);
  return out;
}

export async function generateOfferLetterPdf(input: OfferLetterInput): Promise<{
  bytes: Buffer; sha256: string; filename: string; lines: string[];
}> {
  const lines = offerLetterLines(input);
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  let page = pdf.addPage([612, 792]); // US Letter
  let y = 720;
  const newPage = () => { page = pdf.addPage([612, 792]); y = 720; };
  lines.forEach((raw, i) => {
    const isDisclosure = raw === OFFER_LETTER_DISCLOSURE;
    const size = isDisclosure ? 8 : 12;
    for (const seg of wrap(toWinAnsi(raw), isDisclosure ? 105 : 88)) {
      if (y < 72) newPage();
      if (seg) page.drawText(seg, { x: 72, y, size, font: i === 0 && input.senderCompany ? bold : font });
      y -= isDisclosure ? 11 : 16;
    }
    if (!raw) y -= 4;
  });
  const bytes = Buffer.from(await pdf.save());
  const slug = String(input.propertyAddress || "property").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "property";
  return {
    bytes,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    filename: `offer-letter-${slug}.pdf`,
    lines,
  };
}

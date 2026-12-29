import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { sha256HexOf, type PlacementField } from "./core.js";

/**
 * Signed-PDF renderer (slice 3). The pre-slice-3 version created exactly
 * one page and silently truncated long contracts. This renderer paginates
 * the full presented text, stamps every signer's signature (composing the
 * final artifact from all parties, not just the last signer), stamps
 * placed fields at their page coordinates, and appends the Certificate of
 * Completion as final page(s).
 *
 * Honest limits: this is a re-rendered text document with signature stamps
 * (the signer saw the same text on the signing page), tamper-evident via
 * the stored sha256 + audit hash chain — it is not a PAdES cryptographic
 * signature and the PDF remains technically editable; alteration is
 * detectable by hash mismatch, not prevented.
 */

export type PdfSignerStamp = {
  name: string;
  email?: string | null;
  role?: string | null;
  status?: string | null;
  signedAt?: string | null;
  signatureType?: "typed" | "drawn" | null;
  signatureText?: string | null;
  signatureImageBase64?: string | null;
  initials?: string | null;
};

export type SignedPdfInput = {
  title: string;
  contentText: string;
  // Legacy single-signer shape (envelope flow + slice 1 callers).
  signatureType?: "typed" | "drawn";
  signatureText?: string | null;
  signatureImageBase64?: string | null;
  auditLines?: string[];
  // Slice 3+ shape.
  signers?: PdfSignerStamp[];
  fields?: Array<PlacementField & { value?: string | null; signerName?: string | null; signatureImageBase64?: string | null }>;
  certificateLines?: string[] | null;
  documentHash?: string | null;
};

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 50;
const LINE_H = 14;

/** WinAnsi-safe text: pdf-lib standard fonts cannot encode most Unicode. */
function sanitize(text: string): string {
  return String(text || "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF\n\t]/g, "");
}

function wrapLine(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = sanitize(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

class Paginator {
  pages: PDFPage[] = [];
  y = PAGE_H - MARGIN;
  constructor(private doc: PDFDocument) {
    this.newPage();
  }
  newPage(): PDFPage {
    const page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(page);
    this.y = PAGE_H - MARGIN;
    return page;
  }
  get page(): PDFPage {
    return this.pages[this.pages.length - 1];
  }
  ensure(space: number): void {
    if (this.y - space < MARGIN) this.newPage();
  }
  text(
    value: string,
    opts: { size?: number; font: PDFFont; color?: ReturnType<typeof rgb>; gapAfter?: number },
  ): void {
    const size = opts.size ?? 10;
    const maxWidth = PAGE_W - MARGIN * 2;
    for (const rawLine of sanitize(value).split("\n")) {
      if (!rawLine.trim()) {
        this.y -= LINE_H;
        if (this.y < MARGIN) this.newPage();
        continue;
      }
      for (const line of wrapLine(rawLine, opts.font, size, maxWidth)) {
        this.ensure(LINE_H);
        this.page.drawText(line, {
          x: MARGIN, y: this.y, size, font: opts.font,
          color: opts.color ?? rgb(0, 0, 0),
        });
        this.y -= LINE_H;
      }
    }
    if (opts.gapAfter) this.y -= opts.gapAfter;
  }
  rule(): void {
    this.ensure(24);
    this.y -= 6;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y }, end: { x: PAGE_W - MARGIN, y: this.y },
      thickness: 1, color: rgb(0.85, 0.85, 0.85),
    });
    this.y -= 18;
  }
}

async function drawSignatureStamp(
  doc: PDFDocument,
  pager: Paginator,
  signer: PdfSignerStamp,
  font: PDFFont,
  fontBold: PDFFont,
): Promise<void> {
  pager.ensure(110);
  const roleLabel = signer.role && signer.role !== "signer" ? ` (${signer.role})` : "";
  pager.text(`Signature${roleLabel}: ${signer.name}${signer.email ? ` <${signer.email}>` : ""}`, {
    size: 11, font: fontBold,
  });
  const b64 = String(signer.signatureImageBase64 || "").trim();
  if (signer.signatureType === "drawn" && b64) {
    try {
      const bytes = Buffer.from(b64.replace(/^data:image\/\w+;base64,/, ""), "base64");
      let img: any = null;
      try {
        img = await doc.embedPng(bytes);
      } catch {
        img = await doc.embedJpg(bytes);
      }
      const targetH = 48;
      const targetW = Math.min(260, (img.width / img.height) * targetH);
      pager.ensure(targetH + 8);
      pager.page.drawImage(img, {
        x: MARGIN, y: pager.y - targetH, width: targetW, height: targetH,
      });
      pager.y -= targetH + 6;
    } catch {
      pager.text(sanitize(signer.signatureText || signer.name), { size: 18, font: fontBold });
    }
  } else {
    pager.text(sanitize(signer.signatureText || signer.name) || "-", { size: 18, font: fontBold });
  }
  const meta: string[] = [];
  if (signer.signedAt) meta.push(`Signed at: ${signer.signedAt}`);
  if (signer.initials) meta.push(`Initials: ${signer.initials}`);
  if (meta.length) pager.text(meta.join("   "), { size: 9, font, color: rgb(0.25, 0.25, 0.25) });
  pager.y -= 8;
}

/** Stamp placed fields onto their pages (coordinates are 0..1 fractions,
 *  y measured from the top). Pages beyond the rendered text are created so
 *  a field placed on page 5 of a short render still lands somewhere real. */
async function stampFields(
  doc: PDFDocument,
  pager: Paginator,
  fields: NonNullable<SignedPdfInput["fields"]>,
  font: PDFFont,
  fontBold: PDFFont,
): Promise<void> {
  for (const f of fields) {
    const pageIndex = Math.max(0, (f.page || 1) - 1);
    while (pager.pages.length <= pageIndex) pager.newPage();
    const page = pager.pages[pageIndex];
    const x = f.x * PAGE_W;
    const w = Math.max(24, f.width * PAGE_W);
    const h = Math.max(12, f.height * PAGE_H);
    const topY = PAGE_H - f.y * PAGE_H;
    const value = sanitize(String(f.value ?? f.fieldValue ?? "")).trim();
    page.drawRectangle({
      x, y: topY - h, width: w, height: h,
      borderColor: rgb(0.75, 0.75, 0.75), borderWidth: 0.5,
    });
    if (f.fieldType === "signature" && f.signatureImageBase64) {
      try {
        const bytes = Buffer.from(
          String(f.signatureImageBase64).replace(/^data:image\/\w+;base64,/, ""), "base64",
        );
        let img: any = null;
        try { img = await doc.embedPng(bytes); } catch { img = await doc.embedJpg(bytes); }
        page.drawImage(img, { x: x + 2, y: topY - h + 2, width: w - 4, height: h - 4 });
        continue;
      } catch { /* fall through to text stamp */ }
    }
    if (!value) continue;
    if (f.fieldType === "checkbox") {
      const checked = value.toLowerCase() === "true";
      page.drawText(checked ? "[x]" : "[ ]", { x: x + 3, y: topY - h + 4, size: 10, font });
      if (f.fieldLabel) {
        page.drawText(sanitize(f.fieldLabel).slice(0, 60), {
          x: x + 26, y: topY - h + 4, size: 9, font,
        });
      }
    } else {
      const size = f.fieldType === "signature" ? 14 : f.fieldType === "initials" ? 12 : 10;
      const usedFont = f.fieldType === "signature" || f.fieldType === "initials" ? fontBold : font;
      let text = value;
      while (text.length > 1 && usedFont.widthOfTextAtSize(text, size) > w - 6) {
        text = text.slice(0, -1);
      }
      page.drawText(text, { x: x + 3, y: topY - h + Math.max(3, (h - size) / 2), size, font: usedFont });
    }
  }
}

export async function generateSignedPdf(input: SignedPdfInput): Promise<{
  base64: string;
  bytes: Buffer;
  sha256: string;
  pageCount: number;
}> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(sanitize(input.title || "Signed document"));
  doc.setProducer("Luxe RM e-sign (self-built)");
  doc.setCreator("Luxe RM e-sign (self-built)");
  if (input.documentHash) {
    doc.setSubject(`Document SHA-256 (as presented): ${input.documentHash}`);
    doc.setKeywords(["esign", `document-sha256:${input.documentHash}`]);
  }

  const pager = new Paginator(doc);
  pager.text(input.title || "Document", { size: 16, font: fontBold, gapAfter: 10 });
  // Full content, paginated — never truncated.
  pager.text(input.contentText || "", { size: 10, font });

  pager.rule();
  const signers: PdfSignerStamp[] = input.signers && input.signers.length > 0
    ? input.signers
    : [{
        name: String(input.signatureText || "Signer"),
        signatureType: input.signatureType || "typed",
        signatureText: input.signatureText || null,
        signatureImageBase64: input.signatureImageBase64 || null,
      }];
  for (const signer of signers) {
    await drawSignatureStamp(doc, pager, signer, font, fontBold);
  }

  if (input.auditLines && input.auditLines.length > 0) {
    pager.rule();
    pager.text("Audit", { size: 12, font: fontBold, gapAfter: 2 });
    for (const line of input.auditLines) {
      pager.text(String(line), { size: 9, font, color: rgb(0.2, 0.2, 0.2) });
    }
  }

  if (input.fields && input.fields.length > 0) {
    await stampFields(doc, pager, input.fields, font, fontBold);
  }

  if (input.certificateLines && input.certificateLines.length > 0) {
    pager.newPage();
    pager.text("Certificate of Completion", { size: 16, font: fontBold, gapAfter: 10 });
    for (const line of input.certificateLines) {
      pager.text(String(line), { size: 10, font });
    }
  }

  // Page numbers + document hash footer on every page.
  const total = pager.pages.length;
  pager.pages.forEach((page, i) => {
    const footer = input.documentHash
      ? `Page ${i + 1} of ${total}  |  Document SHA-256: ${input.documentHash.slice(0, 16)}...`
      : `Page ${i + 1} of ${total}`;
    page.drawText(footer, { x: MARGIN, y: 28, size: 8, font, color: rgb(0.45, 0.45, 0.45) });
  });

  const bytes = Buffer.from(await doc.save());
  return {
    base64: bytes.toString("base64"),
    bytes,
    sha256: sha256HexOf(bytes),
    pageCount: total,
  };
}

/** Back-compat wrapper for slice 1 callers. */
export async function generateSignedPdfBase64(input: SignedPdfInput): Promise<string> {
  return (await generateSignedPdf(input)).base64;
}

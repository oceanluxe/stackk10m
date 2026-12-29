// Manual comp entry parsing delegates to the shared comps engine parser
// (shared/comps-engine.ts) so clipboard paste, validation, and ARV math
// all agree on what a comp is.
import { parseManualCompText, validateCompEntry, findDuplicateComps } from "@shared/comps-engine";

export { parseManualCompText, validateCompEntry, findDuplicateComps };

export function parseLikelyNumber(input: string): number | null {
  const cleaned = input.replace(/[^\d.]/g, "");
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function extractCompFromClipboardText(text: string): {
  address?: string | null;
  soldPrice?: number | null;
  listPrice?: number | null;
  status?: "sold" | "active" | "pending" | null;
  beds?: number | null;
  baths?: number | null;
  sqft?: number | null;
  yearBuilt?: number | null;
  soldDate?: string | null;
  distanceMi?: number | null;
  domDays?: number | null;
} {
  const p = parseManualCompText(text);
  return {
    address: p.address,
    soldPrice: p.soldPrice,
    listPrice: p.listPrice,
    status: p.status,
    beds: p.beds,
    baths: p.baths,
    sqft: p.sqft,
    yearBuilt: p.yearBuilt,
    soldDate: p.soldDate,
    distanceMi: p.distanceMi,
    domDays: p.domDays,
  };
}

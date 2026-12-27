import {
  computeFeeRoom, oddPreciseOffer, buildCalculationLog, calculationIdFor,
  type FeeRoom,
} from "../../../shared/comps-engine.js";
export { computeFeeRoom, oddPreciseOffer, type FeeRoom };

// Slice 2: Opportunity is the single source for deal financials.
// MAO = ARV*0.70 - repairs - assignment fee. Unknown inputs -> null (no-data), never $0 invented.
export const DEFAULT_ASSIGNMENT_FEE = 10000;
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : null;
}
export function computeMao(arv: unknown, repairCost: unknown, assignmentFee: unknown): number | null {
  const a = num(arv), r = num(repairCost), f = num(assignmentFee) ?? DEFAULT_ASSIGNMENT_FEE;
  if (a === null || a <= 0 || r === null || r < 0 || f < 0) return null;
  // Never a negative MAO/offer: costs eating the deal floors at $0
  // ("no offer"), it does not quote the seller a negative number.
  return Math.max(0, Math.round((a * 0.7 - r - f) * 100) / 100);
}
/** Patch persisted on opportunity create/update. Fee defaults once; MAO only when computable. */
export function opportunityFinancialPatch(rec: Record<string, any>): Record<string, any> {
  const patch: Record<string, any> = {};
  const fee = num(rec.assignmentFee);
  if (fee === null) patch.assignmentFee = String(DEFAULT_ASSIGNMENT_FEE);
  const mao = computeMao(rec.arv, rec.repairCost, fee ?? DEFAULT_ASSIGNMENT_FEE);
  // Only overwrite MAO when it is computable — a notes-only edit on a
  // record missing ARV/repairs must not wipe a manually entered MAO.
  if (mao !== null) patch.mao = String(mao);
  if (num(rec.offerPrice) === null && mao !== null && mao > 0) patch.offerPrice = String(mao);
  return patch;
}
export function pipelineValue(opps: Array<Record<string, any>>): number {
  return opps.filter((o) => !isTestRecord(o) && !["closed","dead","voided","lost"].includes(String(o.stage||o.status||"").toLowerCase()))
    .reduce((s, o) => s + Math.max(0, num(o.mao) ?? computeMao(o.arv, o.repairCost, o.assignmentFee) ?? 0), 0);
}
export function isTestRecord(r: Record<string, any>): boolean {
  const hay = [r.name, r.title, r.address, r.ownerName, r.source].filter(Boolean).join(" ").toLowerCase();
  return /\btest\b|qa dialer|123 test|999 test|example\.com/.test(hay);
}

/** Fee-room + odd-precise offer + loggable calculation record for an
 *  opportunity. Caller persists `log` (activity/customFields) — there is no
 *  calculation-log column yet, so nothing here writes to the DB. The offer
 *  text may say "ran the numbers" only when this actually ran; cite the
 *  calculationId. Never claim a lender conversation that did not happen. */
export function opportunityOfferMath(rec: Record<string, any>, nowIso: string = new Date().toISOString()) {
  const feeRoom = computeFeeRoom({
    arv: num(rec.arv),
    arvLow: num(rec.arvLow ?? rec.arvRangeLow),
    repairs: num(rec.repairCost),
    assignmentFee: num(rec.assignmentFee),
    listPrice: num(rec.askingPrice ?? rec.listPrice ?? rec.price),
  });
  const log = buildCalculationLog({
    kind: "fee-room",
    calculationId: feeRoom.calculationId,
    computedAt: nowIso,
    inputs: {
      arv: num(rec.arv), repairs: num(rec.repairCost),
      assignmentFee: num(rec.assignmentFee),
      listPrice: num(rec.askingPrice ?? rec.listPrice ?? rec.price),
    },
    result: {
      mao: feeRoom.mao, maoAtArvLow: feeRoom.maoAtArvLow,
      oddPreciseOffer: feeRoom.oddPreciseOffer, verdict: feeRoom.verdict,
    },
  });
  return { feeRoom, calculationId: feeRoom.calculationId, log };
}
export { calculationIdFor };

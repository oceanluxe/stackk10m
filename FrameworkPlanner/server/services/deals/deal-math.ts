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
  if (a === null || a <= 0 || r === null) return null;
  return Math.round((a * 0.7 - r - f) * 100) / 100;
}
/** Patch persisted on opportunity create/update. Fee defaults once; MAO only when computable. */
export function opportunityFinancialPatch(rec: Record<string, any>): Record<string, any> {
  const patch: Record<string, any> = {};
  const fee = num(rec.assignmentFee);
  if (fee === null) patch.assignmentFee = String(DEFAULT_ASSIGNMENT_FEE);
  const mao = computeMao(rec.arv, rec.repairCost, fee ?? DEFAULT_ASSIGNMENT_FEE);
  patch.mao = mao === null ? null : String(mao);
  if (num(rec.offerPrice) === null && mao !== null && mao > 0) patch.offerPrice = String(mao);
  return patch;
}
export function pipelineValue(opps: Array<Record<string, any>>): number {
  return opps.filter((o) => !isTestRecord(o) && !["closed","dead","voided","lost"].includes(String(o.stage||o.status||"").toLowerCase()))
    .reduce((s, o) => s + (num(o.mao) ?? computeMao(o.arv, o.repairCost, o.assignmentFee) ?? 0), 0);
}
export function isTestRecord(r: Record<string, any>): boolean {
  const hay = [r.name, r.title, r.address, r.ownerName, r.source].filter(Boolean).join(" ").toLowerCase();
  return /\btest\b|qa dialer|123 test|999 test|example\.com/.test(hay);
}

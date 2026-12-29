// Successor commission split (Item 5, Dec 29, 2026). 70/30 sunsets
// Dec 31, 2026. Safe default per probability analysis: 50/50 agent/company
// until the agent's cumulative PAID fees reach the threshold, then 70/30.
// Config-overridable by Benji; applies prospectively only — never
// retroactive to contracts signed under the prior split. JV by exception.
export type CommissionSplitConfig = {
  baseAgentPct: number;        // before threshold
  tieredAgentPct: number;      // after threshold
  paidThresholdUsd: number;    // cumulative paid fees to tier up
  effectiveFrom: string;       // ISO date; earlier contracts keep old split
};
export const DEFAULT_SUCCESSOR_SPLIT: CommissionSplitConfig = {
  baseAgentPct: 50, tieredAgentPct: 70, paidThresholdUsd: 30000,
  effectiveFrom: "2027-01-01",
};
export function agentSplitPct(input: {
  cumulativePaidUsd: number; contractDate: string;
  config?: Partial<CommissionSplitConfig>;
}): { agentPct: number; companyPct: number; basis: string } {
  const c = { ...DEFAULT_SUCCESSOR_SPLIT, ...(input.config || {}) };
  if (input.contractDate < c.effectiveFrom)
    return { agentPct: 70, companyPct: 30, basis: "pre-2027 contract: founding 70/30 preserved" };
  const tiered = Number(input.cumulativePaidUsd || 0) >= c.paidThresholdUsd;
  const agentPct = tiered ? c.tieredAgentPct : c.baseAgentPct;
  return { agentPct, companyPct: 100 - agentPct,
    basis: tiered ? `paid >= $${c.paidThresholdUsd}: tiered` : "successor base split" };
}

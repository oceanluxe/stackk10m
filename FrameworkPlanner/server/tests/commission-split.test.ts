import { describe, it, expect } from "vitest";
import { agentSplitPct } from "../../shared/commission-split.js";
describe("successor split", () => {
  it("preserves 70/30 pre-2027", () => {
    expect(agentSplitPct({ cumulativePaidUsd: 0, contractDate: "2026-12-31" }).agentPct).toBe(70);
  });
  it("50/50 base from 2027", () => {
    expect(agentSplitPct({ cumulativePaidUsd: 1000, contractDate: "2027-01-15" }).agentPct).toBe(50);
  });
  it("tiers to 70/30 at threshold", () => {
    expect(agentSplitPct({ cumulativePaidUsd: 30000, contractDate: "2027-06-01" }).agentPct).toBe(70);
  });
});

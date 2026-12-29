import { describe, it, expect } from "vitest";
import { truthfulCounts, opportunityStage } from "../server/services/queue/daily-queue.js";

describe("Gap 1 truthful counts aggregation", () => {
  it("leads: TEST + archived excluded, by-status + active from full set", () => {
    const c = truthfulCounts({
      leads: [
        { status: "new", address: "1022 S Lee Ave" },
        { status: "new", address: "746 W Livingston St" },
        { status: "dead", address: "1 Dead St" },
        { status: "new", address: "123 Test St" },
        { status: "qualified", address: "9 Archived St", archivedAt: "2026-01-01" },
      ],
    });
    expect(c.leadsTotal).toBe(3);
    expect(c.leadsArchived).toBe(1);
    expect(c.leadsByStatus).toEqual({ new: 2, dead: 1 });
    expect(c.leadsActive).toBe(2);
    expect(c.testExcluded.leads).toBe(1);
  });

  it("opportunity stage falls back to legacy status like the board", () => {
    expect(opportunityStage({ stage: "negotiating", status: "active" })).toBe("negotiating");
    expect(opportunityStage({ status: "active" })).toBe("lead");
    expect(opportunityStage({ status: "negotiation" })).toBe("negotiating");
    expect(opportunityStage({})).toBe("lead");
    const c = truthfulCounts({
      opportunities: [
        { stage: "closed", address: "1022 S Lee Ave" },
        { status: "active", address: "746 W Livingston St" },
        { stage: "closed", address: "999 Test Ave" },
      ],
    });
    expect(c.opportunitiesByStage).toEqual({ closed: 1, lead: 1 });
    expect(c.opportunitiesTotal).toBe(2);
  });

  it("contracts vs contract documents counted separately, archived out", () => {
    const c = truthfulCounts({
      contracts: [
        { title: "Assignment A", status: "executed" },
        { title: "Assignment B", status: "sent" },
        { title: "Assignment C", status: "draft", archivedAt: "2026-01-01" },
        { title: "TEST contract", status: "executed" },
      ],
      contractDocuments: [
        { title: "Doc A", status: "draft" },
        { title: "Doc B", status: "executed" },
        { title: "Doc C", status: "closed" },
      ],
    });
    expect(c.contractsTotal).toBe(2);
    expect(c.contractsArchived).toBe(1);
    expect(c.contractsSigned).toBe(1);
    expect(c.contractsPending).toBe(1);
    expect(c.contractDocumentsTotal).toBe(3);
    expect(c.contractDocumentsInFlight).toBe(2);
  });

  it("tasks: canceled is not open; follow-up/admin/completed buckets", () => {
    const now = new Date(); const today = new Date(now); today.setHours(10, 0, 0, 0);
    const yesterday = new Date(now); yesterday.setDate(yesterday.getDate() - 1);
    const c = truthfulCounts({
      tasks: [
        { id: 1, title: "Follow-up", type: "follow_up", dueAt: today, relatedEntityType: "lead", relatedEntityId: 9 },
        { id: 2, title: "Call", dueAt: yesterday },
        { id: 3, title: "Done thing", status: "completed", completedAt: today },
        { id: 4, title: "Canceled thing", status: "canceled", dueAt: yesterday },
        { id: 5, title: "TEST task", dueAt: today },
      ],
    }, now);
    expect(c.tasksTotal).toBe(4);
    expect(c.tasksOpen).toBe(2);
    expect(c.tasksOverdue).toBe(1);
    expect(c.tasksToday).toBe(1);
    expect(c.tasksFollowUps).toBe(1);
    expect(c.tasksFollowUpsDueToday).toBe(1);
    expect(c.tasksAdmin).toBe(1);
    expect(c.tasksCompleted).toBe(1);
    expect(c.testExcluded.tasks).toBe(1);
  });
});

import { planRescore, runBackfill, parseBackfillArgs } from "../server/services/queue/backfill.js";
import { rescheduleOnCompletion } from "../server/services/queue/daily-queue.js";

describe("Gap 2 backfill/rescore dry-run", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  // O-57-shaped: absentee + 22yrs => 55. Stored score stale/null.
  const stale = {
    id: 57, address: "1022 S Lee Ave", state: "FL", ownerName: "Koi Kim N",
    ownerMailingAddress: "221 College Park Dr, Daytona Beach, FL 32114", ownerMailingState: "FL",
    lastSaleDate: "2004-06-01", relasScore: null, relasConfidence: null, relasReasons: null,
  };
  const noData = { id: 99, address: "1 Unknown St", relasScore: 40, relasConfidence: "0.10", relasReasons: [] };
  const municipal = { id: 51, address: "400 S Orange Ave", ownerName: "City of Orlando", relasScore: 10, relasConfidence: "0.20", relasReasons: [] };

  it("plan: would-change / no-data preserved / municipal excluded", () => {
    const plan = planRescore([stale, noData, municipal], now);
    expect(plan.total).toBe(3);
    expect(plan.wouldChange).toBe(2); // stale + municipal
    expect(plan.noData).toBe(1);
    expect(plan.excluded).toBe(1);
    expect(plan.changes.find((c) => c.id === 57)?.toScore).toBe(55);
    expect(plan.changes.find((c) => c.id === 51)?.toScore).toBeNull();
  });

  it("dry-run writes nothing; apply writes only changed; dedupe needs its own flag", async () => {
    const calls: string[] = [];
    const writers = {
      rescoreLead: async (id: number) => { calls.push(`lead:${id}`); },
      rescoreOpportunity: async (id: number) => { calls.push(`opp:${id}`); },
      cancelTask: async (id: number) => { calls.push(`cancel:${id}`); },
    };
    const tasks = [
      { id: 1, title: "Initial follow-up", relatedEntityType: "lead", relatedEntityId: 9 },
      { id: 2, title: "New lead follow-up", relatedEntityType: "lead", relatedEntityId: 9 },
    ];
    const dry = await runBackfill({ leads: [stale, noData], opportunities: [], tasks }, writers, { now });
    expect(dry.dryRun).toBe(true);
    expect(dry.dedupeDryRun).toBe(true);
    expect(dry.leads.wouldChange).toBe(1);
    expect(dry.followUpDedupe.duplicateCount).toBe(1);
    expect(calls).toEqual([]); // dry-run = zero writes

    const applied = await runBackfill({ leads: [stale, noData], opportunities: [], tasks }, writers, { now, apply: true });
    expect(applied.applied.leadsRescored).toBe(1);
    expect(applied.applied.duplicateFollowUpsCanceled).toBe(0); // --apply alone never dedupes
    expect(calls).toEqual(["lead:57"]);

    const deduped = await runBackfill({ leads: [], opportunities: [], tasks }, writers, { now, applyDedupe: true });
    expect(deduped.applied.duplicateFollowUpsCanceled).toBe(1);
    expect(calls).toEqual(["lead:57", "cancel:2"]); // keeps earliest, cancels dupe
  });

  it("flags: dry-run default, unknown flags rejected", () => {
    expect(parseBackfillArgs([])).toEqual({ apply: false, applyDedupe: false, limit: null, json: false });
    expect(parseBackfillArgs(["--apply", "--limit", "50"]).limit).toBe(50);
    expect(parseBackfillArgs(["--apply-dedupe"]).apply).toBe(false);
    expect(() => parseBackfillArgs(["--force"])).toThrow();
    expect(() => parseBackfillArgs(["--limit", "0"])).toThrow();
  });

  it("reschedule helper: follow-ups +7d, other tasks null", () => {
    const next = rescheduleOnCompletion(
      { id: 5, title: "Follow-up", relatedEntityType: "opportunity", relatedEntityId: 57 }, now);
    expect(next?.dueAt.getDate()).toBe(19);
    expect(next?.relatedEntityId).toBe(57);
    expect(rescheduleOnCompletion({ id: 6, title: "Call seller" }, now)).toBeNull();
  });
});

import { readFileSync } from "node:fs";
import { normalizeProposalInput, rowToProposal, toApplyProposal, ProposalValidationError } from "../server/services/enrichment/proposals.js";
import { ManualResearchRunner, getResearchRunner, runResearch } from "../server/services/enrichment/research-runner.js";
import { applyVerifiedProposals } from "../server/services/enrichment/enrichment.js";

describe("Gap 3 enrichment proposals + research runner", () => {
  const valid = {
    entityType: "opportunity", entityId: 57, field: "ownerMailingAddress",
    proposedValue: "221 College Park Dr, Daytona Beach, FL 32114",
    source: "OCPA parcel record", sourceUrl: "https://example.org/parcel",
    confidence: 0.95, proposedBy: "ai_assistant",
  };

  it("normalize: source + confidence mandatory, bad input rejected", () => {
    expect(normalizeProposalInput(valid).field).toBe("ownerMailingAddress");
    expect(() => normalizeProposalInput({ ...valid, source: "" })).toThrow(ProposalValidationError);
    expect(() => normalizeProposalInput({ ...valid, confidence: 1.5 })).toThrow(/confidence/);
    expect(() => normalizeProposalInput({ ...valid, confidence: undefined })).toThrow(/confidence/);
    expect(() => normalizeProposalInput({ ...valid, field: "relasScore" })).toThrow(/not enrichable/);
    expect(() => normalizeProposalInput({ ...valid, entityType: "buyer" })).toThrow(/entityType/);
    expect(() => normalizeProposalInput({ ...valid, sourceUrl: "ftp://x" })).toThrow(/sourceUrl/);
    // leads have no occupancy column: refused at create, not dead in review
    expect(() => normalizeProposalInput({ ...valid, entityType: "lead", field: "occupancy", proposedValue: "vacant" }))
      .toThrow(/opportunities only/);
  });

  it("row mapping carries AI-sourced label; verify adapter applies + provenance", () => {
    const record = rowToProposal({
      id: 3, entityType: "opportunity", entityId: 57, field: "ownerMailingAddress",
      proposedValue: valid.proposedValue, currentValue: null, source: valid.source,
      sourceUrl: valid.sourceUrl, confidence: "0.950", status: "pending",
      proposedBy: "ai_assistant", aiSourced: true, retrievedAt: "2026-12-12T00:00:00Z",
    });
    expect(record.label).toBe("AI-sourced · OCPA parcel record");
    expect(record.confidence).toBe(0.95);
    // pending must not apply; verified applies through the existing path
    expect(applyVerifiedProposals({}, [toApplyProposal(record)])).toEqual({});
    const patch = applyVerifiedProposals({}, [{ ...toApplyProposal(record), status: "verified" }]);
    expect(patch.ownerMailingAddress).toContain("Daytona");
    expect(patch.enrichmentProvenance.ownerMailingAddress.aiSourced).toBe(true);
  });

  it("manual runner: missing fields + free sources, proposes nothing", async () => {
    const runner = getResearchRunner("manual");
    expect(runner).toBeInstanceOf(ManualResearchRunner);
    const out = await runResearch(runner, {
      entityType: "opportunity", entityId: 57,
      record: { ownerName: "Koi Kim N", address: "1022 S Lee Ave" },
    });
    expect(out.status).toBe("needs_human_research");
    expect(out.missingFields).toContain("ownerMailingAddress");
    expect(out.missingFields).not.toContain("ownerName");
    expect(out.suggestedSources.find((s) => s.field === "ownerType")?.sourceName).toMatch(/Sunbiz/);
    expect(out.proposals).toEqual([]);
    expect(out.persisted).toEqual([]);
    expect(() => getResearchRunner("paid-skiptrace")).toThrow(/Unknown research runner/);
  });

  it("runResearch gate: sourceless proposals rejected, valid persisted via injected writer", async () => {
    const fakeRunner = {
      name: "fake", kind: "automated" as const,
      research: async () => ({
        runner: "fake", status: "proposals_ready" as const, missingFields: [], suggestedSources: [],
        proposals: [
          { ...valid, source: "" } as any,
          { ...valid } as any,
        ],
      }),
    };
    const persistedInputs: any[] = [];
    const out = await runResearch(fakeRunner, { entityType: "opportunity", entityId: 57, record: {} },
      async (input) => { persistedInputs.push(input); return { proposal: { id: 1 } as any, created: true }; });
    expect(out.rejected).toHaveLength(1);
    expect(out.rejected[0].errors.join(" ")).toMatch(/source/);
    expect(persistedInputs).toHaveLength(1);
    expect(out.persisted).toHaveLength(1);
  });

  it("migration 0074 is idempotent with status/confidence checks", () => {
    const sqlText = readFileSync(new URL("../migrations/parked-2026-12-15/0112_enrichment_proposals.sql", import.meta.url), "utf8");
    expect(sqlText).toMatch(/CREATE TABLE IF NOT EXISTS enrichment_proposals/);
    expect(sqlText).toMatch(/status IN \('pending', 'verified', 'rejected'\)/);
    expect(sqlText).toMatch(/confidence >= 0 AND confidence <= 1/);
    expect(sqlText).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS/);
  });
});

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

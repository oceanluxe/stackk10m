import { describe, expect, it } from "vitest";
import {
  laneAtEt, shiftProgressEt, temperatureOf, offerFunnel, conversionPct,
  aiTaskLabel, isAiShiftEntry, LEAD_SHEET_HEADERS, AI_TIMESHEET_HEADERS,
} from "../shared/ai-shift";

describe("AI shift lanes", () => {
  it("maps ET clock to lanes, D4D first 3 hours", () => {
    expect(laneAtEt("10:00")?.key).toBe("d4d");
    expect(laneAtEt("12:59")?.key).toBe("d4d");
    expect(laneAtEt("13:00")?.key).toBe("automation");
    expect(laneAtEt("16:00")?.key).toBe("drive");
    expect(laneAtEt("18:15")?.key).toBe("report");
    expect(laneAtEt("09:59")).toBeNull();
    expect(laneAtEt("18:30")).toBeNull();
  });
  it("progress is bounded", () => {
    expect(shiftProgressEt("09:00")).toBe(0);
    expect(shiftProgressEt("18:30")).toBe(1);
    expect(shiftProgressEt("14:15")).toBeGreaterThan(0.4);
    expect(shiftProgressEt("14:15")).toBeLessThan(0.6);
  });
});

describe("temperature + funnel", () => {
  it("never guesses unscored", () => {
    expect(temperatureOf(null)).toBe("UNSCORED");
    expect(temperatureOf("")).toBe("UNSCORED");
    expect(temperatureOf(85)).toBe("HOT");
    expect(temperatureOf(50)).toBe("WARM");
    expect(temperatureOf(10)).toBe("COLD");
  });
  it("funnel is cumulative by furthest stage", () => {
    const f = offerFunnel([
      { stage: "lead" }, { stage: "contacted" }, { stage: "offer_made" },
      { stage: "under_contract" }, { stage: "closed_paid" }, { stage: "mystery" },
    ]);
    expect(f.map((s) => s.count)).toEqual([6, 4, 3, 3, 2, 1]);
  });
  it("conversion is null on zero base", () => {
    expect(conversionPct(0, 0)).toBeNull();
    expect(conversionPct(4, 1)).toBe(25);
  });
});

describe("AI timesheet booking convention", () => {
  it("prefix separates AI rows from human rows", () => {
    expect(isAiShiftEntry({ task: aiTaskLabel("D4D") })).toBe(true);
    expect(isAiShiftEntry({ task: "Calls" })).toBe(false);
  });
  it("CSV headers match the spreadsheet system", () => {
    expect(LEAD_SHEET_HEADERS[0]).toBe("lead_id");
    expect(LEAD_SHEET_HEADERS).toContain("skiptrace_status");
    expect(AI_TIMESHEET_HEADERS).toContain("hours_d4d");
    expect(AI_TIMESHEET_HEADERS).toContain("packets_ready_human_call");
  });
});

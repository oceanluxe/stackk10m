import { describe, expect, it } from "vitest";
import {
  laneAtEt, shiftProgressEt, temperatureOf, offerFunnel, conversionPct,
  aiTaskLabel, isAiShiftEntry, LEAD_SHEET_HEADERS, AI_TIMESHEET_HEADERS,
} from "../shared/ai-shift";

describe("AI shift lanes", () => {
  it("maps ET clock to lanes, D4D first 3 hours", () => {
    expect(laneAtEt("10:00")?.key).toBe("d4d");
    expect(laneAtEt("12:59")?.key).toBe("d4d");
    expect(laneAtEt("13:00")?.key).toBe("intake");
    expect(laneAtEt("16:00")?.key).toBe("comp_mao");
    expect(laneAtEt("18:15")).toBeNull(); // 6:30 report is after-shift
    expect(laneAtEt("09:59")).toBeNull();
    expect(laneAtEt("18:30")).toBeNull();
  });
  it("progress is bounded", () => {
    expect(shiftProgressEt("09:00")).toBe(0);
    expect(shiftProgressEt("18:00")).toBe(1);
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
    expect(f.map((s) => s.count)).toEqual([5, 4, 3, 3, 2, 1]); // mystery excluded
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

import {
  SHIFT_LANES, SHIFT_TOTAL_HOURS, TIMESHEET_LANES, laneAtEt as laneAt, shiftProgressEt as prog,
  leadSheetCsv, timesheetCsv, bookedLaneKeys, lanesToBook, noteLaneKey,
  unknownStageCount, collectPages, aiTaskLabel as label,
} from "../shared/ai-shift";

describe("Timmy PR #91 review fixes", () => {
  it("unified 8h lanes both pages, report after shift not a lane", () => {
    expect(SHIFT_TOTAL_HOURS).toBe(8);
    expect(SHIFT_LANES.map((l) => l.key)).toEqual(TIMESHEET_LANES.map((l) => l.key));
    expect(SHIFT_LANES[0].startEt).toBe("10:00");
    expect(SHIFT_LANES[SHIFT_LANES.length - 1].endEt).toBe("18:00");
    expect(laneAt("18:15")).toBeNull();
    expect(prog("18:00")).toBe(1);
    expect(laneAt("16:00")?.key).toBe("comp_mao");
  });
  it("unknown stage excluded from funnel, counted separately", () => {
    const rows = [{ stage: "lead" }, { stage: "mystery" }, {}];
    expect(offerFunnel(rows)[0].count).toBe(1);
    expect(unknownStageCount(rows)).toBe(2);
  });
  it("lead CSV exports actual rows with exact headers, escaped", () => {
    const csv = leadSheetCsv([{ id: 7, address: '1 "Oak" St, Apt 2', city: "Weeki Wachee", state: "FL", zipCode: "34614", ownerName: "Public Owner", arv: 200000, mao: 110000, relasScore: 85, stage: "lead", customFields: { skiptrace_status: "queued" } }]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(LEAD_SHEET_HEADERS.join(","));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('"1 ""Oak"" St, Apt 2"');
    expect(lines[1]).toContain("Weeki Wachee");
    expect(lines[1]).toContain("queued");
  });
  it("timesheet CSV exports booked shifts grouped, lane hours, notes", () => {
    const entries = [
      { date: "2027-01-02", employee: "Bowser", task: label("Driving for Dollars"), startTime: "10:00", endTime: "13:00", hours: 3 },
      { date: "2027-01-02", employee: "Bowser", task: label("Human-call handoff + report prep", "packets 2 | Blocked: CRM down"), startTime: "17:30", endTime: "18:00", hours: 0.5 },
      { date: "2027-01-02", employee: "Human", task: "Calls", startTime: "09:00", endTime: "17:00", hours: 8 },
    ];
    const lines = timesheetCsv(entries).trim().split("\n");
    expect(lines[0]).toBe(AI_TIMESHEET_HEADERS.join(","));
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("2027-01-02,Bowser");
    expect(lines[1]).toContain("3.5");
    expect(lines[1]).toContain("Blocked: CRM down");
  });
  it("booking retry only posts unbooked lanes; note rides last pending", () => {
    const booked = bookedLaneKeys([
      { date: "2027-01-02", employee: "Bowser", task: label("Driving for Dollars") },
    ]);
    const chosen = TIMESHEET_LANES.filter((l) => ["d4d", "intake"].includes(l.key));
    const pending = lanesToBook(chosen, "Bowser", "2027-01-02", booked);
    expect(pending.map((l) => l.key)).toEqual(["intake"]);
    expect(noteLaneKey(pending)).toBe("intake"); // handoff unchecked, note preserved
    expect(lanesToBook(chosen, "bowser", "2027-01-02", new Set([...booked, "bowser|2027-01-02|intake"]))).toEqual([]);
  });
  it("pagination collects past page limit and flags truncation", async () => {
    const all = Array.from({ length: 12 }, (_, i) => i);
    const full = await collectPages(async (limit, offset) => all.slice(offset, offset + limit), 5, 100);
    expect(full.rows).toHaveLength(12); expect(full.truncated).toBe(false);
    const capped = await collectPages(async (limit, offset) => all.slice(offset, offset + limit), 5, 10);
    expect(capped.rows).toHaveLength(10); expect(capped.truncated).toBe(true);
  });
});

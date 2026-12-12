import { describe, it, expect } from "vitest";
import { computeLeadScore } from "../server/services/leadScoring/engine";

describe("lead scoring engine (RELAS)", () => {
  it("scores only the 10 RELAS factors; motivation/contact are separate", () => {
    const now = new Date("2026-01-01T12:00:00.000Z");
    const input = {
      motivationScore: 80, isAbsentee: true, yearsOwned: 12,
      distress: { probate: true }, hasPhone: true, hasEmail: false,
      nextTouchAt: "2026-01-01T11:00:00.000Z",
    } as const;
    const r1 = computeLeadScore(input, { now });
    const r2 = computeLeadScore(input, { now });
    expect(r1).toEqual(r2);
    expect(r1.score).toBe(70); // absentee 30 + years 25 + probate 15
    expect(r1.contactPoints).toBe(5);
    expect(r1.urgency).toBe(100);
    expect(r1.confidence).toBe(0.3); // absentee, years, probate = 3/10
    expect(r1.factorsKnown).toBe(3);
    expect(r1.factorsTotal).toBe(10);
    expect(r1.reasons).toEqual([
      { key: "absentee_owner", label: "Absentee owner", points: 30 },
      { key: "years_owned", label: "Long ownership (12 yrs)", points: 25 },
      { key: "probate", label: "Probate", points: 15 },
    ]);
    expect(r1.factorsJson.map((f) => f.key)).toEqual([
      "motivation_score", "absentee_owner", "years_owned", "probate",
      "has_phone", "has_email", "next_touch_at",
    ]);
  });

  it("motivation alone scores 0 RELAS points with 0 confidence", () => {
    const r = computeLeadScore({ motivationScore: 60 }, { now: new Date("2026-01-01T12:00:00.000Z") });
    expect(r.score).toBe(0);
    expect(r.urgency).toBe(25);
    expect(r.confidence).toBe(0);
    expect(r.reasons).toEqual([]);
  });

  it("derives distress from tags; absent tags are no-data, not false", () => {
    const r = computeLeadScore({ tags: ["Probate", "Vacant"] }, { now: new Date("2026-01-01T12:00:00.000Z") });
    expect(r.score).toBe(25);
    expect(r.confidence).toBe(0.2);
    expect(r.reasons).toEqual([
      { key: "probate", label: "Probate", points: 15 },
      { key: "vacancy", label: "Vacant", points: 10 },
    ]);
  });

  it("caps score at 100 and counts all 10 factors", () => {
    const r = computeLeadScore({
      isAbsentee: true, isOutOfState: true, yearsOwned: 20,
      distress: { probate: true, preForeclosure: true, taxDelinquent: true, vacancy: true, highEquity: true, codeViolations: true, distressedSale: true },
    });
    expect(r.score).toBe(100);
    expect(r.confidence).toBe(1);
    expect(r.factorsKnown).toBe(10);
  });

  it("known-false factors count toward confidence but add no points", () => {
    const r = computeLeadScore({ isAbsentee: false, isOutOfState: false, yearsOwned: 1 });
    expect(r.score).toBe(0);
    expect(r.confidence).toBe(0.3);
    expect(r.reasons).toEqual([]);
  });
});

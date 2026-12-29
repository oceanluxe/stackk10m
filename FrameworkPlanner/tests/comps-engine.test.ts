import { describe, it, expect } from "vitest";
import {
  estimateArv, adjustComp, computeFeeRoom, oddPreciseOffer,
  parseManualCompText, validateCompEntry, findDuplicateComps,
  calculationIdFor, buildCalculationLog,
} from "../shared/comps-engine";
import { computeArvFromComps, underwritingSchemaV1 } from "../shared/underwriting";
import { estimateArvFromPropertyRows, subjectFromPropertyRow } from "../server/services/comps/provider";
import { opportunityOfferMath } from "../server/services/deals/deal-math";

const NOW = new Date("2026-12-27T12:00:00.000Z");

// Tier-1 fixture (Dec 2 2026 research): 1022 S Lee Ave, Orlando —
// 3bd/1ba, 1,008 sqft, built 1926. Comps are the documented same-street sales.
const subject = { sqft: 1008, beds: 3, baths: 1, yearBuilt: 1926 };
const leeComps = [
  { id: "c1", address: "1018 S Lee Ave", soldPrice: 170000, sqft: 1076, beds: 3, baths: 1, soldDate: "2026-05-21", distanceMi: 0.05, included: true, primary: false },
  { id: "c2", address: "1030 S Lee Ave", soldPrice: 159900, sqft: 999, beds: 3, baths: 1, soldDate: "2026-04-21", distanceMi: 0.06, included: true, primary: false },
  { id: "c3", address: "1113 S Lee Ave", soldPrice: 240000, sqft: 1437, beds: 4, baths: 2, soldDate: "2026-09-10", distanceMi: 0.2, included: true, primary: false },
];

describe("comps engine: adjustment math", () => {
  it("adjusts a larger, newer comp down toward the subject", () => {
    const r = adjustComp(subject, { ...leeComps[2], yearBuilt: 1960 }, { now: NOW });
    if ("excluded" in r) throw new Error("unexpected exclusion");
    expect(r.adjustments.sqft!).toBeLessThan(0); // comp bigger than subject
    expect(r.adjustments.beds!).toBeLessThan(0);
    expect(r.adjustments.baths!).toBeLessThan(0);
    expect(r.adjustments.age!).toBeLessThan(0); // comp newer = superior
    expect(r.adjustedPrice).toBeLessThan(r.basePrice);
    expect(r.weight).toBeGreaterThan(0);
  });

  it("unknown fields are no-data: null adjustment + listed unknown, never $0-invented", () => {
    const r = adjustComp({ sqft: null, beds: null, baths: null, yearBuilt: null },
      { id: "x", address: "1 Main St", soldPrice: 200000 }, { now: NOW });
    if ("excluded" in r) throw new Error("unexpected exclusion");
    expect(r.adjustments.sqft).toBeNull();
    expect(r.adjustments.beds).toBeNull();
    expect(r.unknowns.join(" ")).toContain("no-data");
    expect(r.adjustedPrice).toBe(200000);
  });

  it("active listings are haircut and down-weighted vs the same sold comp", () => {
    const sold = adjustComp(subject, leeComps[0], { now: NOW });
    const active = adjustComp(subject, { ...leeComps[0], status: "active", listPrice: 170000, soldPrice: null, soldDate: null }, { now: NOW });
    if ("excluded" in sold || "excluded" in active) throw new Error("unexpected exclusion");
    expect(active.basePrice).toBeLessThan(sold.basePrice);
    expect(active.weight).toBeLessThan(sold.weight);
    expect(active.warnings.join(" ")).toContain("haircut");
  });

  it("nearer + more recent comps outweigh far + old ones", () => {
    const near = adjustComp(subject, leeComps[0], { now: NOW });
    const farOld = adjustComp(subject, { ...leeComps[0], distanceMi: 3, soldDate: "2024-01-01" }, { now: NOW });
    if ("excluded" in near || "excluded" in farOld) throw new Error("unexpected exclusion");
    expect(near.weight).toBeGreaterThan(farOld.weight);
  });
});

describe("comps engine: weighted ARV EST + confidence", () => {
  it("Tier-1 S Lee fixture: plausible EST range, labeled, with calculation ID", () => {
    const est = estimateArv(subject, leeComps, { now: NOW });
    expect(est.label).toBe("EST");
    expect(est.value).not.toBeNull();
    expect(est.value!).toBeGreaterThan(150000);
    expect(est.value!).toBeLessThan(230000);
    expect(est.low!).toBeLessThan(est.value!);
    expect(est.high!).toBeGreaterThan(est.value!);
    expect(est.usedCount).toBe(3);
    expect(est.confidence).toBeGreaterThan(35);
    expect(est.calculationId).toMatch(/^calc_[0-9a-f]{16}$/);
    // Deterministic: same inputs => same ID and value.
    const again = estimateArv(subject, leeComps, { now: NOW });
    expect(again.calculationId).toBe(est.calculationId);
    expect(again.value).toBe(est.value);
  });

  it("no comps = no-data (null), not $0", () => {
    const est = estimateArv(subject, [], { now: NOW });
    expect(est.value).toBeNull();
    expect(est.confidenceGrade).toBe("no_data");
    expect(est.basis).toContain("no-data");
  });

  it("one comp caps confidence and widens the range", () => {
    const est = estimateArv(subject, [leeComps[0]], { now: NOW });
    expect(est.confidence).toBeLessThanOrEqual(45);
    expect((est.high! - est.low!) / est.value!).toBeGreaterThan(0.2);
  });

  it("flags a MAD outlier and excludes it from the ARV but keeps it visible", () => {
    const comps = [
      ...leeComps,
      { id: "c4", address: "806 Citrus St", soldPrice: 255000, sqft: 697, beds: 2, baths: 1, soldDate: "2026-09-30", distanceMi: 0.4, included: true, primary: false },
      { id: "c5", address: "1026 S Lee Ave", soldPrice: 165000, sqft: 1020, beds: 3, baths: 1, soldDate: "2026-06-15", distanceMi: 0.07, included: true, primary: false },
    ];
    const est = estimateArv(subject, comps, { now: NOW });
    const citrus = est.comps.find((c) => c.id === "c4")!;
    expect(citrus.outlier).toBe(true);
    expect(citrus.usedInArv).toBe(false);
    expect(est.usedCount).toBe(4);
  });

  it("primary comps drive ARV; excluded comps are listed with reasons", () => {
    const est = estimateArv(subject, [
      { ...leeComps[0], primary: true },
      { ...leeComps[1], included: false },
      leeComps[2],
    ], { now: NOW });
    expect(est.usedCount).toBe(1);
    expect(est.excluded.map((e) => e.reason).join(" ")).toContain("excluded");
    expect(est.excluded.map((e) => e.reason).join(" ")).toContain("primary");
  });

  it("computeArvFromComps (underwriting) delegates and old saved comps still parse", () => {
    const r = computeArvFromComps({
      subjectSqft: 1008, subjectBeds: 3, subjectBaths: 1, subjectYearBuilt: 1926,
      comps: leeComps.map((c) => ({ ...c, url: null, domDays: null, createdAt: NOW.toISOString() })) as any,
      now: NOW,
    });
    expect(r.value).toBeGreaterThan(150000);
    expect(r.estimate.label).toBe("EST");
    const legacy = underwritingSchemaV1.parse({
      version: 1, updatedAt: NOW.toISOString(),
      comps: [{ id: "old", address: "1 Main St", soldPrice: 100000, createdAt: NOW.toISOString() }],
    });
    expect(legacy.comps[0].soldPrice).toBe(100000);
  });

  it("DB property rows adapter: snake_case rows -> EST + fee room", () => {
    const { estimate, feeRoom } = estimateArvFromPropertyRows(
      subjectFromPropertyRow({ sqft: 1008, beds: 3, baths: 1, year_built: 1926 }),
      leeComps.map((c) => ({
        id: c.id, address: c.address, sold_price: String(c.soldPrice), sqft: c.sqft,
        beds: c.beds, baths: c.baths, sold_date: c.soldDate, distanceMiles: c.distanceMi,
      })),
      { now: NOW, repairs: 60000, assignmentFee: 10000, listPrice: 120000 },
    );
    expect(estimate.value).toBeGreaterThan(150000);
    expect(feeRoom.mao).not.toBeNull();
    expect(feeRoom.oddPreciseOffer!).toBeLessThanOrEqual(feeRoom.mao!);
  });
});

describe("fee room / MAO / odd-precise offer", () => {
  it("MAO = ARV*0.70 - repairs - fee; conservative MAO at ARV low", () => {
    const fr = computeFeeRoom({ arv: 200000, arvLow: 180000, repairs: 50000, assignmentFee: 10000, listPrice: 150000 });
    expect(fr.mao).toBe(80000);
    expect(fr.maoAtArvLow).toBe(66000);
    expect(fr.offerBand).toEqual({ pct50: 75000, pct60: 90000, pct70: 105000 });
    expect(fr.feeRoomAtAnchor).toBe(0); // ceiling 90000 - 60% of list 90000
    expect(fr.feeFitsAtAnchor).toBe(false);
  });

  it("unknown repairs/fee = null MAO with unknowns, never invented", () => {
    const fr = computeFeeRoom({ arv: 200000, repairs: null, assignmentFee: null });
    expect(fr.mao).toBeNull();
    expect(fr.oddPreciseOffer).toBeNull();
    expect(fr.unknowns.join(" ")).toContain("no-data");
    expect(fr.verdict).toContain("no-data");
  });

  it("list below the $80k floor is flagged", () => {
    const fr = computeFeeRoom({ arv: 120000, repairs: 20000, assignmentFee: 10000, listPrice: 70000 });
    expect(fr.listBelowFloor).toBe(true);
    expect(fr.verdict).toContain("floor");
  });

  it("odd-precise offer: at/below MAO, non-round, deterministic", () => {
    const a = oddPreciseOffer(101632.63, "calc_test");
    expect(a).not.toBeNull();
    expect(a!).toBeLessThanOrEqual(101632.63);
    expect(a! % 1).not.toBe(0);
    expect(oddPreciseOffer(101632.63, "calc_test")).toBe(a);
    const round = oddPreciseOffer(100000, "calc_test");
    expect(round!).toBeLessThan(100000);
    expect(round! % 1000).not.toBe(0);
    expect(oddPreciseOffer(0, "x")).toBeNull();
    expect(oddPreciseOffer(null, "x")).toBeNull();
  });

  it("calculation log is loggable and cites the ID", () => {
    const id = calculationIdFor("fee-room", { arv: 200000 });
    const log = buildCalculationLog({ kind: "fee-room", calculationId: id, computedAt: NOW.toISOString(), inputs: { arv: 200000 }, result: { mao: 80000 } });
    expect(log.calculationId).toBe(id);
    expect(log.label).toBe("EST");
    const { feeRoom, log: offerLog } = opportunityOfferMath(
      { arv: "200000", repairCost: "50000", assignmentFee: "10000", askingPrice: "150000" },
      NOW.toISOString(),
    );
    expect(feeRoom.mao).toBe(80000);
    expect(offerLog.calculationId).toBe(feeRoom.calculationId);
  });
});

describe("manual comp entry", () => {
  it("parses a pasted comp line (price/beds/baths/sqft/date/distance/year)", () => {
    const p = parseManualCompText(
      "1018 S Lee Ave\nSold $170,000 on 05/21/2026 · 3 bd · 1 ba · 1,076 sqft · built 1948 · 0.4 mi away",
    );
    expect(p.address).toContain("1018 S Lee Ave");
    expect(p.soldPrice).toBe(170000);
    expect(p.beds).toBe(3);
    expect(p.baths).toBe(1);
    expect(p.sqft).toBe(1076);
    expect(p.yearBuilt).toBe(1948);
    expect(p.soldDate).toBe("2026-05-21");
    expect(p.distanceMi).toBe(0.4);
    expect(p.status).toBe("sold");
  });

  it("parses active list price + DOM", () => {
    const p = parseManualCompText("For sale: listed $215k, 87 days on market, 3 bed 2 bath 1450 sq ft");
    expect(p.status).toBe("active");
    expect(p.listPrice).toBe(215000);
    expect(p.domDays).toBe(87);
  });

  it("validation: errors block, missing fields warn as confidence costs", () => {
    const bad = validateCompEntry({ address: "", soldPrice: null }, NOW);
    expect(bad.errors.length).toBeGreaterThan(0);
    const thin = validateCompEntry({ address: "1 Main St", soldPrice: 200000 }, NOW);
    expect(thin.errors).toEqual([]);
    expect(thin.warnings.join(" ")).toContain("no-data");
    const future = validateCompEntry({ address: "1 Main St", soldPrice: 200000, soldDate: "2027-01-01" }, NOW);
    expect(future.errors.join(" ")).toContain("future");
  });

  it("finds duplicate comps by address and by price+sqft", () => {
    const pairs = findDuplicateComps([
      { address: "1018 S Lee Ave", soldPrice: 170000, sqft: 1076 },
      { address: "1018 s lee ave", soldPrice: 171000, sqft: 1076 },
      { address: "1030 S Lee Ave", soldPrice: 159900, sqft: 999 },
      { address: "999 Other St", soldPrice: 159900, sqft: 999 },
    ]);
    expect(pairs).toContainEqual([0, 1]);
    expect(pairs).toContainEqual([2, 3]);
  });
});

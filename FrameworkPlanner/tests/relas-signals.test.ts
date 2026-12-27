import { describe, it, expect } from "vitest";
import { staleListingSignal, equitySignal, stackingSignal, contactabilitySignal } from "../shared/relas-signals";
import { computeLeadScore } from "../server/services/leadScoring/engine";
import { computeRelas, deriveRelasInput } from "../server/services/leadScoring/derive";

const NOW = new Date("2026-12-27T12:00:00.000Z");

describe("stale-listing DOM tiers (Video 2)", () => {
  it("tiers at 60/90/100/180 with milestones", () => {
    expect(staleListingSignal({ domDays: 20 })).toMatchObject({ tier: "fresh", points: 0, nextMilestoneDays: 60 });
    expect(staleListingSignal({ domDays: 65 })).toMatchObject({ tier: "stale_60", points: 6, nextMilestoneDays: 90 });
    expect(staleListingSignal({ domDays: 95 }).tier).toBe("stale_90");
    expect(staleListingSignal({ domDays: 120 }).tier).toBe("stale_100");
    expect(staleListingSignal({ domDays: 200 })).toMatchObject({ tier: "stale_180", nextMilestoneDays: null });
  });

  it("price cuts, no photos, FSBO 100+, relist stack but cap at 18", () => {
    const s = staleListingSignal({ domDays: 210, priceCutCount: 3, photoCount: 0, isFsbo: true, relistedAfterFallThrough: true });
    expect(s.points).toBe(18);
    expect(s.reasons.map((r) => r.key)).toContain("price_cuts");
    expect(s.reasons.map((r) => r.key)).toContain("no_photos");
  });

  it("DOM no-data is unknown, not fresh", () => {
    const s = staleListingSignal({});
    expect(s.tier).toBeNull();
    expect(s.points).toBe(0);
    expect(s.unknowns.join(" ")).toContain("no-data");
  });
});

describe("equity tiers (Video 4)", () => {
  it("30-49% equity earns signal points; >=50% does not double-count core factor", () => {
    expect(equitySignal({ equityPercent: 35 })).toMatchObject({ tier: "can_accept_low_cash", points: 4, canAcceptLowCash: true });
    expect(equitySignal({ equityPercent: 45 }).points).toBe(6);
    expect(equitySignal({ equityPercent: 65 })).toMatchObject({ tier: "high", points: 0 });
    expect(equitySignal({ equityPercent: 98 }).tier).toBe("free_and_clear");
  });

  it("thin equity warns; LTV and balance derive equity; unknown is no-data", () => {
    expect(equitySignal({ equityPercent: 10 }).warnings.join(" ")).toContain("cannot accept");
    expect(equitySignal({ ltvPercent: 60 }).equityPct).toBe(40);
    const derived = equitySignal({ estimatedValue: 200000, mortgageBalance: 120000 });
    expect(derived.equityPct).toBe(40);
    expect(derived.equityDollarsEst).toBe(80000);
    expect(equitySignal({}).tier).toBeNull();
  });
});

describe("stacking + contactability", () => {
  it("stacking pays for the combination only", () => {
    expect(stackingSignal({ vacant: true }).points).toBe(0);
    expect(stackingSignal({ vacant: true, probate: true }).points).toBe(2);
    expect(stackingSignal({ vacant: true, probate: true, stale_listing: true, equity_room: true }).points).toBe(6);
    expect(stackingSignal({ vacant: null, probate: false }).stackCount).toBe(0);
  });

  it("contactability: suppressed blocks, scored beats present-only, no-data is null", () => {
    expect(contactabilitySignal({ hasPhone: true, suppressed: true }).tier).toBe("blocked");
    expect(contactabilitySignal({}).score).toBeNull();
    const scored = contactabilitySignal({ hasPhone: true, hasEmail: true, bestPhoneConfidence: 90, bestEmailConfidence: 80 });
    const presentOnly = contactabilitySignal({ hasPhone: true, hasEmail: true });
    expect(scored.score!).toBeGreaterThan(presentOnly.score!);
    expect(scored.tier).toBe("strong");
  });
});

describe("RELAS integration: core score comparable, signals beside it", () => {
  it("DOM + equity + stacking raise effectiveScore, not core score/confidence", () => {
    const base = computeLeadScore({ isAbsentee: true, yearsOwned: 22 }, { now: NOW });
    const withSignals = computeLeadScore({
      isAbsentee: true, yearsOwned: 22,
      domDays: 120, priceCutCount: 2, equityPercent: 38,
      distress: { vacancy: true },
    }, { now: NOW });
    expect(base.score).toBe(55);
    expect(withSignals.score).toBe(55 + 10); // vacancy is a core factor
    expect(withSignals.signalPoints).toBeGreaterThan(0);
    expect(withSignals.effectiveScore).toBeGreaterThan(withSignals.score);
    expect(withSignals.signalReasons.map((r) => r.key)).toContain("stale_listing");
    expect(withSignals.signalReasons.map((r) => r.key)).toContain("equity_room");
    expect(withSignals.signalReasons.map((r) => r.key)).toContain("stacked_distress");
  });

  it("derive reads DOM/equity from customFields and suppression from flags", () => {
    const { input } = deriveRelasInput({
      address: "1022 S Lee Ave", state: "FL", ownerName: "KOI KIM N",
      customFields: { daysOnMarket: 95, equityPercent: 42, priceCuts: 1 },
      doNotText: true, ownerPhone: "407-867-5309",
    }, NOW);
    expect(input.domDays).toBe(95);
    expect(input.equityPercent).toBe(42);
    expect(input.suppressed).toBe(true);
    const r = computeRelas({
      address: "1022 S Lee Ave", state: "FL", ownerName: "KOI KIM N",
      mailingAddress: "221 College Park Dr", mailingState: "FL",
      lastSaleDate: "2004-06-29",
      customFields: { daysOnMarket: 95, equityPercent: 42 },
      doNotText: true, ownerPhone: "407-867-5309",
    }, NOW);
    expect(r.score).toBe(55); // core unchanged (absentee + 22yrs; equity 42 < 50 core threshold)
    expect(r.effectiveScore!).toBeGreaterThan(55);
    expect(r.contactability.tier).toBe("blocked");
    expect(r.staleListing.tier).toBe("stale_90");
    expect(r.equity.tier).toBe("can_accept_low_cash");
  });

  it("signal-only record (DOM known, core factors unknown) still scores", () => {
    const r = computeRelas({ address: "1 Main St", state: "FL", customFields: { domDays: 130 } }, NOW);
    expect(r.effectiveScore).toBeGreaterThan(0);
  });
});

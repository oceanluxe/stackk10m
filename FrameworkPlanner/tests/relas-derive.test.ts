import { describe, it, expect } from "vitest";
import { computeRelas, deriveRelasInput, relasPatch } from "../server/services/leadScoring/derive";

// Prototype acceptance cases, Dec 12, 2026 (relas-prototype.js).
// Fixed "now" so years-owned is deterministic.
const NOW = new Date("2026-12-12T12:00:00.000Z");

describe("RELAS derive + acceptance cases", () => {
  it("O-57 Kim Koi = 55 (absentee +30, 22 yrs +25), confidence 0.3", () => {
    const r = computeRelas({
      propertyAddress: "1022 S Lee Ave, Orlando, FL 32805", propertyState: "FL",
      mailingAddress: "221 College Park Dr, Daytona Beach, FL 32114", mailingState: "FL",
      lastSaleDate: "2004-06-29",
      // vacancy/phone/equity UNVERIFIED -> omitted = no data
    }, NOW);
    expect(r.score).toBe(55);
    expect(r.confidence).toBe(0.3);
    expect(r.reasons).toEqual([
      { key: "absentee_owner", label: "Absentee owner", points: 30 },
      { key: "years_owned", label: "Long ownership (22 yrs)", points: 25 },
    ]);
  });

  it("O-141 Jones = 25 (25 yrs, not absentee)", () => {
    const r = computeRelas({
      propertyAddress: "746 W Livingston St, Orlando, FL 32805", propertyState: "FL",
      mailingAddress: "746 W Livingston St, Orlando, FL 32805", mailingState: "FL",
      lastSaleDate: "2001-01-08",
    }, NOW);
    expect(r.score).toBe(25);
    expect(r.confidence).toBe(0.3);
  });

  it("O-49 Banks = 5 (4 yrs, not absentee, not vacant)", () => {
    const r = computeRelas({
      propertyAddress: "901 Columbia St, Orlando, FL 32805", propertyState: "FL",
      mailingAddress: "901 Columbia St, Orlando, FL 32805", mailingState: "FL",
      lastSaleDate: "2022-11-22", vacancy: false,
    }, NOW);
    expect(r.score).toBe(5);
    expect(r.confidence).toBe(0.4);
  });

  it("O-51 City of Orlando = excluded, score null", () => {
    const r = computeRelas({
      propertyAddress: "430 S Terry Ave, Orlando, FL 32805", propertyState: "FL",
      mailingAddress: "400 S Orange Ave, Orlando, FL 32801", mailingState: "FL",
      lastSaleDate: "2004-08-17", ownerType: "municipal",
    }, NOW);
    expect(r.score).toBeNull();
    expect(r.excluded).toContain("municipal");
    // Also detected from owner name alone, no ownerType field in schema.
    const byName = computeRelas({ ownerName: "CITY OF ORLANDO", address: "430 S Terry Ave", state: "FL" }, NOW);
    expect(byName.score).toBeNull();
    expect(byName.excluded).toContain("municipal");
  });

  it("unknown everything = null score, empty patch (preserve existing)", () => {
    const record = { address: "1 Main St", city: "Orlando", state: "FL", zipCode: "32805", ownerName: "Jane Smith" };
    const r = computeRelas(record, NOW);
    expect(r.score).toBeNull();
    expect(r.factorsKnown).toBe(0);
    expect(relasPatch(record, NOW)).toEqual({});
  });

  it("derives from existing schema fields: ownerOccupied, occupancy, tags", () => {
    const { input } = deriveRelasInput({
      address: "1 Main St", state: "FL", ownerName: "Jane Smith",
      ownerOccupied: false, occupancy: "Absentee / Vacant",
      tags: ["probate"], ownerPhone: "555-0100", ownerEmail: null,
    }, NOW);
    expect(input.isAbsentee).toBe(true);
    expect(input.distress?.vacancy).toBe(true);
    expect(input.distress?.probate).toBe(true);
    expect(input.hasPhone).toBe(true);
    expect(input.hasEmail).toBe(false);
  });

  it("does not use soldDate as acquisition date, nor relasScore as motivation", () => {
    const { input } = deriveRelasInput({
      address: "1 Main St", state: "FL", soldDate: "2001-01-08", relasScore: 92,
    }, NOW);
    expect(input.yearsOwned).toBeNull();
    expect(input.motivationScore).toBeNull();
  });

  it("street-line comparison: same house with/without city is not absentee", () => {
    const { input } = deriveRelasInput({
      address: "1022 S Lee Ave", state: "FL",
      mailingAddress: "1022 S Lee Ave, Orlando, FL 32805",
    }, NOW);
    expect(input.isAbsentee).toBe(false);
    expect(input.isOutOfState).toBe(false);
  });
});

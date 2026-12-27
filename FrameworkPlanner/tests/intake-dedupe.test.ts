import { describe, expect, it } from "vitest";
import {
  findDuplicate, findDuplicateGroups, identityKeys, matchIdentity,
  mergeRecordFields, normalizePhoneKey, normalizeStreet, propertyIdentityKey,
  scrubReport,
} from "../server/services/intake/dedupe";
import { computeLeadDedupeKey, computeOpportunityDedupeKey } from "../server/crm/import-export";
import { computeMao, opportunityFinancialPatch, pipelineValue } from "../server/services/deals/deal-math";
import { computeDealMath, underwritingAssumptionsSchema } from "../shared/underwriting";
import { boardColumnsForProgram, normalizeStage, parseWizardImportCsv, seedProgram } from "../shared/programs";

const base = { address: "123 Main St", city: "Tampa", state: "FL", zipCode: "33602", ownerName: "Jane Smith" };

describe("canonical identity keys", () => {
  it("address variants collapse to one key (suffix, punctuation, ZIP+4, case)", () => {
    const k = propertyIdentityKey(base);
    expect(propertyIdentityKey({ ...base, address: "123 MAIN Street.", zipCode: "33602-1234", state: "Florida" })).toBe(k);
    expect(propertyIdentityKey({ ...base, address: "123 Main St ", ownerName: "Someone Else" })).toBe(k);
    expect(computeLeadDedupeKey(base as any)).toBe(k);
    expect(computeOpportunityDedupeKey({ ...base, apn: "01-23" } as any)).toBe(k);
  });
  it("directionals and units normalize; different unit is a different property", () => {
    expect(normalizeStreet("456 N. Oak Ave, Apt 4B")).toBe("456 north oak avenue unit 4b");
    expect(propertyIdentityKey({ ...base, address: "123 Main St Apt 2" }))
      .not.toBe(propertyIdentityKey({ ...base, address: "123 Main St Apt 3" }));
    expect(propertyIdentityKey({ ...base, address: "123 Main St #2" }))
      .toBe(propertyIdentityKey({ ...base, address: "123 Main Street, Unit 2" }));
  });
  it("program scopes identity (create-tagging): same house, two programs, two keys", () => {
    expect(propertyIdentityKey({ ...base, programSlug: "wholesaling" }))
      .not.toBe(propertyIdentityKey({ ...base, programSlug: "home-build" }));
    expect(matchIdentity(base, { ...base, programSlug: "home-build" })).toBeNull();
  });
  it("phone/email normalize; phone alone is never identity", () => {
    expect(normalizePhoneKey("+1 (407) 555-0134")).toBe("4075550134");
    expect(normalizePhoneKey("555-0134")).toBe("");
    const a = { ...base, ownerPhone: "407-555-0134" };
    const otherHouse = { address: "999 Elm Rd", city: "Tampa", state: "FL", zipCode: "33602", ownerPhone: "(407) 555-0134" };
    expect(matchIdentity(a, otherHouse)).toBeNull();
  });
  it("soft match: same phone + house number + ZIP catches street-name typo", () => {
    const a = { ...base, ownerPhone: "4075550134" };
    const typo = { ...base, address: "123 Mian St", ownerPhone: "+1 407 555 0134" };
    expect(matchIdentity(a, typo)).toBe("soft");
  });
  it("parcel match ignores APN punctuation; county mismatch blocks it", () => {
    const a = { ...base, apn: "12-34-56-789" };
    const b = { ...base, address: "123 Main Street", apn: "123456789" };
    expect(matchIdentity(a, b)).toBe("address");
    const c = { address: "1 Other Way", city: "Tampa", state: "FL", zipCode: "33603", apn: "123456789", county: "Hillsborough" };
    const d = { ...c, address: "2 Elsewhere Blvd", county: "Pinellas" };
    expect(matchIdentity(c, d)).toBeNull();
    expect(matchIdentity(c, { ...d, county: "Hillsborough" })).toBe("parcel");
  });
});

describe("findDuplicate against legacy rows", () => {
  const fakeExec = (rows: any[]) => ({ execute: async () => ({ rows }) });
  it("finds a legacy row with null dedupe_key by candidate identity", async () => {
    const legacy = { id: 7, address: "123 Main Street", city: "Tampa", state: "FL", zip_code: "33602", program_slug: "wholesaling", dedupe_key: null, owner_name: "J Smith" };
    const found = await findDuplicate(fakeExec([legacy]) as any, "leads", base);
    expect(found?.row.id).toBe(7);
    expect(found?.matchType).toBe("address");
  });
  it("excludeId skips self (PATCH collision check)", async () => {
    const self = { id: 7, address: "123 Main St", city: "Tampa", state: "FL", zip_code: "33602", program_slug: "wholesaling" };
    expect(await findDuplicate(fakeExec([self]) as any, "leads", base, { excludeId: 7 })).toBeNull();
  });
  it("concurrent-ish: two identical creates resolve to the same identity key", () => {
    // The partial unique index (0085) makes the second insert lose; both
    // requests compute the identical key, so the loser merges into the winner.
    const k1 = propertyIdentityKey(base);
    const k2 = propertyIdentityKey({ ...base, address: "123 MAIN STREET" });
    expect(k1).toBe(k2);
    expect(identityKeys(base).address).toBe(k1);
  });
});

describe("merge semantics", () => {
  it("fills blanks, appends notes once, ORs do-not-contact, keeps advanced status", () => {
    const existing = { ...base, ownerPhone: null, notes: "Called once", status: "negotiation", doNotCall: true, tags: ["a"] };
    const incoming = { ...base, ownerPhone: "4075550134", notes: "Wants cash", status: "new", doNotCall: false, tags: ["b"] };
    const patch = mergeRecordFields(existing, incoming, "lead");
    expect(patch.ownerPhone).toBe("4075550134");
    expect(patch.notes).toContain("Called once");
    expect(patch.notes).toContain("Wants cash");
    expect(patch.doNotCall).toBeUndefined(); // never cleared
    expect(patch.status).toBeUndefined(); // negotiation kept over new
    expect(patch.tags).toEqual(["a", "b"]);
    expect(patch.dedupeKey).toBe(propertyIdentityKey(base));
  });
  it("revives archived/dead on fresh intake", () => {
    const patch = mergeRecordFields(
      { ...base, status: "dead", archivedAt: new Date() },
      { ...base, status: "new" }, "lead");
    expect(patch.archivedAt).toBeNull();
    expect(patch.status).toBe("new");
  });
  it("duplicate groups + scrub counts", () => {
    const rows = [
      { id: 1, ...base }, { id: 2, ...base, address: "123 Main Street" },
      { id: 3, address: "9 Elm Rd", city: "Tampa", state: "FL", zipCode: "33602" },
    ];
    const g = findDuplicateGroups(rows as any);
    expect(g.groupCount).toBe(1);
    expect(g.groups[0].keepId).toBe(1);
    expect(g.duplicateCount).toBe(1);
    const scrub = scrubReport([base, { ...base, address: "123 Main Street" }, rows[2]], [{ ...base }]);
    expect(scrub).toMatchObject({ totalRows: 3, duplicateWithinFile: 1, duplicateExisting: 1, netNew: 1 });
  });
});

describe("wizard import validation", () => {
  it("rejects rows without city/state/ZIP instead of fabricating FL 00000", () => {
    const csv = "address,city,state,zip,owner\n123 Main St,,, ,Jane\n9 Elm Rd,Tampa,FL,33602,Joe";
    const parsed = parseWizardImportCsv(csv);
    expect(parsed.accepted).toHaveLength(1);
    expect(parsed.rejected).toHaveLength(1);
    expect(parsed.rejected[0].reason).toMatch(/city|state|ZIP/);
  });
});

describe("wholesaling kinks: stages, calculator, scripts structure", () => {
  it("stage aliases fold to one vocabulary; board has no split columns", () => {
    expect(normalizeStage("disposition")).toBe("in_disposition");
    const cols = boardColumnsForProgram(seedProgram("wholesaling")!.pipelineStages, ["disposition", "in_disposition", "sold"]);
    const values = cols.map((c) => c.value);
    expect(values.filter((v) => v === "in_disposition")).toHaveLength(1);
    expect(values).toContain("qualified");
    expect(values).toContain("closed_paid");
    expect(values).toContain("sold"); // legacy present stage appended, no orphan card
  });
  it("calculator never quotes a negative offer or an offer above ARV", () => {
    const assumptions = underwritingAssumptionsSchema.parse({});
    const noArv = computeDealMath({ arv: 0, repairs: 0, assumptions, targetDiscountPct: 30 });
    expect(noArv.mao).toBe(0);
    expect(noArv.offerMax).toBe(0);
    expect(noArv.meetsCriteria).toBe(false);
    const underwater = computeDealMath({ arv: 100000, repairs: 90000, assumptions, targetDiscountPct: 30 });
    expect(underwater.mao).toBeGreaterThanOrEqual(0);
    expect(underwater.offerMin).toBeGreaterThanOrEqual(0);
    expect(underwater.offerMax).toBeLessThanOrEqual(100000);
    expect(underwater.meetsCriteria).toBe(false);
  });
  it("persisted MAO floors at 0, manual MAO survives missing inputs, pipeline value never negative", () => {
    expect(computeMao(100000, 90000, 10000)).toBe(0);
    expect(opportunityFinancialPatch({ mao: "50000" })).not.toHaveProperty("mao");
    expect(pipelineValue([{ mao: "-5000", stage: "lead" }, { mao: "70000", stage: "lead" }])).toBe(70000);
  });
  it("wholesaling scripts exist and stay DRAFT-marked", () => {
    const scripts = seedProgram("wholesaling")!.scripts;
    expect(scripts.length).toBeGreaterThanOrEqual(6);
    for (const s of scripts) {
      expect(s.label).toMatch(/DRAFT/);
      expect(s.body).toMatch(/^DRAFT:/);
    }
  });
});

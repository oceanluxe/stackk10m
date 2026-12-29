import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import {
  mapPropertyToOpportunityAsset, opportunityAssetToLegacyShape, planOpportunityAssetBackfill,
  universalOpportunitiesEnabled, validateAssetInput, validateOpportunityInput,
} from "../shared/opportunity-asset";
import { moduleEnabledForProgram, scopeByProgram, seedProgram } from "../shared/programs";

// Fixture equivalents of the live spot-check records (OCPA-verified facts).
const O57 = { id: 57, address: "1022 S Lee Ave", city: "Orlando", state: "FL", zipCode: "32805",
  beds: 3, baths: "1.0", sqft: 1008, yearBuilt: 1926, stage: "lead", opportunityStatus: "active",
  programSlug: "wholesaling", ownerName: "KOI KIM N", ownerMailingAddress: "221 College Park Dr",
  ownerMailingCity: "Daytona Beach", askingPrice: null, assignmentFee: "10000.00",
  arv: null, mao: "80000.00", relasScore: 55, relasConfidence: "0.30", sourceLeadId: null };
const O49 = { id: 49, address: "901 Columbia St", city: "Orlando", state: "FL", zipCode: "32805",
  beds: 2, baths: "1.0", sqft: 1076, yearBuilt: 1953, stage: "lead", programSlug: "wholesaling",
  ownerName: "BANKS EDDIE L", mao: "94000.00", relasScore: 5 };
const O141 = { id: 141, address: "746 W Livingston St", city: "Orlando", state: "FL", zipCode: "32805",
  beds: 2, baths: "1.0", sqft: 1184, yearBuilt: 1927, stage: "lead", programSlug: "wholesaling",
  ownerName: "JONES OLIVER", relasScore: 25 };

describe("Phase B Opportunity/Asset split", () => {
  it("maps legacy property: deal fields to opportunity, house fields to asset", () => {
    const { opportunity, asset } = mapPropertyToOpportunityAsset(O57 as any);
    expect(opportunity.legacyPropertyId).toBe(57);
    expect(opportunity.programSlug).toBe("wholesaling");
    expect(opportunity.stage).toBe("lead"); // stage keys preserved
    expect(opportunity.status).toBe("active");
    expect(opportunity.feeUsd).toBe("10000.00");
    expect(opportunity.score).toBe(55);
    expect(opportunity.financials.mao).toBe("80000.00"); // financials single-source on opportunity
    expect(asset.type).toBe("property");
    expect(asset.label).toContain("1022 S Lee Ave");
    expect(asset.attributes.beds).toBe(3);
    expect(asset.attributes.sqft).toBe(1008);
    expect(asset.attributes.yearBuilt).toBe(1926);
    expect(asset.attributes.ownerName).toBe("KOI KIM N");
    expect((asset.attributes as any).mao).toBeUndefined();
    // unknown stays no-data, never invented
    expect(opportunity.valueUsd).toBeNull();
    expect(opportunity.leadId).toBeNull();
  });
  it("closed_paid stage maps to closed_paid status (closed = paid)", () => {
    const { opportunity } = mapPropertyToOpportunityAsset({ ...O49, stage: "closed_paid" } as any);
    expect(opportunity.status).toBe("closed_paid");
    const v = validateOpportunityInput({ title: "Deal", stage: "closed_paid" }, seedProgram("wholesaling")!.pipelineStages);
    expect(v.ok && v.value.status).toBe("closed_paid");
    expect(validateOpportunityInput({ title: "Deal", stage: "bogus" }, ["lead"]).ok).toBe(false);
    expect(validateAssetInput({ label: "iPhone 13", type: "device" }).ok).toBe(true);
    expect(validateAssetInput({ label: "X", type: "bogus" }).ok).toBe(false);
  });
  it("backfill dry-run reconciles counts and is idempotent", () => {
    const rows = [O57, O49, O141] as any[];
    const plan = planOpportunityAssetBackfill(rows);
    expect(plan.dryRun).toBe(true);
    expect(plan.sourceCount).toBe(3);
    expect(plan.toCreate).toBe(3);
    expect(plan.byProgram).toEqual({ wholesaling: 3 });
    expect(plan.reconciliation.sourceEqualsMigratedPlusToCreate).toBe(true);
    // re-run after migration: nothing new to create
    const rerun = planOpportunityAssetBackfill(rows, [57, 49, 141]);
    expect(rerun.toCreate).toBe(0);
    expect(rerun.alreadyMigrated).toBe(3);
    expect(rerun.reconciliation.sourceEqualsMigratedPlusToCreate).toBe(true);
    // duplicates in source are reported, not double-created
    const dup = planOpportunityAssetBackfill([O57, O57] as any[]);
    expect(dup.toCreate).toBe(1);
    expect(dup.reconciliation.duplicateLegacyIds).toEqual([57]);
  });
  it("program scoping + assets module off for SoFi", () => {
    const rows = [{ id: 1, programSlug: "wholesaling" }, { id: 2, programSlug: "sofi-referrals" }];
    expect(scopeByProgram(rows, "wholesaling").map(r => r.id)).toEqual([1]);
    expect(moduleEnabledForProgram(seedProgram("sofi-referrals")!, "internal", "assets")).toBe(false);
    expect(moduleEnabledForProgram(seedProgram("wholesaling")!, "internal", "assets")).toBe(true);
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    expect(routes).toContain('requireProgramModule(req, res, user, "assets")');
    expect(routes).toContain('"/api/universal/opportunities"');
    expect(routes).toContain('"/api/universal/assets"');
    expect(routes + readFileSync(new URL("../server/authz.ts", import.meta.url), "utf8")).toContain("GARDEN_INTERNAL_ONLY"); // garden internal-only via scope resolver (authz.ts since P0 slice 2)
  });
  it("cutover flag defaults off = legacy behaviour unchanged", () => {
    expect(universalOpportunitiesEnabled({})).toBe(false);
    expect(universalOpportunitiesEnabled({ FEATURE_UNIVERSAL_OPPORTUNITIES: "false" })).toBe(false);
    expect(universalOpportunitiesEnabled({ FEATURE_UNIVERSAL_OPPORTUNITIES: "true" })).toBe(true);
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    expect(routes).toContain("universalOpportunitiesEnabled(process.env)");
    expect(routes).toContain("scopeByProgram(fetched || [], program)"); // legacy path intact
    // backfill endpoint: admin-only, dry-run unless explicitly disabled
    expect(routes).toContain('app.post("/api/admin/opportunity-asset-backfill", async (req, res) => {\n    try { const ctx = await requireProgramBuilder(req, res)');
    expect(routes).toContain("req.body?.dryRun !== false");
  });
  it("legacy shape carries asset section for deal detail", () => {
    const { opportunity, asset } = mapPropertyToOpportunityAsset(O141 as any);
    const shaped: any = opportunityAssetToLegacyShape({ ...opportunity, id: 900 }, { ...asset, id: 901 });
    expect(shaped.id).toBe(141); // legacy id preserved for links
    expect(shaped.address).toBe("746 W Livingston St");
    expect(shaped.relasScore).toBe(25);
    expect(shaped.asset.label).toContain("746 W Livingston St");
    expect(shaped.asset.attributes.sqft).toBe(1184);
    const detail = readFileSync(new URL("../client/src/pages/property-detail.tsx", import.meta.url), "utf8");
    expect(detail).toContain("(property as any)?.asset");
    expect(detail).toContain("labels?.asset");
  });
  it("migration 0079 is additive, idempotent, properties untouched", () => {
    const mig = readFileSync(new URL("../migrations/parked-2026-12-15/0117_opportunity_asset_split.sql", import.meta.url), "utf8");
    for (const t of ["opportunities", "assets", "opportunity_assets"])
      expect(mig).toContain(`CREATE TABLE IF NOT EXISTS ${t}`);
    expect(mig).toContain("legacy_property_id integer UNIQUE");
    expect(mig).not.toMatch(/DROP TABLE|ALTER TABLE properties|DELETE FROM properties/i);
    for (const f of ["../shared/schema.ts", "../server/shared-schema.ts"]) {
      const schema = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(schema).toContain('pgTable("opportunities"');
      expect(schema).toContain('pgTable("assets"');
      expect(schema).toContain('pgTable("opportunity_assets"');
    }
    const store = readFileSync(new URL("../server/services/opportunities/universal-store.ts", import.meta.url), "utf8");
    expect(store).toContain("ON CONFLICT (legacy_property_id) DO NOTHING");
    expect(store).not.toMatch(/UPDATE properties|DELETE FROM properties/i);
  });
});

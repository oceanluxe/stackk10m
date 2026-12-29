import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import {
  mapBuyerToPartner, partnerToLegacyBuyerShape, planPartnerBackfill,
  scoreWholesalePartnerMatches, universalPartnersEnabled, validatePartnerInput,
} from "../shared/partner";
import {
  SEED_PROGRAMS, scopeByProgram, seedProgram, validateCustomFieldValues,
  validateProgramConfig,
} from "../shared/programs";

const BUYER = { id: 11, name: "Cash Buyer LLC", company: "CB Holdings",
  email: "buyer@example.com", phone: "4075550100", programSlug: "wholesaling",
  preferredPropertyTypes: ["Single Family"], preferredAreas: ["Orlando, FL"],
  zipCodes: ["32805", "32806"], minBudget: "50000.00", maxBudget: "150000.00",
  minPrice: "40000.00", maxPrice: "120000.00", minBeds: 2, maxBeds: 4,
  propertyTypes: ["single_family"], dealsPerMonth: 3, proofOfFunds: true,
  proofOfFundsVerifiedAt: "2026-12-01T00:00:00.000Z", proofOfFundsNotes: "Bank letter",
  isVip: true, status: "active", totalDeals: 7, totalRevenue: "70000.00",
  notes: "Fast close", tags: ["orlando"], lastContactDate: "2026-12-10T00:00:00.000Z",
  dedupeKey: "cb-holdings", doNotCall: false, dncUpdatedAt: null };
const PROFILE = { id: 11, user_id: 1, target_states: ["FL"], target_zips: ["32805"],
  strategies: ["flip"], min_spread: "20000.00", min_yield: null };
const PRO = { id: 12, name: "Pro Painter", programSlug: "working-pros", status: "active", tags: [] };
const MERCHANT = { id: 13, name: "Sneaker Merchant", programSlug: "merchant-world", status: "active", tags: [] };

describe("Phase C Partners", () => {
  it("maps legacy buyer to cash_buyer partner, buy box preserved losslessly", () => {
    const partner = mapBuyerToPartner(BUYER as any, PROFILE as any);
    expect(partner.legacyBuyerId).toBe(11);
    expect(partner.programSlug).toBe("wholesaling");
    expect(partner.type).toBe("cash_buyer");
    const buyBox = (partner.attributes as any).buyBox;
    expect(buyBox.zipCodes).toEqual(["32805", "32806"]);
    expect(buyBox.minBudget).toBe("50000.00"); // money string verbatim, not re-rounded
    expect(buyBox.proofOfFundsNotes).toBe("Bank letter");
    expect(buyBox.totalRevenue).toBe("70000.00");
    expect((partner.attributes as any).buyerProfile.targetZips).toEqual(["32805"]);
    expect((partner.attributes as any).buyerProfile.minSpread).toBe("20000.00");
    // scalar buy-box fields mirror into wholesaling partner custom fields
    expect(partner.customFields).toEqual({
      proof_of_funds: true, min_budget: 50000, max_budget: 150000, deals_per_month: 3 });
    // legacy shape round-trips for the Partners page during cutover
    const shaped: any = partnerToLegacyBuyerShape({ ...partner, id: 900 });
    expect(shaped.id).toBe(11);
    expect(shaped.universalPartnerId).toBe(900);
    expect(shaped.zipCodes).toEqual(["32805", "32806"]);
    expect(shaped.proofOfFunds).toBe(true);
    // unknown stays no-data
    const sparse = mapBuyerToPartner({ id: 99, name: "Sparse" } as any);
    expect(sparse.email).toBeNull();
    expect(sparse.attributes).toEqual({});
  });
  it("backfill dry-run reconciles by program/type and is idempotent", () => {
    const rows = [BUYER, PRO, MERCHANT] as any[];
    const plan = planPartnerBackfill(rows, [], new Map([[11, PROFILE as any]]));
    expect(plan.dryRun).toBe(true);
    expect(plan.sourceCount).toBe(3);
    expect(plan.toCreate).toBe(3);
    expect(plan.byProgram).toEqual({ wholesaling: 1, "working-pros": 1, "merchant-world": 1 });
    expect(plan.byType).toEqual({ cash_buyer: 1, pro: 1, merchant: 1 });
    expect(plan.reconciliation.sourceEqualsMigratedPlusToCreate).toBe(true);
    const rerun = planPartnerBackfill(rows, [11, 12, 13]);
    expect(rerun.toCreate).toBe(0);
    expect(rerun.alreadyMigrated).toBe(3);
    expect(rerun.reconciliation.sourceEqualsMigratedPlusToCreate).toBe(true);
    const dup = planPartnerBackfill([BUYER, BUYER] as any[]);
    expect(dup.toCreate).toBe(1);
    expect(dup.reconciliation.duplicateLegacyIds).toEqual([11]);
  });
  it("program scoping, seed partner types/fields, type validation", () => {
    const rows = [{ id: 1, programSlug: "wholesaling" }, { id: 2, programSlug: "merchant-world" }];
    expect(scopeByProgram(rows, "merchant-world").map(r => r.id)).toEqual([2]);
    const expected: Record<string, string> = {
      wholesaling: "cash_buyer", "working-pros": "pro", solar: "solar_partner",
      "sofi-referrals": "platform", "tech-devices": "supplier",
      "merchant-world": "merchant", "home-build": "skilled_provider",
      "digital-services": "contractor",
    };
    for (const p of SEED_PROGRAMS) {
      expect(p.partnerTypes).toContain(expected[p.slug]);
      expect(p.customFields.some(f => f.entity === "partner")).toBe(true);
      // external $50 package cap still holds with partner fields included
      expect(validateProgramConfig({ slug: p.slug, name: p.name }, { tier: "external" }).ok).toBe(true);
    }
    // merchants are merchants, never vendors (definition states the rule)
    const merchant = seedProgram("merchant-world")!;
    expect(merchant.labels.partners).toBe("Merchants");
    expect(merchant.labels.partner).toBe("Merchant");
    expect(merchant.partnerTypes).not.toContain("vendor" as any);
    const wholesale = seedProgram("wholesaling")!;
    expect(validatePartnerInput({ name: "B", type: "cash_buyer" }, wholesale.partnerTypes).ok).toBe(true);
    expect(validatePartnerInput({ name: "B", type: "merchant" }, wholesale.partnerTypes).ok).toBe(false);
    expect(validatePartnerInput({ name: "B", type: "bogus" }).ok).toBe(false);
    expect(validatePartnerInput({ name: "B", email: "not-an-email" }).ok).toBe(false);
    // partner custom-field values validated against program defs
    const cf = validateCustomFieldValues(wholesale.customFields, "partner",
      { proof_of_funds: true, min_budget: "50000" });
    expect(cf.ok && cf.values).toEqual({ proof_of_funds: true, min_budget: 50000 });
    expect(validateCustomFieldValues(wholesale.customFields, "partner", { nope: 1 }).ok).toBe(false);
    expect(validateProgramConfig({ slug: "solar", name: "Solar", partnerTypes: ["bogus"] }).ok).toBe(false);
  });
  it("buyer-match parity: partner scoring equals legacy weights/reasons", () => {
    const partner = { ...mapBuyerToPartner(BUYER as any, PROFILE as any), id: 900 };
    const otherProgram = { ...mapBuyerToPartner(MERCHANT as any), id: 901 };
    const deal = { zipCode: "32805", state: "FL", spread: 25000 };
    const matches = scoreWholesalePartnerMatches(deal, [partner, otherProgram] as any, [11]);
    // legacy: zip 0.4 + state 0.2 + spread 0.3 + history 0.3 = 1.2 -> 1200
    expect(matches).toEqual([{ partnerId: 900, buyerId: 11, scoreInt: 1200,
      reasons: ["Invests in 32805", "Invests in FL", "Meets minimum spread", "Has bought in 32805"] }]);
    // no profile: falls back to buy-box zipCodes like legacy b.zipCodes
    const noProfile = { ...mapBuyerToPartner(BUYER as any), id: 902 };
    const fallback = scoreWholesalePartnerMatches({ zipCode: "32806", state: "GA", spread: null },
      [noProfile] as any, []);
    expect(fallback[0].scoreInt).toBe(400);
    // non-matching deal scores nothing
    expect(scoreWholesalePartnerMatches({ zipCode: "99999", state: "GA", spread: 1 },
      [noProfile] as any, [])).toEqual([]);
  });
  it("cutover flag defaults off = legacy behaviour unchanged", () => {
    expect(universalPartnersEnabled({})).toBe(false);
    expect(universalPartnersEnabled({ FEATURE_UNIVERSAL_PARTNERS: "false" })).toBe(false);
    expect(universalPartnersEnabled({ FEATURE_UNIVERSAL_PARTNERS: "true" })).toBe(true);
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    expect(routes).toContain("universalPartnersEnabled(process.env)");
    expect(routes).toContain('"/api/universal/partners"');
    expect(routes + readFileSync(new URL("../server/authz.ts", import.meta.url), "utf8")).toContain("GARDEN_INTERNAL_ONLY"); // garden internal-only via scope resolver (authz.ts since P0 slice 2)
    expect(routes).toContain("storage.getBuyers("); // legacy path intact
    expect(routes).toContain('app.post("/api/admin/partner-backfill", async (req, res) => {\n    try { const ctx = await requireProgramBuilder(req, res)');
    // opportunity partner link validated same-program
    expect(routes).toContain("validateOpportunityPartnerLink");
    expect(routes).toContain("Partner belongs to a different program");
    const page = readFileSync(new URL("../client/src/pages/buyers.tsx", import.meta.url), "utf8");
    expect(page).toContain('programLabel(program, "partners")');
    expect(page).toContain('programLabel(program, "partner")');
  });
  it("migration 0080 is additive, idempotent, buyers untouched", () => {
    const mig = readFileSync(new URL("../migrations/0080_universal_partners.sql", import.meta.url), "utf8");
    expect(mig).toContain("CREATE TABLE IF NOT EXISTS partners");
    expect(mig).toContain("legacy_buyer_id integer UNIQUE");
    expect(mig).not.toMatch(/DROP TABLE|ALTER TABLE buyers|DELETE FROM buyers/i);
    for (const f of ["../shared/schema.ts", "../server/shared-schema.ts"]) {
      const schema = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(schema).toContain('pgTable("partners"');
    }
    const store = readFileSync(new URL("../server/services/partners/partner-store.ts", import.meta.url), "utf8");
    expect(store).toContain("ON CONFLICT (legacy_buyer_id) DO NOTHING");
    expect(store).not.toMatch(/UPDATE buyers|DELETE FROM buyers/i);
    expect(store).toContain("program_slug = 'wholesaling' AND type = 'cash_buyer'");
  });
});

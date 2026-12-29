// Per-program intake/pipeline matching (Dec 29, 2026): manual + radar
// intake enforce depth.intake.requiredFields for every program, program
// fields persist (envelope while columns are parked), no fabricated
// Unknown/FL/00000 identity, opp stage defaults/validates per program,
// calculator branches on formulaKey, stage counts are per-program,
// DRAFT script structure exists per program. Storage mocked for HTTP.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { SignJWT } from "jose";
import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import { SEED_PROGRAMS, seedProgram, validateCustomFieldValues } from "../shared/programs";
import { PROGRAM_DEPTH, countByProgramStage, depthForProgram } from "../shared/program-depth";
import {
  boardStagesForProgram, collectProgramFields, firstStageForProgram,
  hydrateProgramRow, leadIdentityForProgram, missingRequiredIntakeFields,
  readProgramEnvelope, resolveProgramStage, withProgramEnvelope,
} from "../shared/program-intake";
import { runProgramCalculator } from "../shared/program-calculators";

const NINE = ["wholesaling", "working-pros", "solar", "sofi-referrals", "tech-devices",
  "merchant-world", "wear-goods", "home-build", "digital-services"];

/** Minimal valid intake payload per program (aliases exercised). */
const VALID_INTAKE: Record<string, any> = {
  "wholesaling": { address: "1 Main St", city: "Orlando", state: "FL", zipCode: "32801", ownerName: "Seller Sam" },
  "working-pros": { source: "nextdoor", trade: "plumbing", serviceArea: "Providence RI", permalink: "https://example.com/post/1", ownerName: "Home Owner" },
  "solar": { homeownerName: "Sunny Sue", address: "2 Solar Way", utility: "Duke", monthlyBill: 210 },
  "sofi-referrals": { friendName: "Friend Fred", directRelationshipBasis: "cousin", productFit: "Banking", disclosureGiven: true, existingSofiProductCheck: false },
  "tech-devices": { deviceModel: "iPhone 13", issue: "cracked screen", contact: "555-0100" },
  "merchant-world": { merchantIdentity: "Kicks Co", category: "sneakers", inventoryPhotos: "https://example.com/p.jpg", pricing: "$120", fulfilmentMethod: "ships" },
  "wear-goods": { photos: "https://example.com/w.jpg", size: "10", grade: "DS", price: 180, authenticityEvidence: "receipt" },
  "home-build": { scope: "bath remodel", trade: "tile", area: "Orlando", timeline: "March", budget: "$8k" },
  "digital-services": { businessName: "Daily Puff", decisionMaker: "Owner", currentWebPresence: "none", need: "website", budgetSignal: "$250 ok" },
};

describe("program intake matching (pure)", () => {
  it("every program: valid intake passes, empty intake reports its required fields", () => {
    for (const slug of NINE) {
      const body = { source: "test", ...VALID_INTAKE[slug] };
      expect(missingRequiredIntakeFields(slug, body), slug).toEqual([]);
      expect(missingRequiredIntakeFields(slug, {}), slug)
        .toEqual(depthForProgram(slug)!.intake.requiredFields);
    }
  });

  it("aliases collect from top-level, programFields and customFields", () => {
    const fields = collectProgramFields("solar", {
      name: "Sunny Sue", address: "2 Solar Way",
      programFields: { utility: "Duke" },
      customFields: { utility_bill: 210 },
    });
    expect(fields).toMatchObject({ homeownerName: "Sunny Sue", utility: "Duke", monthlyBill: 210 });
    const tech = collectProgramFields("tech-devices", { customFields: { device_model: "iPhone 13", issue: "screen" }, phone: "555" });
    expect(tech).toMatchObject({ deviceModel: "iPhone 13", issue: "screen", contact: "555" });
  });

  it("SoFi disclosure must be affirmative; existing-product check may be false", () => {
    const base = { ...VALID_INTAKE["sofi-referrals"] };
    expect(missingRequiredIntakeFields("sofi-referrals", { ...base, disclosureGiven: false })).toEqual(["disclosureGiven"]);
    expect(missingRequiredIntakeFields("sofi-referrals", { ...base, existingSofiProductCheck: false })).toEqual([]);
  });

  it("identity never fabricates Unknown/FL/00000", () => {
    const id = leadIdentityForProgram("sofi-referrals", VALID_INTAKE["sofi-referrals"],
      collectProgramFields("sofi-referrals", VALID_INTAKE["sofi-referrals"]));
    expect(id.address).toBe("[SoFi Referral intake] Friend Fred");
    expect(id.city).toBe("Not provided");
    expect(id.state).toBe("--");
    expect(id.zipCode).toBe("n/a");
    expect(id.ownerName).toBe("Friend Fred");
    expect(id.hasRealAddress).toBe(false);
    const real = leadIdentityForProgram("solar", VALID_INTAKE.solar, {});
    expect(real).toMatchObject({ address: "2 Solar Way", hasRealAddress: true });
  });

  it("envelope persists program fields and hydrates parked rows", () => {
    const notes = withProgramEnvelope("call Tuesday", {
      programSlug: "solar", fields: { utility: "Duke", monthlyBill: 210 },
      customFields: { utility_bill: 210 },
    });
    const row = hydrateProgramRow({ id: 1, programSlug: "wholesaling", customFields: {}, notes });
    expect(row.programSlug).toBe("solar");
    expect(row.customFields).toEqual({ utility_bill: 210 });
    expect((row as any).programFields).toEqual({ utility: "Duke", monthlyBill: 210 });
    expect(JSON.parse(notes).userNotes).toBe("call Tuesday");
    expect(readProgramEnvelope({ tags: ["program:tech-devices"] })?.programSlug).toBe("tech-devices");
  });

  it("stage resolution: first stage default, lane stages valid, foreign stage rejected", () => {
    expect(firstStageForProgram("solar")).toBe("door_lead");
    expect(firstStageForProgram("wear-goods")).toBe("listed");
    expect(resolveProgramStage("solar", "")).toEqual({ ok: true, stage: "door_lead" });
    expect(resolveProgramStage("sofi-referrals", "qualifying_purchase").ok).toBe(true); // crypto lane
    expect(resolveProgramStage("sofi-referrals", "good_standing_hold").ok).toBe(true); // loan lane
    expect(resolveProgramStage("solar", "new")).toEqual({ ok: true, stage: "door_lead" }); // legacy map
    expect(resolveProgramStage("solar", "under_contract").ok).toBe(true); // legacy -> contract_signed
    expect(resolveProgramStage("solar", "banana").ok).toBe(false);
  });

  it("SoFi board stages union all 8 lanes; counts include lane stages", () => {
    const keys = boardStagesForProgram("sofi-referrals").map(s => s.key);
    for (const k of ["lead", "activated", "qualifying_purchase", "good_standing_hold", "clawed_back", "closed_paid"])
      expect(keys).toContain(k);
    const counts = countByProgramStage("sofi-referrals", ["activated", "qualifying_purchase", "lead", "bogus"]);
    expect(counts.counts.activated).toBe(1);
    expect(counts.counts.qualifying_purchase).toBe(1);
    expect(counts.unmapped.bogus).toBe(1);
  });

  it("required custom fields enforced when values absent ({})", () => {
    const wp = seedProgram("working-pros")!;
    expect(validateCustomFieldValues(wp.customFields, "lead", {}).ok).toBe(false);
    // Recheck required set: trade + service_area + source + permalink.
    expect(validateCustomFieldValues(wp.customFields, "lead", { trade: "plumbing" }).ok).toBe(false);
    expect(validateCustomFieldValues(wp.customFields, "lead",
      { trade: "plumbing", service_area: "Providence RI", source: "nextdoor", permalink: "https://example.com/p/1" }).ok).toBe(true);
    const wear = seedProgram("wear-goods")!;
    expect(validateCustomFieldValues(wear.customFields, "opportunity", { grade: "DS" }).ok).toBe(false);
    expect(validateCustomFieldValues(wear.customFields, "opportunity", { grade: "DS", size: "10" }).ok).toBe(false);
    expect(validateCustomFieldValues(wear.customFields, "opportunity",
      { grade: "DS", size: "10", photos: "https://example.com/w.jpg", price: 180, authenticity_evidence: "receipt" }).ok).toBe(true);
  });

  it("every program seeds DRAFT scripts, none approved", () => {
    for (const p of SEED_PROGRAMS) {
      expect(p.scripts.length, p.slug).toBeGreaterThan(2);
      for (const sc of p.scripts) {
        expect(sc.label.startsWith("DRAFT"), `${p.slug}:${sc.key}`).toBe(true);
        expect(sc.approved, `${p.slug}:${sc.key}`).toBe(false);
      }
    }
  });
});

describe("program calculator formulas", () => {
  // Canonical math is shared/program-calculators.ts (recheck): EST only,
  // unknown rates stay null/text, never invented defaults.
  const val = (r: any, k: string) => r.outputs.find((o: any) => o.key === k)?.value;
  it("mao (wholesaling only formula)", () => {
    const r = runProgramCalculator("mao", { arv: 200000, repairs: 30000, assignment_fee: 10000 });
    expect(val(r, "mao")).toBe(100000); // 70% ARV - repairs - fee
    expect(val(r, "offer_price")).toBe(100000);
  });
  it("job_quote", () => {
    const r = runProgramCalculator("job_quote", { job_value: 1000, materials: 200, affiliate_pct: 10 });
    expect(val(r, "quote")).toBe(1000);
    expect(val(r, "affiliate_split")).toBe(100);
    expect(val(r, "pro_payout")).toBe(700);
  });
  it("solar_estimate caps savings at bill; commission unknown without partner terms", () => {
    const r = runProgramCalculator("solar_estimate",
      { utility_bill: 210, system_size_kw: 8, est_monthly_production_kwh: 960, utility_rate_per_kwh: 0.30 });
    expect(val(r, "savings_estimate")).toBe(210);
    expect(val(r, "commission_estimate")).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/partner/i);
    const noProduction = runProgramCalculator("solar_estimate", { utility_bill: 210, system_size_kw: 8 });
    expect(val(noProduction, "savings_estimate")).toBeNull(); // not estimated here
    const withRate = runProgramCalculator("solar_estimate",
      { utility_bill: 400, system_size_kw: 8, commission_per_kw: 350 });
    expect(val(withRate, "commission_estimate")).toBe(2800);
  });
  it("repair_quote $45/hr + parts", () => {
    const r = runProgramCalculator("repair_quote", { labor_hours: 1.5, parts_cost: 80 });
    expect(val(r, "labor")).toBe(67.5);
    expect(val(r, "quote")).toBe(147.5);
  });
  it("merchant_margin 10% commission + payout + hold", () => {
    const r = runProgramCalculator("merchant_margin", { sale_price: 200, cost: 120 });
    expect(val(r, "margin")).toBe(80);
    expect(val(r, "commission_10pct")).toBe(20);
    expect(val(r, "merchant_payout")).toBe(180);
    expect(val(r, "hold_days")).toBe(7);
  });
  it("project_quote $50 deposit / $250 build defaults stated", () => {
    const r = runProgramCalculator("project_quote", {});
    expect(val(r, "quote")).toBe(250);
    expect(val(r, "deposit")).toBe(50);
    expect(val(r, "balance")).toBe(200);
    expect(r.warnings.join(" ")).toMatch(/OPEN/);
  });
  it("referral_bonus banking tiers + other lanes never blended into cash", () => {
    const banking = runProgramCalculator("referral_bonus",
      { product: "Banking", deposit_amount: 6000, funding_channel: "ach" });
    expect(val(banking, "bonus_estimate")).toBe(175);
    const p2p = runProgramCalculator("referral_bonus",
      { product: "Banking", deposit_amount: 6000, funding_channel: "zelle" });
    expect(val(p2p, "bonus_estimate")).toBe(0);
    const coach = runProgramCalculator("referral_bonus", { product: "Coach" });
    expect(coach.outputs[0].value).toBeNull();
    expect(coach.outputs[0].text).toMatch(/1,000 points/);
    const crypto = runProgramCalculator("referral_bonus", { product: "Crypto" });
    expect(crypto.outputs[0].value).toBeNull();
    expect(crypto.outputs[0].text).toMatch(/SOFID/);
  });
  it("each seed program's formulaKey computes", () => {
    for (const p of SEED_PROGRAMS) {
      const r = runProgramCalculator(p.calculator.formulaKey, { amount: 100, arv: 1000, sale_price: 100, utility_bill: 100, system_size_kw: 5, deposit_amount: 100 });
      expect(r.outputs.length, p.slug).toBeGreaterThan(0);
      expect(r.formulaKey).toBe(p.calculator.formulaKey);
    }
  });
});

// ── HTTP: intake -> correct program/stage, counts, calculator route ─────
const SECRET = "test-session-secret-program-intake";
async function bearer(userId: number) {
  return new SignJWT({ scope: "auth" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(String(userId))
    .setIssuedAt().setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

describe("program intake over HTTP (mocked storage)", () => {
  let app: express.Express;
  let state: any;
  beforeAll(async () => {
    process.env.SESSION_SECRET = SECRET;
    app = express();
    app.use(express.json());
    app.use(session({ secret: SECRET, resave: false, saveUninitialized: false }));
    await registerRoutes(app);
  });
  beforeEach(() => {
    state = { leads: [] as any[], opps: [] as any[], nextId: 100 };
    const s = storage as any;
    s.getUserByIdWithoutProfilePicture = async (id: number) =>
      ({ id, email: "admin@example.com", role: "admin", isSuperAdmin: true, isActive: true });
    s.getUserById = s.getUserByIdWithoutProfilePicture;
    s.getTeamsForUser = async () => [{ id: 7 }];
    s.getTeamMemberByTeamAndUser = async () => ({ role: "owner", status: "active" });
    s.listUserProgramMemberships = async () => [];
    s.programHasMembers = async () => false;
    s.createLead = async (payload: any) => {
      const row = { id: state.nextId++, ...payload };
      state.leads.push(row);
      return hydrateProgramRow({ ...row });
    };
    s.createProperty = async (payload: any) => {
      const row = { id: state.nextId++, ...payload };
      state.opps.push(row);
      return hydrateProgramRow({ ...row });
    };
    s.getLeadById = async (id: number) => state.leads.find((l: any) => l.id === id) || null;
    s.getPropertyById = async (id: number) => state.opps.find((o: any) => o.id === id) || null;
    s.getPropertyBySourceLeadId = async () => null;
    s.createGlobalActivity = async () => ({ id: 1 });
    s.listPayments = async () => [];
    s.getDealAssignmentsByPropertyId = async () => [];
  });

  it("manual POST /api/leads per program: correct program, first stage, fields persisted", async () => {
    const token = await bearer(1);
    for (const slug of NINE) {
      const body: any = { programSlug: slug, source: "manual-test", ...VALID_INTAKE[slug] };
      if (slug === "working-pros" || slug === "home-build") body.customFields = { trade: body.trade, ...(slug === "home-build" ? { scope: body.scope } : {}) };
      if (slug === "merchant-world") body.customFields = { category: body.category };
      if (slug === "digital-services") body.customFields = { need: body.need };
      const res = await request(app).post("/api/leads")
        .set("Authorization", `Bearer ${token}`).send(body);
      expect(res.status, `${slug}: ${JSON.stringify(res.body)}`).toBe(201);
      expect(res.body.programSlug, slug).toBe(slug);
      expect(res.body.status, slug).toBe(firstStageForProgram(slug));
      expect(res.body.city, slug).not.toBe("Unknown");
      expect(res.body.zipCode, slug).not.toBe("00000");
      const stored = state.leads[state.leads.length - 1];
      const env = readProgramEnvelope(stored);
      expect(env?.programSlug, slug).toBe(slug);
      for (const f of depthForProgram(slug)!.intake.requiredFields)
        expect(env?.fields?.[f], `${slug}.${f}`).toBeDefined();
    }
  });

  it("manual POST rejects missing program fields and absent required custom fields", async () => {
    const token = await bearer(1);
    const solar = await request(app).post("/api/leads").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "solar", source: "x", homeownerName: "Sue", address: "2 Solar Way" });
    expect(solar.status).toBe(422);
    expect(solar.body.missing).toEqual(expect.arrayContaining(["utility", "monthlyBill"]));
    // Required custom fields are satisfied by the same fact entered once
    // as a canonical intake field (trade/serviceArea/permalink -> trade/
    // service_area/permalink) and persisted under the def keys — omitting
    // the duplicate snake_case copy is not a rejection.
    const wp = await request(app).post("/api/leads").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "working-pros", source: "nextdoor", ...VALID_INTAKE["working-pros"] });
    expect(wp.status, JSON.stringify(wp.body)).toBe(201);
    expect(wp.body.customFields).toMatchObject({
      trade: "plumbing", service_area: "Providence RI", source: "nextdoor",
      permalink: "https://example.com/post/1",
    });
  });

  it("dialer quick-add: phone-only lead labelled, missing fields recorded", async () => {
    const token = await bearer(1);
    const res = await request(app).post("/api/leads").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "wholesaling", source: "dialer-widget", quickAdd: true, phone: "555-0199", ownerPhone: "555-0199" });
    expect(res.status).toBe(201);
    expect(res.body.address).toContain("[Wholesaling intake]");
    expect(res.body.intakeMissingRequired).toContain("address");
  });

  it("radar intake API persists program fields + first stage, dedupes", async () => {
    const token = await bearer(1);
    const payload = {
      programSlug: "sofi-referrals", source: "radar-test", externalId: "post-42",
      ...VALID_INTAKE["sofi-referrals"],
    };
    const res = await request(app).post("/api/intake/leads")
      .set("Authorization", `Bearer ${token}`).send(payload);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.status).toBe("lead");
    expect(res.body.programFields).toMatchObject({
      friendName: "Friend Fred", disclosureGiven: true, productFit: "Banking",
    });
    const stored = state.leads[state.leads.length - 1];
    expect(stored.address).toBe("[SoFi Referral intake] Friend Fred");
    expect(stored.city).not.toBe("Unknown");
    expect(readProgramEnvelope(stored)?.fields?.disclosureGiven).toBe(true);
    const missing = await request(app).post("/api/intake/leads")
      .set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "tech-devices", source: "radar-test", externalId: "post-43", deviceModel: "iPhone 13" });
    expect(missing.status).toBe(422);
    expect(missing.body.missing).toEqual(expect.arrayContaining(["issue", "contact"]));
  });

  it("opportunity create defaults to first program stage and validates stage", async () => {
    const token = await bearer(1);
    const solar = await request(app).post("/api/opportunities").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "solar", address: "2 Solar Way", city: "Orlando", state: "FL", zipCode: "32801" });
    expect(solar.status, JSON.stringify(solar.body)).toBe(201);
    expect(solar.body.stage).toBe("door_lead");
    expect(solar.body.programSlug).toBe("solar");
    const bad = await request(app).post("/api/opportunities").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "solar", address: "3 Solar Way", city: "Orlando", state: "FL", zipCode: "32801", stage: "banana" });
    expect(bad.status).toBe(422);
    const wear = await request(app).post("/api/opportunities").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "wear-goods", address: "Jordan 1 DS size 10" });
    expect(wear.status).toBe(422); // required custom fields grade/size absent
    const wearOk = await request(app).post("/api/opportunities").set("Authorization", `Bearer ${token}`)
      .send({ programSlug: "wear-goods", address: "Jordan 1 DS size 10", customFields: { grade: "DS", size: "10", photos: "https://example.com/w.jpg", price: 180, authenticity_evidence: "receipt" } });
    expect(wearOk.status, JSON.stringify(wearOk.body)).toBe(201);
    expect(wearOk.body.stage).toBe("listed");
    expect(wearOk.body.customFields).toMatchObject({ grade: "DS", size: "10", price: 180 });
  });

  it("calculator route branches on formulaKey per program", async () => {
    const token = await bearer(1);
    const repair = await request(app).post("/api/programs/tech-devices/calculator")
      .set("Authorization", `Bearer ${token}`).send({ inputs: { labor_hours: 2, parts_cost: 50 } });
    expect(repair.status).toBe(200);
    expect(repair.body.formulaKey).toBe("repair_quote");
    expect(repair.body.outputs.find((o: any) => o.key === "quote").value).toBe(140);
    const solar = await request(app).post("/api/programs/solar/calculator")
      .set("Authorization", `Bearer ${token}`).send({ inputs: { utility_bill: 300, system_size_kw: 10 } });
    expect(solar.body.formulaKey).toBe("solar_estimate");
    const unknown = await request(app).post("/api/programs/nope/calculator")
      .set("Authorization", `Bearer ${token}`).send({ inputs: {} });
    expect(unknown.status).toBe(404);
  });

  it("public programs expose intake/calculator/scripts/pricing/lanes", async () => {
    const res = await request(app).get("/api/public/programs");
    expect(res.status).toBe(200);
    expect(res.body.programs).toHaveLength(9);
    const sofi = res.body.programs.find((p: any) => p.slug === "sofi-referrals");
    expect(sofi.pipelines).toHaveLength(8);
    expect(sofi.intake.requiredFields).toContain("disclosureGiven");
    expect(sofi.calculator.formulaKey).toBe("referral_bonus");
    // Public catalog: script count/draft status only, never bodies.
    expect(sofi.scripts.count).toBeGreaterThan(2);
    expect(sofi.scripts.draftCount).toBe(sofi.scripts.count);
    expect(sofi.scripts.status).toBe("draft");
    expect(JSON.stringify(sofi)).not.toContain("DRAFT (not approved)");
    const homeBuild = res.body.programs.find((p: any) => p.slug === "home-build");
    expect(homeBuild.pricing.purchasable).toBe(false); // DRAFT/TBD offer stays honest
  });
});

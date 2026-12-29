// Dec 29, 2026 program-matching runtime fix: calculator math per formula,
// per-program RELAS weights/channels (no distress inheritance), DRAFT
// scripts for every program, required custom fields where intake requires.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  SEED_PROGRAMS, seedProgram, validateProgramConfig, validateCustomFieldValues,
  DISTRESS_RELAS_KEYS,
} from "../shared/programs";
import { CALCULATOR_SPECS, runProgramCalculator } from "../shared/program-calculators";

const out = (r: ReturnType<typeof runProgramCalculator>, key: string) =>
  r.outputs.find(o => o.key === key);

describe("program calculators", () => {
  it("every seed formulaKey has a spec whose fields/outputs match seed config", () => {
    for (const p of SEED_PROGRAMS) {
      const spec = CALCULATOR_SPECS[p.calculator.formulaKey];
      expect(spec, `${p.slug} ${p.calculator.formulaKey}`).toBeTruthy();
      expect(spec.fields.map(f => f.key), p.slug).toEqual(p.calculator.inputs);
      const r = runProgramCalculator(p.calculator.formulaKey, {});
      expect(r.estimate).toBe(true);
      for (const key of p.calculator.outputs)
        expect(out(r, key), `${p.slug} output ${key}`).toBeTruthy();
    }
  });

  it("job_quote: quote, affiliate split, pro payout", () => {
    const r = runProgramCalculator("job_quote",
      { job_value: 1000, materials: 200, lead_fee: 50, affiliate_pct: 10 });
    expect(out(r, "quote")?.value).toBe(1000);
    expect(out(r, "affiliate_split")?.value).toBe(100);
    expect(out(r, "pro_payout")?.value).toBe(650);
    const noAffiliate = runProgramCalculator("job_quote", { job_value: 500 });
    expect(out(noAffiliate, "affiliate_split")?.value).toBe(0);
    expect(noAffiliate.warnings.join(" ")).toContain("agreed before routing");
  });

  it("solar_estimate: capped bill offset, unknown commission stays null", () => {
    const r = runProgramCalculator("solar_estimate",
      { utility_bill: 200, system_size_kw: 8, est_monthly_production_kwh: 1000, utility_rate_per_kwh: 0.3 });
    expect(out(r, "savings_estimate")?.value).toBe(200); // capped at bill
    expect(out(r, "bill_offset_pct")?.value).toBe(100);
    expect(out(r, "commission_estimate")?.value).toBeNull(); // partner terms TBD
    const withRate = runProgramCalculator("solar_estimate",
      { utility_bill: 300, system_size_kw: 8, commission_per_kw: 250 });
    expect(out(withRate, "commission_estimate")?.value).toBe(2000);
    expect(out(withRate, "savings_estimate")?.value).toBeNull(); // no production entered
  });

  it("repair_quote: $45/hr labor + parts", () => {
    const r = runProgramCalculator("repair_quote", { labor_hours: 2, parts_cost: 80 });
    expect(out(r, "labor")?.value).toBe(90);
    expect(out(r, "quote")?.value).toBe(170);
    expect(r.warnings.join(" ")).toContain("by model");
  });

  it("merchant_margin: 10% commission, payout, rank hold", () => {
    const r = runProgramCalculator("merchant_margin",
      { sale_price: 200, cost: 120, hold_days: "5" });
    expect(out(r, "margin")?.value).toBe(80);
    expect(out(r, "commission_10pct")?.value).toBe(20);
    expect(out(r, "merchant_payout")?.value).toBe(180);
    expect(out(r, "hold_days")?.value).toBe(5);
    expect(runProgramCalculator("merchant_margin", { sale_price: 100 })
      .outputs.find(o => o.key === "hold_days")?.value).toBe(7);
  });

  it("project_quote: $50 deposit / $250 total defaults, balance before launch", () => {
    const r = runProgramCalculator("project_quote", {});
    expect(out(r, "quote")?.value).toBe(250);
    expect(out(r, "deposit")?.value).toBe(50);
    expect(out(r, "balance")?.value).toBe(200);
    const withAddons = runProgramCalculator("project_quote", { addons: 100 });
    expect(out(withAddons, "quote")?.value).toBe(350);
    expect(withAddons.warnings.join(" ")).toContain("OPEN");
  });

  it("referral_bonus: Banking uses SoFi estimate; other lanes never blended to cash", () => {
    const banking = runProgramCalculator("referral_bonus",
      { product: "Banking", deposit_amount: 5000, funding_channel: "ach" });
    expect(out(banking, "bonus_estimate")?.value).toBe(175);
    const p2p = runProgramCalculator("referral_bonus",
      { product: "Banking", deposit_amount: 5000, funding_channel: "zelle" });
    expect(out(p2p, "bonus_estimate")?.value).toBe(0);
    const coach = runProgramCalculator("referral_bonus", { product: "Coach" });
    expect(out(coach, "bonus_estimate")?.value).toBeNull();
    expect(out(coach, "bonus_estimate")?.text).toContain("points");
    const loan = runProgramCalculator("referral_bonus", { product: "Student Refi" });
    expect(out(loan, "bonus_estimate")?.value).toBeNull();
  });

  it("mao cross-check and unknown formula honesty", () => {
    const r = runProgramCalculator("mao", { arv: 200000, repairs: 30000, assignment_fee: 10000 });
    expect(out(r, "mao")?.value).toBe(100000);
    const unknown = runProgramCalculator("bogus", {});
    expect(unknown.outputs).toHaveLength(0);
    expect(unknown.warnings.join(" ")).toContain("not estimated");
  });
});

describe("per-program scoring + channels", () => {
  it("non-wholesaling programs inherit no distress RELAS weights or mailer channels", () => {
    for (const p of SEED_PROGRAMS) {
      if (p.slug === "wholesaling") continue;
      for (const key of DISTRESS_RELAS_KEYS)
        expect(p.relasWeights, `${p.slug} ${key}`).not.toHaveProperty(key);
      expect(p.channels, p.slug).not.toContain("mailer");
      expect(Object.keys(p.relasWeights).length, p.slug).toBeGreaterThan(0);
      expect(p.channels.length, p.slug).toBeGreaterThan(0);
    }
    const w = seedProgram("wholesaling")!;
    expect(w.relasWeights.absentee).toBe(30);
    expect(w.channels).toContain("mailer");
    expect(seedProgram("sofi-referrals")!.channels).not.toContain("campaigns");
    expect(seedProgram("solar")!.channels).toContain("door_knocking");
  });

  it("validateProgramConfig does not re-add distress weights/mailer for other programs", () => {
    const v = validateProgramConfig({ slug: "sofi-referrals", name: "SoFi Referrals" });
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.program.relasWeights).not.toHaveProperty("absentee");
      expect(v.program.channels).not.toContain("mailer");
      expect(v.program.relasWeights.directRelationship).toBe(35);
    }
  });
});

describe("DRAFT scripts per program", () => {
  it("every program seeds DRAFT scripts, none approved", () => {
    for (const p of SEED_PROGRAMS) {
      expect(p.scripts.length, p.slug).toBeGreaterThanOrEqual(3);
      for (const sc of p.scripts) {
        expect(sc.label.startsWith("DRAFT"), `${p.slug} ${sc.key}`).toBe(true);
        expect(sc.body).toContain("DRAFT");
        expect(sc.approved).toBe(false);
      }
    }
    expect(seedProgram("solar")!.scripts.map(s => s.key)).toContain("door_opener");
    expect(seedProgram("sofi-referrals")!.scripts.map(s => s.key)).toContain("disclosure_line");
    expect(seedProgram("tech-devices")!.scripts.map(s => s.key)).toContain("repair_intake");
  });

  it("script library UI filters program scripts by program", () => {
    const ui = readFileSync(new URL("../client/src/pages/scripts.tsx", import.meta.url), "utf8");
    expect(ui).toContain("Program Scripts");
    expect(ui).toContain("effectiveProgramFilter");
    expect(ui).toContain("DRAFT — not approved");
  });
});

describe("required custom fields + editable leads UI", () => {
  const requiredKeys = (slug: string, entity: string) =>
    seedProgram(slug)!.customFields.filter(f => f.entity === entity && f.required).map(f => f.key);

  it("intake-required fields are required:true in seed", () => {
    expect(requiredKeys("working-pros", "lead")).toEqual(
      expect.arrayContaining(["trade", "service_area", "source", "permalink"]));
    expect(requiredKeys("solar", "lead")).toEqual(
      expect.arrayContaining(["utility", "utility_bill"]));
    expect(requiredKeys("sofi-referrals", "lead")).toEqual(
      expect.arrayContaining(["product_interest", "direct_relationship_basis", "disclosure_given", "existing_sofi_product_check"]));
    expect(requiredKeys("tech-devices", "lead")).toEqual(
      expect.arrayContaining(["device_model", "issue"]));
    expect(requiredKeys("merchant-world", "lead")).toEqual(
      expect.arrayContaining(["merchant_identity", "category", "inventory_photos", "pricing", "fulfilment_method"]));
    expect(requiredKeys("wear-goods", "opportunity")).toEqual(
      expect.arrayContaining(["photos", "size", "grade", "price", "authenticity_evidence"]));
    expect(requiredKeys("home-build", "lead")).toEqual(
      expect.arrayContaining(["trade", "scope", "area", "timeline", "budget"]));
    expect(requiredKeys("digital-services", "lead")).toEqual(
      expect.arrayContaining(["business_name", "decision_maker", "current_site", "need", "budget_signal"]));
    // External custom-field cap still respected by every seed program.
    for (const p of SEED_PROGRAMS) expect(p.customFields.length, p.slug).toBeLessThanOrEqual(10);
  });

  it("value validation enforces the required fields", () => {
    const defs = seedProgram("tech-devices")!.customFields;
    expect(validateCustomFieldValues(defs, "lead", { device_model: "iPhone 13" }).ok).toBe(false);
    expect(validateCustomFieldValues(defs, "lead",
      { device_model: "iPhone 13", issue: "Cracked screen" }).ok).toBe(true);
  });

  it("leads UI edits custom fields with onChange and saves via PATCH", () => {
    const ui = readFileSync(new URL("../client/src/pages/leads.tsx", import.meta.url), "utf8");
    expect(ui).toContain("onChange={(next) => setCustomFieldDraft");
    expect(ui).toContain("saveLeadCustomFields");
    expect(ui).toContain("Required fields missing");
    const calc = readFileSync(new URL("../client/src/pages/calculator.tsx", import.meta.url), "utf8");
    expect(calc).toContain("ProgramCalculator");
    expect(calc).toContain('formulaKey !== "mao"');
  });
});

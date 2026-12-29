// Per-program calculator formulas (Dec 29, 2026). Each program's
// calculator config declares a formulaKey (shared/programs.ts); this is
// the implementation behind every key — MAO math is wholesaling-only.
// Simple honest arithmetic: every default is stated as an assumption,
// unknown rates stay null with a warning instead of an invented number.
import { sofiBankingEstimate } from "./program-depth.js";

export type CalculatorInputDef = {
  key: string; label: string; kind: "number" | "select" | "boolean" | "text";
  options?: string[]; placeholder?: string; help?: string;
};
export type CalculatorOutput = {
  key: string; label: string; value: number | null;
  unit: "usd" | "percent" | "points" | "sofid" | "kwh" | "count";
};
export type CalculatorResult = {
  formulaKey: string;
  outputs: CalculatorOutput[];
  assumptions: string[];
  warnings: string[];
};

export const CALCULATOR_INPUTS: Record<string, CalculatorInputDef[]> = {
  mao: [
    { key: "arv", label: "ARV ($)", kind: "number" },
    { key: "repairs", label: "Repairs ($)", kind: "number" },
    { key: "assignment_fee", label: "Assignment Fee ($)", kind: "number" },
    { key: "buyer_pct", label: "Buyer % of ARV", kind: "number", placeholder: "70" },
  ],
  job_quote: [
    { key: "job_value", label: "Job Value / Labor ($)", kind: "number", help: "Or use hours × rate below" },
    { key: "labor_hours", label: "Labor Hours", kind: "number" },
    { key: "labor_rate", label: "Labor Rate ($/hr)", kind: "number" },
    { key: "materials", label: "Materials ($)", kind: "number" },
    { key: "lead_fee", label: "Lead Fee / Affiliate Split ($)", kind: "number" },
    { key: "lead_fee_pct", label: "…or Lead Fee % of Quote", kind: "number" },
  ],
  solar_estimate: [
    { key: "utility_bill", label: "Monthly Utility Bill ($)", kind: "number" },
    { key: "system_size_kw", label: "System Size (kW)", kind: "number" },
    { key: "rate_per_kwh", label: "Utility Rate ($/kWh)", kind: "number", placeholder: "0.30" },
    { key: "production_kwh_per_kw_month", label: "Production (kWh/kW/month)", kind: "number", placeholder: "120" },
    { key: "commission_per_watt", label: "Commission ($/W, partner terms)", kind: "number", help: "Leave blank if partner terms are not confirmed" },
  ],
  repair_quote: [
    { key: "labor_hours", label: "Labor Hours", kind: "number", placeholder: "1" },
    { key: "labor_rate", label: "Labor Rate ($/hr)", kind: "number", placeholder: "45" },
    { key: "parts_cost", label: "Parts Cost — screen by model ($)", kind: "number" },
  ],
  merchant_margin: [
    { key: "sale_price", label: "Sale Price ($)", kind: "number" },
    { key: "cost", label: "Merchant Cost ($)", kind: "number" },
    { key: "commission_pct", label: "Commission %", kind: "number", placeholder: "10" },
    { key: "shipping", label: "Shipping Charged ($)", kind: "number" },
  ],
  project_quote: [
    { key: "base_price", label: "Base Price ($)", kind: "number", placeholder: "250", help: "Website build default: $250 total" },
    { key: "addons", label: "Add-ons ($)", kind: "number" },
    { key: "deposit", label: "Deposit ($)", kind: "number", placeholder: "50" },
  ],
  referral_bonus: [
    { key: "product", label: "SoFi Product / Lane", kind: "select",
      options: ["Banking", "Coach", "Invest", "Crypto", "Medical/Dental Refi", "Student Refi", "Personal Loan", "Private Student Loan"] },
    { key: "deposit_amount", label: "Friend Deposit — Banking ($)", kind: "number" },
    { key: "boosted", label: "Boosted Standard (SoFi Plus / direct deposit / $5k+)", kind: "boolean" },
    { key: "funding_channel", label: "Funding Channel", kind: "text", placeholder: "ach / direct_deposit / wire (P2P/FedNow ineligible)" },
  ],
  generic_quote: [
    { key: "amount", label: "Amount ($)", kind: "number" },
  ],
};

const num = (inputs: Record<string, any>, ...keys: string[]): number | null => {
  for (const k of keys) {
    const v = inputs?.[k];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(String(v).replace(/[$,]/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return null;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const out = (key: string, label: string, value: number | null, unit: CalculatorOutput["unit"] = "usd"): CalculatorOutput =>
  ({ key, label, value: value === null ? null : round2(value), unit });

/** Referrer payout per SoFi lane (verified Nov 15, 2026 — re-verify).
 *  Banking is tiered and computed by sofiBankingEstimate instead. */
const SOFI_LANE_PAYOUT: Record<string, { value: number; unit: CalculatorOutput["unit"]; note: string }> = {
  coach: { value: 1000, unit: "points", note: "1,000 rewards points ($10 value) — points, not cash." },
  invest: { value: 50, unit: "usd", note: "$50 cash into Active Investing. Invite link missing — info only until owner supplies it." },
  crypto: { value: 50, unit: "sofid", note: "$50 in SOFID (stablecoin, not FDIC-insured)." },
  medical_student_refi: { value: 1000, unit: "usd", note: "$1,000 referrer / $1,000 friend cash." },
  student_refi: { value: 500, unit: "usd", note: "$500 referrer / $300 friend cash (asymmetric)." },
  personal_loan: { value: 300, unit: "usd", note: "$300 referrer / $300 friend cash. Suitability first — never push debt for a bonus." },
  private_student_loan: { value: 300, unit: "usd", note: "$300 referrer / $300 friend cash." },
};
const SOFI_PRODUCT_KEYS: Record<string, string> = {
  banking: "banking", coach: "coach", invest: "invest", crypto: "crypto",
  "medical/dental refi": "medical_student_refi", medical_student_refi: "medical_student_refi",
  "student refi": "student_refi", student_refi: "student_refi",
  "personal loan": "personal_loan", personal_loan: "personal_loan",
  "private student loan": "private_student_loan", private_student_loan: "private_student_loan",
};

export function computeProgramCalculator(
  formulaKey: string,
  inputs: Record<string, any> = {},
): CalculatorResult {
  const assumptions: string[] = [];
  const warnings: string[] = [];
  const key = String(formulaKey || "generic_quote").trim();

  switch (key) {
    case "mao": {
      const arv = num(inputs, "arv") ?? 0;
      const repairs = num(inputs, "repairs", "repair_estimate") ?? 0;
      const fee = num(inputs, "assignment_fee", "assignmentFee") ?? 0;
      const pct = num(inputs, "buyer_pct", "buyerPct") ?? 70;
      if (num(inputs, "buyer_pct", "buyerPct") === null) assumptions.push("Buyer pays 70% of ARV (default) — confirm the buyer's actual %.");
      const mao = arv * (pct / 100) - repairs;
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("mao", "MAO (max allowable offer)", mao), out("offer_price", "Max Seller Price (MAO − assignment fee)", mao - fee)] };
    }
    case "job_quote": {
      const materials = num(inputs, "materials") ?? 0;
      let labor = num(inputs, "job_value", "jobValue");
      if (labor === null) {
        const hours = num(inputs, "labor_hours", "laborHours") ?? 0;
        const rate = num(inputs, "labor_rate", "laborRate") ?? 0;
        labor = hours * rate;
        if (hours && rate) assumptions.push(`Labor = ${hours}h × $${rate}/hr.`);
      }
      const quote = labor + materials;
      let leadFee = num(inputs, "lead_fee", "leadFee");
      const leadFeePct = num(inputs, "lead_fee_pct", "leadFeePct");
      if (leadFee === null && leadFeePct !== null) leadFee = quote * (leadFeePct / 100);
      if (leadFee === null) { leadFee = 0; assumptions.push("No lead fee entered — pro payout equals the full quote."); }
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("quote", "Quote (labor + materials)", quote),
          out("pro_payout", "Pro / Provider Payout (quote − lead fee)", quote - leadFee),
          out("affiliate_split", "Lead Fee / Affiliate Split", leadFee)] };
    }
    case "solar_estimate": {
      const bill = num(inputs, "utility_bill", "utilityBill", "monthlyBill") ?? 0;
      const kw = num(inputs, "system_size_kw", "systemSizeKw") ?? 0;
      let rate = num(inputs, "rate_per_kwh", "ratePerKwh");
      if (rate === null) { rate = 0.30; assumptions.push("Utility rate assumed $0.30/kWh — replace with the homeowner's actual rate."); }
      let production = num(inputs, "production_kwh_per_kw_month", "productionKwhPerKwMonth");
      if (production === null) { production = 120; assumptions.push("Production assumed 120 kWh per kW per month — actual output varies by roof, shade and season."); }
      const monthlyKwh = kw * production;
      const savings = Math.min(bill, monthlyKwh * rate);
      if (bill > 0 && monthlyKwh * rate > bill) assumptions.push("Savings capped at the current monthly bill (no export credit assumed).");
      const perWatt = num(inputs, "commission_per_watt", "commissionPerWatt");
      let commission: number | null = null;
      if (perWatt !== null) commission = kw * 1000 * perWatt;
      else warnings.push("Commission unknown — partner $/W terms not entered (TBD by partner plan). Signed ≠ paid; commission pays per partner milestone.");
      warnings.push("Estimate only — never promise savings or eligibility; partner proposal governs.");
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("monthly_production_kwh", "Est. Monthly Production", monthlyKwh, "kwh"),
          out("savings_estimate", "Est. Monthly Bill Savings", savings),
          out("annual_savings_estimate", "Est. Annual Savings", savings * 12),
          out("commission_estimate", "Commission Estimate", commission)] };
    }
    case "repair_quote": {
      const hours = num(inputs, "labor_hours", "laborHours") ?? 1;
      let rate = num(inputs, "labor_rate", "laborRate");
      if (rate === null) { rate = 45; assumptions.push("Labor at $45/hr (program rate)."); }
      const parts = num(inputs, "parts_cost", "partsCost");
      if (parts === null) warnings.push("Parts cost not entered — screen is priced by model, never flat. Quote is labor-only until the part is priced.");
      const labor = hours * rate;
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("labor", `Labor (${hours}h × $${rate}/hr)`, labor),
          out("parts", "Parts", parts),
          out("quote", "Quote Total", labor + (parts ?? 0)),
          out("deposit", "Deposit Due at Approval (parts cost)", parts)] };
    }
    case "merchant_margin": {
      const sale = num(inputs, "sale_price", "salePrice", "price") ?? 0;
      const cost = num(inputs, "cost") ?? 0;
      const shipping = num(inputs, "shipping") ?? 0;
      let pct = num(inputs, "commission_pct", "commissionPct");
      if (pct === null) { pct = 10; assumptions.push("Commission 10% (program default)."); }
      assumptions.push("Commission computed on item price only (shipping excluded) — commission base is an open decision; confirm before payout.");
      assumptions.push("Payout releases after delivery + dispute window + rank hold (7→5→3 days).");
      const commission = sale * (pct / 100);
      const payout = sale + shipping - commission;
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("margin", "Gross Margin (sale − cost)", sale - cost),
          out("commission_10pct", `Commission (${pct}%)`, commission),
          out("payout", "Merchant Payout (sale + shipping − commission)", payout),
          out("merchant_profit", "Merchant Profit (payout − cost)", payout - cost)] };
    }
    case "project_quote": {
      let base = num(inputs, "base_price", "basePrice");
      if (base === null) { base = 250; assumptions.push("Base price $250 (website build total — confirm $250 is the total, decision D1). AI receptionist/content pricing is OPEN; do not quote invented prices."); }
      const addonsRaw = inputs?.addons;
      const addons = Array.isArray(addonsRaw)
        ? addonsRaw.reduce((sum: number, v: any) => sum + (Number(v) || 0), 0)
        : num(inputs, "addons") ?? 0;
      let deposit = num(inputs, "deposit");
      if (deposit === null) { deposit = 50; assumptions.push("Deposit $50 (website build); no build before deposit, no launch before final payment."); }
      const quote = base + addons;
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("quote", "Project Quote", quote),
          out("deposit", "Deposit Due", Math.min(deposit, quote)),
          out("balance", "Balance on Acceptance", Math.max(0, quote - deposit))] };
    }
    case "referral_bonus": {
      const productRaw = String(inputs?.product || "Banking").trim().toLowerCase();
      const lane = SOFI_PRODUCT_KEYS[productRaw] || "banking";
      warnings.push("Estimate only — SoFi terms govern; re-verify before quoting. Disclose the referral connection before sharing any link. Cap $10,000/person/year across all lanes; cash/points/SOFID/stock are separate ledgers.");
      if (lane === "banking") {
        const estimate = sofiBankingEstimate({
          depositUsd: num(inputs, "deposit_amount", "depositAmount", "deposit") ?? 0,
          boosted: inputs?.boosted === true || String(inputs?.boosted).toLowerCase() === "true",
          fundingChannel: inputs?.funding_channel || inputs?.fundingChannel,
        });
        return { formulaKey: key, assumptions, warnings: [...warnings, ...estimate.warnings],
          outputs: [
            ...estimate.lines.map(l => out(l.key, `${l.label} — ${l.timing}`, l.amountUsd)),
            out("bonus_estimate", "Total Referrer Bonus Estimate", estimate.totalReferrerUsd),
          ] };
      }
      const payout = SOFI_LANE_PAYOUT[lane];
      assumptions.push(payout.note);
      return { formulaKey: key, assumptions, warnings,
        outputs: [out("bonus_estimate", "Referrer Bonus Estimate", payout.value, payout.unit)] };
    }
    default: {
      const amount = num(inputs, "amount", "quote", "price") ?? 0;
      warnings.push(`No formula implemented for "${key}" — showing the entered amount only.`);
      return { formulaKey: key, assumptions, warnings, outputs: [out("quote", "Quote", amount)] };
    }
  }
}

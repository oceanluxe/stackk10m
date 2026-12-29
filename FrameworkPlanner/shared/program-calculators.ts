// Per-program calculator math (Dec 29, 2026 program-matching fix).
// Every non-wholesaling program used to render the wholesaling MAO page
// under a service label. The formulas below are the real service math for
// each seed `calculator.formulaKey` in shared/programs.ts; wholesaling
// keeps its existing underwriting calculator (shared/underwriting.ts) and
// the `mao` entry here is only the simple cross-check form of it.
//
// Honesty rules: every result is an ESTIMATE. Rates that are not on file
// (solar partner commission, affiliate %, AI/content add-on prices, SoFi
// non-Banking amounts) are user-entered inputs defaulting to 0 / unknown —
// never invented. Unknown outputs are null, not a guessed number.
import { sofiBankingEstimate } from "./program-depth.js";

export type CalculatorFieldType = "money" | "number" | "percent" | "select" | "boolean";
export type CalculatorField = {
  key: string; label: string; type: CalculatorFieldType;
  defaultValue?: number | string | boolean;
  options?: { value: string; label: string }[];
  help?: string;
};
export type CalculatorOutput = {
  key: string; label: string;
  /** null = unknown / not on file — rendered as "No data", never invented. */
  value: number | null;
  format: "money" | "percent" | "days" | "number" | "text";
  text?: string;
};
export type CalculatorResult = {
  formulaKey: string; estimate: true; label: string;
  outputs: CalculatorOutput[]; warnings: string[];
};
export type CalculatorSpec = {
  formulaKey: string; label: string; description: string;
  fields: CalculatorField[];
};

const num = (v: unknown): number => {
  const n = typeof v === "string" ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const money = (key: string, label: string, value: number | null): CalculatorOutput =>
  ({ key, label, value: value === null ? null : Math.round(value * 100) / 100, format: "money" });

export const REPAIR_HOURLY_RATE_USD = 45;
export const MERCHANT_COMMISSION_PCT = 10;
export const MERCHANT_HOLD_DAYS_BY_RANK = [7, 5, 3] as const;
export const WEBSITE_DEPOSIT_USD = 50;
export const WEBSITE_BUILD_TOTAL_USD = 250;

export const CALCULATOR_SPECS: Record<string, CalculatorSpec> = {
  mao: {
    formulaKey: "mao", label: "Playground / MAO (EST)",
    description: "Wholesaling maximum allowable offer cross-check. The full underwriting calculator remains the wholesaling page.",
    fields: [
      { key: "arv", label: "ARV ($)", type: "money" },
      { key: "repairs", label: "Repairs ($)", type: "money" },
      { key: "assignment_fee", label: "Assignment fee ($)", type: "money", defaultValue: 10000 },
      { key: "discount_pct", label: "Target discount (% of ARV)", type: "percent", defaultValue: 30,
        help: "70% rule = 30% discount before repairs and fee." },
    ],
  },
  job_quote: {
    formulaKey: "job_quote", label: "Job Quote (EST)",
    description: "Customer job price minus materials, lead fee and any affiliate split agreed before routing.",
    fields: [
      { key: "job_value", label: "Job price to customer (EST $)", type: "money" },
      { key: "materials", label: "Materials cost ($)", type: "money" },
      { key: "lead_fee", label: "Lead / platform fee ($)", type: "money" },
      { key: "affiliate_pct", label: "Affiliate split (% — 0 if none agreed)", type: "percent",
        help: "Affiliate bonus must be agreed before routing; 0 means none on file." },
    ],
  },
  solar_estimate: {
    formulaKey: "solar_estimate", label: "Solar Estimate (EST)",
    description: "Bill-offset estimate from entered production/rate assumptions. Partner commission terms are TBD — enter the partner rate, it is never assumed.",
    fields: [
      { key: "utility_bill", label: "Monthly utility bill ($)", type: "money" },
      { key: "system_size_kw", label: "System size (kW)", type: "number" },
      { key: "est_monthly_production_kwh", label: "Est. monthly production (kWh)", type: "number",
        help: "From the partner proposal/site survey — not estimated here." },
      { key: "utility_rate_per_kwh", label: "Utility rate ($/kWh)", type: "number" },
      { key: "commission_per_kw", label: "Partner commission ($/kW — 0 if terms unknown)", type: "money",
        help: "Solar partner terms are TBD per program definition." },
    ],
  },
  referral_bonus: {
    formulaKey: "referral_bonus", label: "Bonus Estimate (EST)",
    description: "SoFi referral bonus estimate. Banking uses the tier/hold math on file; other lanes pay in points/SOFID/stock or tiered cash and are never blended into a cash figure here.",
    fields: [
      { key: "product", label: "Product lane", type: "select", defaultValue: "Banking",
        options: ["Banking", "Coach", "Invest", "Crypto", "Medical/Dental Refi", "Student Refi", "Personal Loan", "Private Student Loan"]
          .map(v => ({ value: v, label: v })) },
      { key: "deposit_amount", label: "Friend deposit / funding ($)", type: "money",
        help: "Banking: deposit in the 25-day window ($10 terms minimum, $50 advised)." },
      { key: "hold_maintained", label: "Balance maintained 90 days ($, Banking Additional)", type: "money" },
      { key: "funding_channel", label: "Funding channel", type: "select", defaultValue: "ach",
        options: [
          { value: "ach", label: "ACH from own bank" }, { value: "direct_deposit", label: "Direct deposit" },
          { value: "debit", label: "Instant debit" }, { value: "wire", label: "Wire" },
          { value: "zelle", label: "Zelle (ineligible)" }, { value: "venmo", label: "Venmo (ineligible)" },
          { value: "cash_app", label: "Cash App (ineligible)" }, { value: "fednow", label: "FedNow (ineligible)" },
        ] },
      { key: "boosted", label: "Boosted Banking offer", type: "boolean" },
    ],
  },
  repair_quote: {
    formulaKey: "repair_quote", label: "Repair Quote (EST)",
    description: "Labor at $45/hr plus parts. Screen/part price is by model — confirm part cost with the supplier before quoting firm.",
    fields: [
      { key: "labor_hours", label: "Labor (hours)", type: "number" },
      { key: "parts_cost", label: "Parts cost ($, by model)", type: "money" },
      { key: "hourly_rate", label: "Hourly rate ($)", type: "money", defaultValue: REPAIR_HOURLY_RATE_USD },
    ],
  },
  merchant_margin: {
    formulaKey: "merchant_margin", label: "Margin / Commission (EST)",
    description: "10% commission default; merchant payout releases after delivery (and authentication for Wear & Goods) plus the rank hold.",
    fields: [
      { key: "sale_price", label: "Sale price ($)", type: "money" },
      { key: "cost", label: "Merchant cost ($)", type: "money" },
      { key: "commission_pct", label: "Commission (%)", type: "percent", defaultValue: MERCHANT_COMMISSION_PCT },
      { key: "hold_days", label: "Payout hold (by rank)", type: "select", defaultValue: "7",
        options: [
          { value: "7", label: "7 days (starting rank)" },
          { value: "5", label: "5 days (mid rank)" },
          { value: "3", label: "3 days (top rank)" },
        ] },
    ],
  },
  project_quote: {
    formulaKey: "project_quote", label: "Project Quote (EST)",
    description: "Website build $50 deposit / $250 total. AI receptionist and content pricing is OPEN — only add add-ons with an approved price.",
    fields: [
      { key: "base_price", label: "Base price ($)", type: "money", defaultValue: WEBSITE_BUILD_TOTAL_USD },
      { key: "addons", label: "Approved add-ons ($)", type: "money",
        help: "AI/content pricing is OPEN; leave 0 until a price is approved." },
      { key: "deposit", label: "Deposit due to start ($)", type: "money", defaultValue: WEBSITE_DEPOSIT_USD },
    ],
  },
};

export function calculatorSpec(formulaKey: string): CalculatorSpec | null {
  return CALCULATOR_SPECS[formulaKey] || null;
}

function mao(inputs: Record<string, unknown>): CalculatorResult {
  const arv = num(inputs.arv), repairs = num(inputs.repairs), fee = num(inputs.assignment_fee);
  const discount = num(inputs.discount_pct) || 30;
  const offer = arv * (1 - discount / 100) - repairs - fee;
  const warnings = ["EST cross-check only — use the full underwriting calculator for strategy, financing and hold costs."];
  if (arv <= 0) warnings.push("Enter an ARV to estimate an offer.");
  if (arv > 0 && offer <= 0) warnings.push("MAO is at or below $0 at these inputs — no room for repairs plus fee.");
  return { formulaKey: "mao", estimate: true, label: CALCULATOR_SPECS.mao.label, warnings,
    outputs: [money("mao", "MAO / max offer (EST)", arv > 0 ? offer : null),
      money("offer_price", "Offer price ceiling (EST)", arv > 0 ? offer : null)] };
}

function jobQuote(inputs: Record<string, unknown>): CalculatorResult {
  const job = num(inputs.job_value), materials = num(inputs.materials);
  const leadFee = num(inputs.lead_fee), affiliatePct = num(inputs.affiliate_pct);
  const affiliate = job * affiliatePct / 100;
  const payout = job - materials - leadFee - affiliate;
  const warnings = ["EST only — the pro/provider confirms the final job price before booking."];
  if (affiliatePct <= 0) warnings.push("No affiliate split entered: affiliate bonus must be agreed before routing, never assumed.");
  if (job > 0 && payout < 0) warnings.push("Pro payout is negative at these inputs — materials/fees exceed the job price.");
  return { formulaKey: "job_quote", estimate: true, label: CALCULATOR_SPECS.job_quote.label, warnings,
    outputs: [money("quote", "Quote to customer (EST)", job),
      money("affiliate_split", "Affiliate split (EST)", affiliate),
      money("pro_payout", "Pro / provider payout after materials & fees (EST)", payout)] };
}

function solarEstimate(inputs: Record<string, unknown>): CalculatorResult {
  const bill = num(inputs.utility_bill), kw = num(inputs.system_size_kw);
  const production = num(inputs.est_monthly_production_kwh), rate = num(inputs.utility_rate_per_kwh);
  const commissionPerKw = num(inputs.commission_per_kw);
  const warnings = [
    "EST only — never quote guaranteed savings or eligibility; partner proposal governs.",
    "Closed = commission actually paid by the solar partner; signed ≠ paid.",
  ];
  const hasProduction = production > 0 && rate > 0;
  if (!hasProduction) warnings.push("Savings unknown: enter estimated production (kWh) and utility rate from the partner proposal — not estimated here.");
  if (commissionPerKw <= 0) warnings.push("Commission unknown: partner terms are TBD — enter the partner $/kW rate when on file.");
  const monthlySavings = hasProduction ? Math.min(bill > 0 ? bill : Infinity, production * rate) : null;
  return { formulaKey: "solar_estimate", estimate: true, label: CALCULATOR_SPECS.solar_estimate.label, warnings,
    outputs: [
      money("savings_estimate", "Monthly bill offset (EST, capped at bill)", monthlySavings),
      money("annual_savings_estimate", "Annual bill offset (EST)", monthlySavings === null ? null : monthlySavings * 12),
      { key: "bill_offset_pct", label: "Bill offset (EST)", format: "percent",
        value: monthlySavings === null || bill <= 0 ? null : Math.round(monthlySavings / bill * 1000) / 10 },
      money("commission_estimate", "Partner commission (EST)", commissionPerKw > 0 && kw > 0 ? kw * commissionPerKw : null),
    ] };
}

/** Non-Banking SoFi lanes: headline terms on file (verified Nov 15, 2026 in
 *  program definitions) are shown as text in their own currency — never
 *  converted to or blended with a cash estimate. Loan tier mapping per lane
 *  is not on file, so no per-lane amount is assigned. */
const SOFI_NON_BANKING_NOTES: Record<string, string> = {
  "Coach": "1,000 points ($10 value) per terms on file — points, not cash. Coach + Banking both require the friend's first SoFi product; never promise both.",
  "Invest": "$50 + stock claw per terms on file; invite link missing (info-only). Friend reward is stock, not cash.",
  "Crypto": "$50 / $25 in SOFID per terms on file — SOFID, not cash; 30-day single purchase ≥$25.",
};
function referralBonus(inputs: Record<string, unknown>): CalculatorResult {
  const product = String(inputs.product || "Banking");
  if (product !== "Banking") {
    const note = SOFI_NON_BANKING_NOTES[product]
      || "Loan lanes pay tiered bonuses ($1,000/$500/$300 tiers on file; per-lane mapping not on file) after funding + 90-day good standing. Do not quote a lane amount until current terms are verified.";
    return { formulaKey: "referral_bonus", estimate: true, label: CALCULATOR_SPECS.referral_bonus.label,
      warnings: ["EST only — re-verify current SoFi terms before quoting any amount. Disclose the referral connection before sending a link; no self-referral, no compensating referees."],
      outputs: [
        { key: "bonus_estimate", label: `${product} bonus (EST)`, value: null, format: "text", text: note },
      ] };
  }
  const deposit = num(inputs.deposit_amount);
  const hold = num(inputs.hold_maintained);
  const est = sofiBankingEstimate({
    depositUsd: deposit, boosted: inputs.boosted === true || inputs.boosted === "true",
    fundingChannel: String(inputs.funding_channel || "ach"),
    holdMaintainedUsd: hold > 0 ? hold : undefined,
  });
  return { formulaKey: "referral_bonus", estimate: true, label: CALCULATOR_SPECS.referral_bonus.label,
    warnings: est.warnings,
    outputs: [
      ...est.lines.map(l => money(l.key, `${l.label} (EST) — ${l.timing}`, l.amountUsd)),
      money("bonus_estimate", "Total referrer bonus (EST, separate payments)", est.totalReferrerUsd),
    ] };
}

function repairQuote(inputs: Record<string, unknown>): CalculatorResult {
  const hours = num(inputs.labor_hours), parts = num(inputs.parts_cost);
  const rate = num(inputs.hourly_rate) || REPAIR_HOURLY_RATE_USD;
  const labor = hours * rate;
  const warnings = [
    "EST only — screen/part price is by model, never flat; confirm part cost and availability with Logical Wireless before a firm quote.",
    "Nothing is opened before the customer approves the quote and deposit gate.",
  ];
  if (parts <= 0) warnings.push("No parts cost entered — quote is labor only.");
  return { formulaKey: "repair_quote", estimate: true, label: CALCULATOR_SPECS.repair_quote.label, warnings,
    outputs: [money("labor", `Labor (${hours}h × $${rate}/hr) (EST)`, labor),
      money("parts", "Parts (EST)", parts),
      money("quote", "Quote total (EST)", labor + parts)] };
}

function merchantMargin(inputs: Record<string, unknown>): CalculatorResult {
  const sale = num(inputs.sale_price), cost = num(inputs.cost);
  const pct = inputs.commission_pct === undefined || inputs.commission_pct === "" ? MERCHANT_COMMISSION_PCT : num(inputs.commission_pct);
  const holdDays = MERCHANT_HOLD_DAYS_BY_RANK.includes(num(inputs.hold_days) as 7)
    ? num(inputs.hold_days) : 7;
  const commission = sale * pct / 100;
  const warnings = [
    "EST only — commission base (gross vs net) and hold-clock start are open decisions; gross sale price assumed here.",
    "Closed = payout released after delivery (plus authentication for Wear & Goods) and the rank hold — not when the order is placed.",
  ];
  if (sale > 0 && sale - cost < 0) warnings.push("Sale price is below merchant cost — negative margin.");
  return { formulaKey: "merchant_margin", estimate: true, label: CALCULATOR_SPECS.merchant_margin.label, warnings,
    outputs: [money("margin", "Merchant margin before commission (EST)", sale - cost),
      money("commission_10pct", `Commission ${pct}% (EST)`, commission),
      money("merchant_payout", "Merchant payout after commission (EST)", sale - commission),
      { key: "hold_days", label: "Payout hold after delivery/authentication", value: holdDays, format: "days" }] };
}

function projectQuote(inputs: Record<string, unknown>): CalculatorResult {
  const base = inputs.base_price === undefined || inputs.base_price === "" ? WEBSITE_BUILD_TOTAL_USD : num(inputs.base_price);
  const addons = num(inputs.addons);
  const depositInput = inputs.deposit === undefined || inputs.deposit === "" ? WEBSITE_DEPOSIT_USD : num(inputs.deposit);
  const quote = base + addons;
  const deposit = Math.min(depositInput, quote);
  const warnings = [
    "EST only — website $50 deposit / $250 total is the defined offer; confirm before quoting a different base.",
    "AI receptionist / content pricing is OPEN — add-ons only at an approved price, never invented.",
    "No launch or file release before final payment clears (closed = paid).",
  ];
  if (depositInput > quote) warnings.push("Deposit capped at the quote total.");
  return { formulaKey: "project_quote", estimate: true, label: CALCULATOR_SPECS.project_quote.label, warnings,
    outputs: [money("quote", "Project quote total (EST)", quote),
      money("deposit", "Deposit due to start (EST)", deposit),
      money("balance", "Balance due before launch (EST)", quote - deposit)] };
}

const RUNNERS: Record<string, (inputs: Record<string, unknown>) => CalculatorResult> = {
  mao, job_quote: jobQuote, solar_estimate: solarEstimate,
  referral_bonus: referralBonus, repair_quote: repairQuote,
  merchant_margin: merchantMargin, project_quote: projectQuote,
};

export function runProgramCalculator(
  formulaKey: string, inputs: Record<string, unknown> = {},
): CalculatorResult {
  const run = RUNNERS[formulaKey];
  if (!run) {
    return { formulaKey, estimate: true, label: "Calculator (EST)", outputs: [],
      warnings: [`No calculator formula "${formulaKey}" is defined — unknown, not estimated.`] };
  }
  return run(inputs || {});
}

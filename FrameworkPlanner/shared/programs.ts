// Multi-program sales tool: Luxe RM is the selling foundation; a program is
// a sales workspace (GoHighLevel sub-account pattern) on the tenant tier /
// branding foundation in shared/tenant.ts. One sign-in, switch programs.
// Closed = paid, per program pay path. Unknown = no-data, never invented.
import { EXTERNAL_FEATURES, FEATURE_LABELS, INTERNAL_FEATURES, type TenantTier } from "./tenant.js";
import { SEED_PROGRAM_DEFINITIONS, programDefinitionCompleteness, tbdProgramDefinition, type ProgramDefinition } from "./program-definitions.js";
import { PROGRAM_DEPTH, mainPipeline, type ProgramDepth } from "./program-depth.js";
export { PROGRAM_DEPTH, SOFI_LANES, SOFI_CONFLICTS, SOFI_STACK_ORDER, depthForProgram, mainPipeline, validateStageAdvance, countByProgramStage, sofiBankingEstimate, type ProgramDepth } from "./program-depth.js";
export { PROGRAM_DEFINITION_POINTS, programDefinitionCompleteness, type ProgramDefinition, type ProgramPointKey } from "./program-definitions.js";

// ── Phase A universal framework (Dec 14, 2026) ─────────────────────────────
// Same universal pages/data for every business; a program is configuration
// (labels, fields, stages, scripts, scoring, modules) re-skinning them.
// Rule: a business-specific label in page code is a bug — it lives here.
export const UNIVERSAL_PAGES = ["dashboard","leads","pipeline","partners","tasks","campaigns","documents","calculator","metrics","settings","contacts","scripts","automations","enrichment"] as const;
export type UniversalPage = typeof UNIVERSAL_PAGES[number];
export type ProgramLabels = Record<UniversalPage,string> & {
  lead:string; opportunity:string; partner:string; asset:string; contact:string; value:string; score:string;
};
export const UNIVERSAL_LABELS: ProgramLabels = {
  dashboard:"Dashboard", leads:"Leads", pipeline:"Pipeline", partners:"Partners", tasks:"Tasks",
  campaigns:"Campaigns", documents:"Documents", calculator:"Calculator", metrics:"Metrics",
  settings:"Settings", contacts:"Contacts", scripts:"Scripts", automations:"Automations", enrichment:"Enrichment",
  lead:"Lead", opportunity:"Opportunity", partner:"Partner", asset:"Asset", contact:"Contact", value:"Value", score:"Score",
};
export const PROGRAM_MODULES = ["dialer","field_capture","listings","calculator","assets","documents","payments","campaigns","enrichment","inventory"] as const;
export type ProgramModule = typeof PROGRAM_MODULES[number];
export type ProgramModules = Record<ProgramModule,boolean>;
// Payments page is a Phase E placeholder: off for every program until then.
export const DEFAULT_MODULES: ProgramModules = { dialer:true, field_capture:false, listings:false, calculator:true, assets:true, documents:true, payments:false, campaigns:false, enrichment:true, inventory:false };
const MODULE_TIER_FEATURE: Partial<Record<ProgramModule,string>> = {
  dialer:"dialer", field_capture:"field_mode", calculator:"playground", documents:"contracts",
  campaigns:"campaigns", enrichment:"ai_enrichment",
};
export type CustomFieldType = "text"|"number"|"money"|"date"|"select"|"boolean"|"phone"|"email";
export type CustomFieldEntity = "lead"|"opportunity"|"partner";
export type CustomFieldDef = { entity:CustomFieldEntity; key:string; label:string; type:CustomFieldType;
  required?:boolean; options?:string[]; showInList?:boolean; showInDetail?:boolean };
export const CUSTOM_FIELD_TYPES: CustomFieldType[] = ["text","number","money","date","select","boolean","phone","email"];
/** Admin-defined custom fields cap: external $50 package capped, internal roomy. */
export const EXTERNAL_CUSTOM_FIELD_CAP = 10;
export const INTERNAL_CUSTOM_FIELD_CAP = 100;
export function customFieldCap(tier: TenantTier): number {
  return tier === "external" ? EXTERNAL_CUSTOM_FIELD_CAP : INTERNAL_CUSTOM_FIELD_CAP;
}

// ── Pricing / plan / entitlement truth ─────────────────────────────────────
// One price story everywhere (public page, signup, billing): external is
// $50/month PER PROGRAM, internal (Ocean Luxe) is free, white label is
// optional (never forced, never a separate charge in this structure), and
// the AI assistant is included on both tiers. A program whose definition
// is incomplete, or whose public offer/rate still carries an undefined
// marker (DRAFT/TBD/OPEN), is NOT purchasable: it is not_yet_available
// until an admin defines it. Unknown = not available, never invented.
export const EXTERNAL_PROGRAM_MONTHLY_PRICE_USD = 50;
export const INTERNAL_PROGRAM_MONTHLY_PRICE_USD = 0;
export type PlanTierId = TenantTier;
export const ENTITLEMENT_KEYS = [
  "leads","opportunities","relas","playground","contracts","esign","campaigns",
  "mailer","field_mode","buyers","dialer","rvm","skip_trace","comps",
  "buyer_match","ai_enrichment","automations","white_label","ai_assistant",
] as const;
export type EntitlementKey = typeof ENTITLEMENT_KEYS[number];
export const ENTITLEMENT_LABELS: Record<EntitlementKey,string> = {
  ...(FEATURE_LABELS as Record<string,string>),
  ai_assistant: "AI assistant",
} as Record<EntitlementKey,string>;
export type ProgramPlan = {
  id: PlanTierId; label: string; monthlyPriceUsd: number; currency: "USD";
  /** null = no recurring charge (internal free). */
  billingInterval: "month" | null;
  /** External price is per program, not per seat or per workspace bundle. */
  perProgram: boolean;
  whiteLabel: "optional"; aiAssistantIncluded: true; customFieldCap: number;
  entitlements: Record<EntitlementKey, boolean>;
};
const planEntitlements = (features: Record<string,boolean>): Record<EntitlementKey,boolean> =>
  Object.fromEntries(ENTITLEMENT_KEYS.map(k => [k, k === "ai_assistant" ? true : features[k] === true])) as Record<EntitlementKey,boolean>;
export const PROGRAM_PLANS: Record<PlanTierId, ProgramPlan> = {
  internal: { id:"internal", label:"Internal (Ocean Luxe)", monthlyPriceUsd:INTERNAL_PROGRAM_MONTHLY_PRICE_USD,
    currency:"USD", billingInterval:null, perProgram:false, whiteLabel:"optional",
    aiAssistantIncluded:true, customFieldCap:INTERNAL_CUSTOM_FIELD_CAP,
    entitlements:planEntitlements(INTERNAL_FEATURES) },
  external: { id:"external", label:"External", monthlyPriceUsd:EXTERNAL_PROGRAM_MONTHLY_PRICE_USD,
    currency:"USD", billingInterval:"month", perProgram:true, whiteLabel:"optional",
    aiAssistantIncluded:true, customFieldCap:EXTERNAL_CUSTOM_FIELD_CAP,
    entitlements:planEntitlements(EXTERNAL_FEATURES) },
};
export function planForTier(tier: TenantTier): ProgramPlan { return PROGRAM_PLANS[tier]; }

/** Billing lifecycle for one program subscription. `not_configured` = no
 *  Stripe subscription exists yet (the honest default for external);
 *  `internal_free` = internal tier, never billed. Stripe ids stay null
 *  until a real checkout/webhook supplies them — never invented. */
export type BillingStatus =
  | "not_configured" | "incomplete" | "trialing" | "active"
  | "past_due" | "canceled" | "internal_free" | "not_yet_available";
export type ProgramBillingState = {
  programSlug: string; planTier: PlanTierId; status: BillingStatus;
  stripeCustomerId: string | null; stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean;
};
export function defaultBillingState(programSlug: string, planTier: PlanTierId): ProgramBillingState {
  return { programSlug, planTier, status: planTier === "internal" ? "internal_free" : "not_configured",
    stripeCustomerId:null, stripeSubscriptionId:null, currentPeriodEnd:null, cancelAtPeriodEnd:false };
}
const BILLING_ACTIVE_STATUSES: BillingStatus[] = ["active","trialing","internal_free"];
export function billingStatusIsActive(status: BillingStatus | null | undefined): boolean {
  return status != null && BILLING_ACTIVE_STATUSES.includes(status);
}

export type ProgramAvailability = "available" | "not_yet_available";
export type ProgramPricing = {
  availability: ProgramAvailability;
  /** Public-safe reason when not available; null when available. */
  availabilityReason: string | null;
  /** True only when an external customer may start signup/checkout. */
  purchasable: boolean;
  currency: "USD"; externalMonthlyPriceUsd: number; internalMonthlyPriceUsd: 0;
  billingInterval: "month"; perProgram: true;
  whiteLabel: "optional"; aiAssistantIncluded: true; planTiers: PlanTierId[];
};
const UNDEFINED_PUBLIC_MARKER = /\b(DRAFT|TBD|OPEN)\b/;
export function hasUndefinedPublicMarker(text: unknown): boolean {
  return UNDEFINED_PUBLIC_MARKER.test(String(text || ""));
}
const NOT_AVAILABLE_REASON = "Part of this program is not defined yet, so it is not available for signup yet.";
/** Derive pricing/availability from a program's own fields. An explicit
 *  admin-set availability is respected; otherwise availability is derived
 *  from definition completeness + undefined markers in public copy. */
export function pricingForProgram(input: {
  offer?: string | null; sells?: string | null;
  commissionRule?: { rateLabel?: string | null; closedDefinition?: string | null } | null;
  definition?: Partial<ProgramDefinition> | null;
  monthlyPriceUsd?: number | null;
  pricing?: Partial<ProgramPricing> | null;
}): ProgramPricing {
  const externalMonthlyPriceUsd = Number.isFinite(Number(input.monthlyPriceUsd)) && Number(input.monthlyPriceUsd) > 0
    ? Number(input.monthlyPriceUsd) : EXTERNAL_PROGRAM_MONTHLY_PRICE_USD;
  // Derived truth first: an undefined program can never be marked
  // purchasable, and a stale not-yet-available state self-heals once the
  // definition/offer are actually defined. An admin hold is respected
  // only with a custom public reason.
  const undefinedProgram = !input.definition || programDefinitionCompleteness(input.definition).tbd > 0
    || hasUndefinedPublicMarker(input.offer) || hasUndefinedPublicMarker(input.sells)
    || hasUndefinedPublicMarker(input.commissionRule?.rateLabel)
    || hasUndefinedPublicMarker(input.commissionRule?.closedDefinition);
  const customReason = String(input.pricing?.availabilityReason || "").trim();
  const adminHold = input.pricing?.availability === "not_yet_available"
    && customReason.length > 0 && customReason !== NOT_AVAILABLE_REASON
    && !hasUndefinedPublicMarker(customReason);
  const availability: ProgramAvailability = undefinedProgram || adminHold ? "not_yet_available" : "available";
  const availabilityReason: string | null = availability === "available" ? null
    : adminHold && !undefinedProgram ? customReason : NOT_AVAILABLE_REASON;
  return { availability, availabilityReason, purchasable: availability === "available",
    currency:"USD", externalMonthlyPriceUsd, internalMonthlyPriceUsd:0,
    billingInterval:"month", perProgram:true, whiteLabel:"optional",
    aiAssistantIncluded:true, planTiers:["external","internal"] };
}
/** Pricing for a public/API program row, which may omit definition/pricing:
 *  fall back to the seed definition; an unknown, undefined program is
 *  not yet available rather than purchasable. */
export function publicProgramPricing(p: any): ProgramPricing {
  const seed = p?.slug ? seedProgram(String(p.slug)) : null;
  return pricingForProgram({
    offer: p?.offer ?? seed?.offer, sells: p?.sells ?? seed?.sells,
    commissionRule: p?.commissionRule ?? seed?.commissionRule,
    definition: p?.definition ?? seed?.definition ?? null,
    monthlyPriceUsd: p?.monthlyPriceUsd ?? seed?.monthlyPriceUsd,
    pricing: p?.pricing ?? seed?.pricing ?? null,
  });
}

export type EntitlementCheck = {
  allowed: boolean; entitlement: string; planTier: PlanTierId;
  reason: "included" | "not_in_plan" | "disabled_for_program" | "billing_inactive" | "unknown_entitlement";
};
/** The entitlement gate: plan tier ∩ program config ∩ (when supplied)
 *  billing status. Internal-free and active/trialing billing pass;
 *  not_configured/past_due/canceled external billing does not. Omitting
 *  billingStatus is a feature-only check (nav/module visibility). */
export function checkEntitlement(
  input: { planTier?: PlanTierId; tier?: TenantTier; program?: ProgramConfig | null; billingStatus?: BillingStatus | null },
  entitlement: string,
): EntitlementCheck {
  const planTier: PlanTierId = input.planTier || input.tier || "external";
  const base = { entitlement, planTier };
  if (!ENTITLEMENT_KEYS.includes(entitlement as EntitlementKey))
    return { ...base, allowed:false, reason:"unknown_entitlement" };
  const key = entitlement as EntitlementKey;
  if (!PROGRAM_PLANS[planTier].entitlements[key])
    return { ...base, allowed:false, reason:"not_in_plan" };
  if (input.program && key !== "ai_assistant"
      && programFeaturesForTier(input.program, planTier)[key] !== true)
    return { ...base, allowed:false, reason:"disabled_for_program" };
  if (input.billingStatus != null && !billingStatusIsActive(input.billingStatus))
    return { ...base, allowed:false, reason:"billing_inactive" };
  return { ...base, allowed:true, reason:"included" };
}
export function hasEntitlement(
  input: { planTier?: PlanTierId; tier?: TenantTier; program?: ProgramConfig | null; billingStatus?: BillingStatus | null },
  entitlement: string,
): boolean {
  return checkEntitlement(input, entitlement).allowed;
}
export type CalculatorConfig = { formulaKey:string; inputs:string[]; outputs:string[] };
// Phase C Partners: one universal Partner entity; each program declares the
// partner types it works with. Merchants are never "vendors" (Benji).
export const PARTNER_TYPES = ["cash_buyer","pro","solar_partner","supplier","merchant","skilled_provider","contractor","platform","generic"] as const;
export type PartnerType = typeof PARTNER_TYPES[number];
export type ProgramConfig = {
  slug: string; name: string; sells: string; audience: string;
  offer: string; pipelineStages: string[]; scripts: {key:string;label:string;body:string;approved?:boolean}[];
  commissionRule: { closedDefinition: string; payPath: string; rateLabel: string };
  relasWeights: Record<string, number>; channels: string[];
  features: Record<string, boolean>; monthlyPriceUsd: number; aiAssistantIncluded: true;
  /** Pricing/availability truth (see PROGRAM_PLANS). monthlyPriceUsd is the
   *  external per-program price; internal is always free. */
  pricing: ProgramPricing;
  definition: ProgramDefinition;
  labels: ProgramLabels; modules: ProgramModules;
  customFields: CustomFieldDef[]; calculator: CalculatorConfig; partnerTypes: PartnerType[];
  /** Deep config: pipelines/dispositions/documents/approvals/intake/dashboard/money. */
  depth: ProgramDepth | null;
  /** Owner-set retail markup % by inventory SKU (Tech & Devices). Empty = not set. */
  inventoryMarkups: Record<string, number>;
};
const cf = (entity:CustomFieldEntity,key:string,label:string,type:CustomFieldType,extra:Partial<CustomFieldDef>={}):CustomFieldDef =>
  ({ entity,key,label,type,showInList:true,showInDetail:true,...extra });
// Seed labels/modules/fields/calculator per program (framework worked table).
const SEED_UNIVERSAL: Record<string,{labels?:Partial<ProgramLabels>;modules?:Partial<ProgramModules>;customFields?:CustomFieldDef[];calculator?:CalculatorConfig;partnerTypes?:PartnerType[]}> = {
  "wholesaling": { labels:{ leads:"Seller Leads", pipeline:"Opportunities", partners:"Buyers", documents:"Contracts", calculator:"Playground / MAO", contacts:"Sellers",
      lead:"Seller Lead", opportunity:"Opportunity", partner:"Cash Buyer", asset:"Property", contact:"Seller", value:"Assignment Fee", score:"RELAS" },
    modules:{ dialer:true, field_capture:true, listings:true, calculator:true, assets:true, documents:true, campaigns:true, enrichment:true, inventory:false },
    customFields:[ cf("lead","absentee_owner","Absentee Owner","boolean"), cf("lead","years_owned","Years Owned","number"),
      cf("opportunity","arv","ARV","money"), cf("opportunity","repair_estimate","Repair Estimate","money"),
      cf("partner","proof_of_funds","Proof of Funds","boolean"), cf("partner","min_budget","Min Budget","money"),
      cf("partner","max_budget","Max Budget","money"), cf("partner","deals_per_month","Deals / Month","number") ],
    partnerTypes:["cash_buyer","generic"],
    calculator:{ formulaKey:"mao", inputs:["arv","repairs","assignment_fee","discount_pct"], outputs:["mao","offer_price"] } },
  "working-pros": { labels:{ leads:"Job Leads", pipeline:"Jobs Pipeline", partners:"Pros", documents:"Pro Agreements", calculator:"Job Quote", contacts:"Homeowners",
      lead:"Job Lead", opportunity:"Job", partner:"Pro", asset:"Job Site", contact:"Homeowner", value:"Job Value" },
    modules:{ dialer:true, field_capture:false, listings:false, calculator:true, assets:true, documents:true, campaigns:false, enrichment:true, inventory:false },
    customFields:[ cf("lead","trade","Trade","text",{required:true}), cf("lead","service_area","Service Area","text",{required:true}),
      cf("lead","source","Source","text",{required:true}), cf("lead","permalink","Source Permalink","text",{required:true}),
      cf("lead","job_type","Job Type","text"), cf("opportunity","service_area","Service Area","text"),
      cf("partner","trade","Trade","text"), cf("partner","service_area","Service Area","text"), cf("partner","capacity","Capacity","text") ],
    partnerTypes:["pro","generic"],
    calculator:{ formulaKey:"job_quote", inputs:["job_value","materials","lead_fee","affiliate_pct"], outputs:["quote","affiliate_split","pro_payout"] } },
  "solar": { labels:{ leads:"Homeowner Leads", pipeline:"Solar Pipeline", partners:"Solar Partner", documents:"Partner Paperwork", calculator:"Solar Estimate", contacts:"Homeowners",
      lead:"Homeowner Lead", opportunity:"Solar Deal", partner:"Solar Partner", asset:"Roof / Home", contact:"Homeowner", value:"Commission" },
    modules:{ dialer:true, field_capture:true, listings:false, calculator:true, assets:true, documents:true, campaigns:false, enrichment:true, inventory:false },
    customFields:[ cf("lead","utility","Utility Provider","text",{required:true}),
      cf("lead","utility_bill","Monthly Utility Bill","money",{required:true}), cf("lead","roof_age_years","Roof Age (years)","number"),
      cf("partner","partner_terms","Partner Terms (TBD)","text"), cf("partner","territory","Territory","text") ],
    partnerTypes:["solar_partner","generic"],
    calculator:{ formulaKey:"solar_estimate", inputs:["utility_bill","system_size_kw","est_monthly_production_kwh","utility_rate_per_kwh","commission_per_kw"], outputs:["savings_estimate","annual_savings_estimate","bill_offset_pct","commission_estimate"] } },
  "sofi-referrals": { labels:{ leads:"Referral Leads", pipeline:"Referral Pipeline", partners:"SoFi (Platform)", documents:"Referral Disclosures", calculator:"Bonus Estimate", contacts:"Friends",
      lead:"Referral Lead", opportunity:"Referral", partner:"Platform", asset:"Asset", contact:"Friend", value:"Referral Bonus" },
    modules:{ dialer:false, field_capture:false, listings:false, calculator:true, assets:false, documents:true, campaigns:false, enrichment:true, inventory:false },
    customFields:[ cf("lead","product_interest","Product Interest","select",{required:true,options:["Banking","Coach","Invest","Crypto","Medical/Dental Refi","Student Refi","Personal Loan","Private Student Loan"]}),
      cf("lead","direct_relationship_basis","Direct Relationship Basis","text",{required:true}),
      cf("lead","disclosure_given","Disclosure Given","boolean",{required:true}),
      cf("lead","existing_sofi_product_check","Existing SoFi Product Check","text",{required:true}),
      cf("opportunity","funded_from_own_bank","Funded From Own Bank","boolean"),
      cf("partner","program_terms","Program Terms","text") ],
    partnerTypes:["platform","generic"],
    calculator:{ formulaKey:"referral_bonus", inputs:["product","deposit_amount","hold_maintained","funding_channel","boosted"], outputs:["bonus_estimate"] } },
  "tech-devices": { labels:{ leads:"Repair Inquiries", pipeline:"Repair Pipeline", partners:"Supplier", documents:"Repair Terms", calculator:"Repair Quote", contacts:"Customers",
      lead:"Repair Inquiry", opportunity:"Repair / Order", partner:"Supplier", asset:"Device", contact:"Customer", value:"Ticket Value" },
    modules:{ dialer:false, field_capture:false, listings:true, calculator:true, assets:true, documents:true, campaigns:false, enrichment:true, inventory:true },
    customFields:[ cf("lead","device_model","Device Model","text",{required:true}), cf("lead","issue","Issue","text",{required:true}),
      cf("opportunity","screen_by_model","Screen (by model)","text"),
      cf("partner","catalogue","Catalogue","text"), cf("partner","supplier_terms","Supplier Terms","text") ],
    partnerTypes:["supplier","generic"],
    calculator:{ formulaKey:"repair_quote", inputs:["labor_hours","parts_cost","hourly_rate"], outputs:["labor","parts","quote"] } },
  "merchant-world": { labels:{ leads:"Merchant Leads", pipeline:"Merchant Pipeline", partners:"Merchants", documents:"Merchant Agreements", calculator:"Margin / Commission", contacts:"Customers",
      lead:"Merchant Lead", opportunity:"Order", partner:"Merchant", asset:"Listing", contact:"Customer", value:"Order Value" },
    modules:{ dialer:false, field_capture:false, listings:true, calculator:true, assets:true, documents:true, campaigns:true, enrichment:true, inventory:false },
    customFields:[ cf("lead","merchant_identity","Merchant Identity","text",{required:true}),
      cf("lead","category","Category","text",{required:true}),
      cf("lead","inventory_photos","Inventory Photos (link/count)","text",{required:true}),
      cf("lead","pricing","Pricing","text",{required:true}),
      cf("lead","fulfilment_method","Fulfilment Method","text",{required:true}),
      cf("opportunity","sku","SKU","text"), cf("opportunity","margin_percent","Margin %","number"),
      cf("partner","catalogue","Catalogue","text"), cf("partner","payout_terms","Payout Terms","text") ],
    partnerTypes:["merchant","generic"],
    calculator:{ formulaKey:"merchant_margin", inputs:["sale_price","cost","commission_pct","hold_days"], outputs:["margin","commission_10pct","merchant_payout","hold_days"] } },
  "wear-goods": { labels:{ leads:"Merchant Leads", pipeline:"Wear & Goods Pipeline", partners:"Merchants", documents:"Merchant Agreements", calculator:"Margin / Commission", contacts:"Customers",
      lead:"Merchant Lead", opportunity:"Order", partner:"Merchant", asset:"Item", contact:"Customer", value:"Order Value" },
    modules:{ dialer:false, field_capture:false, listings:true, calculator:true, assets:true, documents:true, campaigns:true, enrichment:true, inventory:false },
    customFields:[ cf("lead","category","Category","text"),
      cf("opportunity","photos","Photos (link/count)","text",{required:true}),
      cf("opportunity","size","Size","text",{required:true}),
      cf("opportunity","grade","Condition Grade","select",{required:true,options:["DS","VNDS","9/10","8/10","Used"]}),
      cf("opportunity","price","Price","money",{required:true}),
      cf("opportunity","authenticity_evidence","Authenticity Evidence","text",{required:true}) ],
    calculator:{ formulaKey:"merchant_margin", inputs:["sale_price","cost","commission_pct","hold_days"], outputs:["margin","commission_10pct","merchant_payout","hold_days"] } },
  "home-build": { labels:{ leads:"Job Leads", pipeline:"Jobs Pipeline", partners:"Skilled Providers", documents:"Job Agreements", calculator:"Job Quote", contacts:"Homeowners",
      lead:"Job Lead", opportunity:"Job", partner:"Skilled Provider", asset:"Job Site", contact:"Homeowner", value:"Job Value" },
    modules:{ dialer:true, field_capture:true, listings:false, calculator:true, assets:true, documents:true, campaigns:false, enrichment:true, inventory:false },
    customFields:[ cf("lead","trade","Trade","text",{required:true}), cf("lead","scope","Scope","text",{required:true}),
      cf("lead","area","Area","text",{required:true}), cf("lead","timeline","Timeline","text",{required:true}),
      cf("lead","budget","Budget","text",{required:true}), // intake budget is free text ("$8k")
      cf("opportunity","provider_match","Provider Match","text"),
      cf("partner","trade","Trade","text"), cf("partner","tools","Tools","text"), cf("partner","service_area","Service Area","text") ],
    partnerTypes:["skilled_provider","contractor","generic"],
    calculator:{ formulaKey:"job_quote", inputs:["job_value","materials","lead_fee","affiliate_pct"], outputs:["quote","affiliate_split","pro_payout"] } },
  "digital-services": { labels:{ leads:"Business Leads", pipeline:"Projects Pipeline", partners:"Contractors", documents:"Service Agreements", calculator:"Project Quote", contacts:"Clients",
      lead:"Business Lead", opportunity:"Project", partner:"Contractor", asset:"Project / Site", contact:"Client", value:"Project Value" },
    modules:{ dialer:false, field_capture:false, listings:false, calculator:true, assets:true, documents:true, campaigns:false, enrichment:true, inventory:false },
    customFields:[ cf("lead","business_name","Business Name","text",{required:true}),
      cf("lead","decision_maker","Decision Maker","text",{required:true}),
      cf("lead","current_site","Current Web Presence","text",{required:true}),
      cf("lead","need","Need","text",{required:true}),
      cf("lead","budget_signal","Budget Signal","text",{required:true}),
      cf("opportunity","budget","Budget","money"),
      cf("partner","skill","Skill","text"), cf("partner","rate","Rate","text") ],
    partnerTypes:["contractor","generic"],
    calculator:{ formulaKey:"project_quote", inputs:["base_price","addons","deposit"], outputs:["quote","deposit","balance"] } },
};
function universalFor(slug:string, input:any, base?:ProgramConfig|null) {
  const seed = SEED_UNIVERSAL[slug] || {};
  return {
    labels: { ...UNIVERSAL_LABELS, ...(seed.labels||{}), ...(base?.labels||{}), ...(input?.labels||{}) } as ProgramLabels,
    modules: { ...DEFAULT_MODULES, ...(seed.modules||{}), ...(base?.modules||{}), ...(input?.modules||{}), payments:false } as ProgramModules,
    customFields: (Array.isArray(input?.customFields) ? input.customFields : (base?.customFields ?? seed.customFields ?? [])) as CustomFieldDef[],
    calculator: { formulaKey:"generic_quote", inputs:[], outputs:[], ...(seed.calculator||{}), ...(base?.calculator||{}), ...(input?.calculator||{}) } as CalculatorConfig,
    partnerTypes: (Array.isArray(input?.partnerTypes) && input.partnerTypes.length ? input.partnerTypes
      : (base?.partnerTypes ?? seed.partnerTypes ?? ["generic"])) as PartnerType[],
    depth: (input?.depth && typeof input.depth==="object") ? input.depth : (base?.depth ?? PROGRAM_DEPTH[slug] ?? null),
    inventoryMarkups: (input?.inventoryMarkups && typeof input.inventoryMarkups==="object" && !Array.isArray(input.inventoryMarkups))
      ? Object.fromEntries(Object.entries(input.inventoryMarkups).filter(([,v])=>Number.isFinite(Number(v))).map(([k,v])=>[String(k),Number(v)]))
      : { ...(base?.inventoryMarkups || {}) },
  };
}
export function programLabel(p:ProgramConfig, key:keyof ProgramLabels):string {
  return p.labels?.[key] || UNIVERSAL_LABELS[key];
}
/** Module on/off = program config ∩ tenant tier (external clean subset). */
export function moduleEnabledForProgram(p:ProgramConfig, tier:TenantTier, module:ProgramModule):boolean {
  if (module === "payments") return false; // Phase E placeholder
  if (p.modules?.[module] !== true) return false;
  const feature = MODULE_TIER_FEATURE[module];
  if (!feature) return true;
  return hasEntitlement({ tier, program: p }, feature);
}
export const NAV_PROGRAM_PAGE_BY_HREF: Record<string,{page?:UniversalPage;module?:ProgramModule}> = {
  "/":{page:"dashboard"}, "/leads":{page:"leads"}, "/opportunities":{page:"pipeline"},
  "/properties":{page:"pipeline"}, "/buyers":{page:"partners"}, "/tasks":{page:"tasks"},
  "/today":{page:"tasks"}, "/contracts":{page:"documents",module:"documents"},
  "/documents":{page:"documents",module:"documents"}, "/lois":{page:"documents",module:"documents"},
  "/calculator":{page:"calculator",module:"calculator"}, "/playground":{page:"calculator",module:"calculator"},
  "/analytics":{page:"metrics"}, "/settings":{page:"settings"}, "/contacts":{page:"contacts"},
  "/scripts":{page:"scripts"}, "/automations":{page:"automations"},
  "/phone":{module:"dialer"}, "/dialer":{module:"dialer"}, "/dialer-workspace":{module:"dialer"},
  "/dialer/workspace":{module:"dialer"}, "/field":{module:"field_capture"},
  "/campaigns":{page:"campaigns",module:"campaigns"}, "/enrichment-review":{page:"enrichment",module:"enrichment"},
  "/inventory":{module:"inventory"}, "/disposition":{module:"listings"},
};
export function programNavVisible(p:ProgramConfig, tier:TenantTier, href:string):boolean {
  const m = NAV_PROGRAM_PAGE_BY_HREF[href];
  if (!m?.module) return true;
  return moduleEnabledForProgram(p, tier, m.module);
}
export function programNavLabel(p:ProgramConfig, href:string, fallback:string):string {
  const m = NAV_PROGRAM_PAGE_BY_HREF[href];
  return m?.page ? programLabel(p, m.page) : fallback;
}
// ── Program scoping + all-programs garden view (internal only) ─────────────
export const ALL_PROGRAMS = "all";
export function isGardenScope(program:unknown):boolean { return program === ALL_PROGRAMS; }
/** Garden view aggregates every program; external customers never see it. */
export function canUseGardenView(tier:TenantTier):boolean { return tier === "internal"; }
/** Human label for a stage key. closed_paid keeps its meaning visible. */
export function stageLabel(stage: string): string {
  if (stage === "closed_paid") return "Closed — Paid";
  return stage.split("_").filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(" ") || stage;
}
/** P0 slice 4: pipeline board columns come from the active program's stages
 *  (closed_paid included — never an "Other" bucket). Legacy stage keys still
 *  present on loaded rows are appended so no card is orphaned during the
 *  vocabulary transition. */
/** One stage vocabulary: legacy aliases fold into the canonical key so
 * board columns, counts, and stage-change checklists always agree. */
export const STAGE_ALIASES: Record<string, string> = {
  disposition: "in_disposition", negotiation: "negotiating", pending: "in_disposition",
};
export function normalizeStage(stage: unknown): string {
  const s = String(stage || "").trim().toLowerCase();
  return STAGE_ALIASES[s] || s;
}
export function boardColumnsForProgram(
  programStages: string[] | null | undefined,
  presentStages: Array<string | null | undefined> = [],
): Array<{ value: string; label: string }> {
  const seen = new Set<string>(); const columns: Array<{ value: string; label: string }> = [];
  for (const raw of [...(programStages || []), ...presentStages]) {
    const value = normalizeStage(raw);
    if (!value || seen.has(value)) continue;
    seen.add(value); columns.push({ value, label: stageLabel(value) });
  }
  return columns;
}
export function scopeByProgram<T extends {programSlug?:string|null}>(rows:T[], program?:string|null):T[] {
  if (!program || isGardenScope(program)) return rows;
  return rows.filter(r => (r.programSlug || DEFAULT_PROGRAM_SLUG) === program);
}
export function validateCustomFieldDefs(fields:any, tier:TenantTier="internal"):
  {ok:true;fields:CustomFieldDef[]}|{ok:false;error:string} {
  if (fields === undefined || fields === null) return {ok:true,fields:[]};
  if (!Array.isArray(fields)) return {ok:false,error:"customFields must be an array"};
  if (fields.length > customFieldCap(tier))
    return {ok:false,error:`Custom fields capped at ${customFieldCap(tier)} on the ${tier} plan`};
  const seen = new Set<string>(); const out:CustomFieldDef[] = [];
  for (const f of fields) {
    const entity = f?.entity; const key = slugifyProgram(String(f?.key||"")).replace(/-/g,"_");
    const label = String(f?.label||"").trim(); const type = f?.type;
    if (entity !== "lead" && entity !== "opportunity" && entity !== "partner") return {ok:false,error:"Custom field entity must be lead, opportunity or partner"};
    if (!key || !label) return {ok:false,error:"Custom field needs key and label"};
    if (!CUSTOM_FIELD_TYPES.includes(type)) return {ok:false,error:`Custom field type must be one of ${CUSTOM_FIELD_TYPES.join(", ")}`};
    const id = `${entity}:${key}`;
    if (seen.has(id)) return {ok:false,error:`Duplicate custom field ${id}`};
    seen.add(id);
    out.push({ entity, key, label, type, required:Boolean(f.required),
      options:Array.isArray(f.options)?f.options.map(String):undefined,
      showInList:f.showInList!==false, showInDetail:f.showInDetail!==false });
  }
  return {ok:true,fields:out};
}
/** Validate submitted custom-field values against admin-defined defs. */
export function validateCustomFieldValues(defs:CustomFieldDef[], entity:CustomFieldEntity, values:any):
  {ok:true;values:Record<string,unknown>}|{ok:false;error:string} {
  const mine = defs.filter(d=>d.entity===entity);
  const input = (values && typeof values==="object" && !Array.isArray(values)) ? values : {};
  for (const k of Object.keys(input))
    if (!mine.some(d=>d.key===k)) return {ok:false,error:`Unknown custom field "${k}" for ${entity}`};
  const out:Record<string,unknown> = {};
  for (const d of mine) {
    const v = input[d.key];
    if (v === undefined || v === null || v === "") {
      if (d.required) return {ok:false,error:`${d.label} is required`};
      continue;
    }
    if (d.type==="number" || d.type==="money") {
      const n = Number(v); if (!Number.isFinite(n)) return {ok:false,error:`${d.label} must be a number`};
      out[d.key]=n;
    } else if (d.type==="boolean") out[d.key]=Boolean(v);
    else if (d.type==="email") {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v))) return {ok:false,error:`${d.label} must be a valid email`};
      out[d.key]=String(v);
    } else if (d.type==="select") {
      if (d.options?.length && !d.options.includes(String(v))) return {ok:false,error:`${d.label} must be one of ${d.options.join(", ")}`};
      out[d.key]=String(v);
    } else if (d.type==="date") {
      if (Number.isNaN(new Date(String(v)).getTime())) return {ok:false,error:`${d.label} must be a valid date`};
      out[d.key]=String(v);
    } else out[d.key]=String(v);
  }
  return {ok:true,values:out};
}
const baseRelas = { absentee:30, outOfState:10, yearsOwned10Plus:25, yearsOwned5Plus:15, yearsOwned2Plus:5, preForeclosure:20, probate:15, taxDelinquent:15, vacancy:10, highEquity:15, codeViolations:10, distressedSale:10 };

/** Wholesaling distress signals. Only wholesaling inherits these — a SoFi
 *  friend, repair customer or merchant is never scored on absentee /
 *  pre-foreclosure / probate signals (Dec 29, 2026 matching fix). */
export const DISTRESS_RELAS_KEYS = Object.keys({ absentee:0, outOfState:0, yearsOwned10Plus:0, yearsOwned5Plus:0, yearsOwned2Plus:0, preForeclosure:0, probate:0, taxDelinquent:0, vacancy:0, highEquity:0, codeViolations:0, distressedSale:0 });
/** Per-program scoring weights + outreach channels, from each program's
 *  qualification/channel definition. Weights are config for the program's
 *  own queue scoring; channels name where that program actually works —
 *  mailer/campaigns belong to wholesaling (and merchant content), not to
 *  referrals, repairs or door knocking. */
export const SEED_SCORING: Record<string,{relasWeights:Record<string,number>;channels:string[]}> = {
  "wholesaling": { relasWeights:{...baseRelas}, channels:["mailer","campaigns","field_mode","contracts"] },
  "working-pros": { relasWeights:{ homeownerDemand:30, tradeMatch:25, inServiceArea:20, urgency:15, contactable:10 },
    channels:["facebook_groups","nextdoor","craigslist","discord_routing"] },
  "solar": { relasWeights:{ homeowner:30, highUtilityBill:25, roofSuitable:20, inTerritory:15, contactable:10 },
    channels:["field_mode","door_knocking","referrals"] },
  "sofi-referrals": { relasWeights:{ directRelationship:35, productFit:25, disclosureGiven:20, fundingReady:20 },
    channels:["direct_message","direct_call","content"] },
  "tech-devices": { relasWeights:{ supportedModel:30, partAvailable:25, priceAccepted:25, contactable:20 },
    channels:["dm","marketplace","tiktok_shop"] },
  "merchant-world": { relasWeights:{ merchantLegitimate:30, inventoryPhotos:25, pricingClear:20, fulfilmentReady:25 },
    channels:["instagram","facebook","dm","marketplace"] },
  "wear-goods": { relasWeights:{ authenticityEvidence:30, photosComplete:25, gradeClear:20, priceClear:25 },
    channels:["instagram","facebook","dm","marketplace"] },
  "home-build": { relasWeights:{ scopeClear:25, tradeMatch:25, inArea:20, timelineReady:15, budgetClear:15 },
    channels:["facebook_groups","nextdoor","craigslist","discord_routing","direct_call"] },
  "digital-services": { relasWeights:{ decisionMaker:30, needClear:25, budgetSignal:25, currentPresenceGap:20 },
    channels:["direct_call","email","dm"] },
};
const draftScript = (key:string,label:string,body:string) =>
  ({ key, label:`DRAFT ${label}`, body:`DRAFT (not approved): ${body} Admin approves exact wording before team use.`, approved:false });
/** DRAFT script topics per program, from program-definitions `scripts`
 *  sections. Topic + guardrails only — no wording is approved
 *  (approved:false) until an admin approves exact copy. */
export const SEED_SCRIPTS: Record<string,{key:string;label:string;body:string;approved:boolean}[]> = {
  "working-pros": [
    draftScript("homeowner_reply","Homeowner reply","Reply in the source channel: acknowledge the job, confirm trade, area and timing, ask for photos/details. No invented transport, tools, licence or experience claims."),
    draftScript("pro_recruitment","Pro recruitment","Invite a pro to onboarding: trade, service area, capacity, agreement + W-9 before first routed lead."),
    draftScript("quote_followup","Quote follow-up","Follow up a sent quote: confirm scope, price and start date; stop on booked/opt-out.")],
  "solar": [
    draftScript("door_opener","Door opener","Introduce, confirm homeowner, ask permission to check the utility bill. Partner-approved script required before use; respect no-soliciting/permit rules."),
    draftScript("bill_qualification","Bill qualification","Utility provider, monthly bill, roof age/condition, homeowner status. No savings or eligibility claims."),
    draftScript("appointment_close","Appointment close","Offer two appointment times, confirm who must be home and that the bill will be available."),
    draftScript("objections","Objections","Price/trust/timing responses per partner script — admin/partner approves exact wording.")],
  "sofi-referrals": [
    draftScript("warm_intro","Warm intro","Direct-relationship intro only: why this product fits them. No mass outreach, no paid ads."),
    draftScript("disclosure_line","Disclosure line","Disclose the referral connection and that both sides may earn a bonus before sending any link. No guaranteed-bonus claims; record disclosure per referral."),
    draftScript("funding_steps","Funding steps","Banking: fund from own bank via eligible channel (P2P/FedNow ineligible), $10 terms minimum / $50 advised, 25-day window, 90-day Additional hold. Never handle the friend's credentials or money."),
    draftScript("followup","Follow-up","Window-expiry follow-up by lane; stop on opt-out. Never promise Coach + Banking both pay.")],
  "tech-devices": [
    draftScript("repair_intake","Repair intake","Device model, issue/damage, photos. Passcode never plain-text on the ticket."),
    draftScript("repair_quote","Repair quote","Labor $45/hr + part priced by model (never flat-quote a screen); confirm part availability before a firm quote; nothing opened before approval + deposit."),
    draftScript("ready_for_pickup","Ready for pickup","Device tested/QC done, balance due, pickup signature and warranty terms."),
    draftScript("device_sale","Device sale","Device/parts dropshipped via Logical Wireless, no inventory held; brand-authorization rules apply on TikTok Shop.")],
  "merchant-world": [
    draftScript("merchant_invite","Merchant invite","Invite a merchant (never 'vendor'): storefront + BST lead routing, 10% commission, payout hold 7→5→3 days by rank."),
    draftScript("listing_intake","Listing intake","Merchant identity, category, inventory photos, pricing, fulfilment method. No authenticity claims beyond merchant evidence."),
    draftScript("buyer_reply","Buyer reply","Answer from listing facts only; stop on sold/opt-out; platform brand rules apply.")],
  "wear-goods": [
    draftScript("merchant_invite","Merchant invite","Invite a merchant (never 'vendor'): authenticated, graded listings, 10% commission, escrow-style hold 7→5→3 days by rank."),
    draftScript("listing_intake","Listing intake","Photos, size, grade (DS/VNDS/9-10), price, authenticity evidence. No authenticity claims beyond evidence."),
    draftScript("buyer_reply","Buyer reply","Answer from listing/grade facts only; stop on sold/opt-out."),
    draftScript("authentication_update","Authentication update","Authentication pass/fail status and next step; fail = no forward, no payout.")],
  "home-build": [
    draftScript("homeowner_intake","Homeowner intake","Scope, trade, area, timeline, budget. Never claim transport/tools/licence not verified."),
    draftScript("provider_dispatch","Provider dispatch","Match trade + area to a vetted provider; affiliate bonus agreed before routing."),
    draftScript("quote_followup","Quote follow-up","Confirm quote, schedule and payment method; stop on booked/opt-out.")],
  "digital-services": [
    draftScript("cold_opener","Cold opener","Business, decision-maker, current web presence, one concrete need. Human calls; stop on opt-out."),
    draftScript("discovery","Discovery","Need, budget signal, timeline, decision process (BANT)."),
    draftScript("proposal_close","Proposal close","Website $50 deposit / $250 total; deposit before build, final payment before launch. AI/content pricing OPEN — never quote invented prices."),
    draftScript("ai_receptionist_pitch","AI receptionist pitch","Demo claims must match the real demo; pricing only when approved.")],
};
function prog(p: Partial<ProgramConfig> & Pick<ProgramConfig,"slug"|"name"|"sells"|"audience"|"offer"|"commissionRule"> & {pipelineStages?:string[]}): ProgramConfig {
  const depth = PROGRAM_DEPTH[p.slug] || null;
  const pipelineStages = depth ? mainPipeline(depth).stages.map(st=>st.key) : (p.pipelineStages || []);
  const scoring = SEED_SCORING[p.slug];
  const program = { scripts:(p.scripts ?? SEED_SCRIPTS[p.slug] ?? []).map(sc => ({ approved:false, ...sc })),
    relasWeights:{...(scoring?.relasWeights ?? {})}, channels:[...(scoring?.channels ?? [])], features:{...INTERNAL_FEATURES}, monthlyPriceUsd:EXTERNAL_PROGRAM_MONTHLY_PRICE_USD, aiAssistantIncluded:true as const, definition: SEED_PROGRAM_DEFINITIONS[p.slug] ?? tbdProgramDefinition(p.name), ...universalFor(p.slug, p), ...p, pipelineStages } as ProgramConfig;
  program.pricing = pricingForProgram(program);
  // Seed scripts are DRAFT until an admin approves exact wording.
  program.scripts = (program.scripts || []).map(sc => ({ approved:false, ...sc }));
  return program;
}
export const DEFAULT_PROGRAM_SLUG = "wholesaling";
export const SEED_PROGRAMS: ProgramConfig[] = [
  prog({ slug:"wholesaling", name:"Wholesaling / Ocean Luxe", sells:"Distressed-property seller deals, assigned to cash buyers", audience:"Wholesalers and acquisition teams",
    offer:"Cash as-is offer, assignment fee at closing", pipelineStages:["lead","contacted","qualified","negotiating","under_contract","in_disposition","reserved","closed_paid","dead"],
    scripts:[
      {key:"seller_intro",label:"DRAFT Seller intro",approved:false, body:"DRAFT: Hi, this is Benjamin — I buy houses as-is for cash. Is selling something you'd consider if the number worked?"},
      {key:"qualification",label:"DRAFT Qualification",approved:false,body:"DRAFT: What is your timeline, the condition/repairs needed, and the price that would make selling easy?"},
      {key:"offer",label:"DRAFT Offer",approved:false,body:"DRAFT: Based on condition and comparable sales, I can offer cash as-is with no repairs. I may assign the contract to a buyer and profit — is that acceptable if the price works?"},
      {key:"objections",label:"DRAFT Objections",approved:false,body:"DRAFT: Price/trust/timeline/other-offer responses — admin to approve exact wording."},
      {key:"buyer_disposition",label:"DRAFT Buyer disposition",approved:false,body:"DRAFT: Address, beds/baths/sqft, ARV basis, repairs estimate, asking assignment price, closing timeline, proof-of-funds request."},
      {key:"voicemail_mail",label:"DRAFT Voicemail/mail",approved:false,body:"DRAFT: Short callback + mailer follow-up referencing cash as-is offer; stop on opt-out."}],
    commissionRule:{closedDefinition:"Assignment fee paid at closing",payPath:"Title company disbursement",rateLabel:"Assignment fee; founding agents 70/30"}, channels:["mailer","campaigns","field_mode","contracts"] }),
  prog({ slug:"working-pros", name:"Working Pros", sells:"Homeowner job leads routed to local pros", audience:"Home-service pros and lead operators",
    offer:"Pro membership $9.99/mo list / lead routing to vetted pros",
    commissionRule:{closedDefinition:"Job payment cleared (membership + residuals are separate ledgers)",payPath:"Homeowner/pro payment + affiliate payout",rateLabel:"$3/mo affiliate residual per pro, 30-day hold"} }),
  prog({ slug:"solar", name:"Solar", sells:"Solar appointments and installs", audience:"Solar setters and closers",
    offer:"Solar consultation / appointment via partner; fulfillment tracked survey→PTO after signing",
    commissionRule:{closedDefinition:"Install/commission paid by solar partner",payPath:"Solar partner commission",rateLabel:"Hourly + commission (partner terms)"} }),
  prog({ slug:"sofi-referrals", name:"SoFi Referrals", sells:"Guided SoFi product starts, warm network only (Banking/Coach/Invest/Crypto + loan lanes)", audience:"Referral partners with a warm network",
    offer:"8 sub-pipelines (Banking, Coach, Invest, Crypto, 4 loan lanes); friend funds from own bank (P2P/FedNow not eligible); disclose before link",
    commissionRule:{closedDefinition:"Referral bonus paid by SoFi",payPath:"SoFi referral program",rateLabel:"Per SoFi program terms; disclose connection, no self-referral"} }),
  prog({ slug:"tech-devices", name:"Tech & Devices", sells:"iPhone repair and phones/devices (dropship, no inventory)", audience:"Phone repair and device sellers",
    offer:"iPhone repair $45/hr, screen priced by model; devices/parts dropshipped via Logical Wireless, no inventory held",
    commissionRule:{closedDefinition:"Repair/device payment received",payPath:"Customer payment",rateLabel:"Repair $45/hr; device margin per order"} }),
  prog({ slug:"merchant-world", name:"Merchant World", sells:"Merchant storefront and BST lead routing (merchants supply items/photos; no own products)", audience:"Merchants and resellers",
    offer:"Merchant storefront and BST lead routing; 10% commission, payout hold 7→5→3 days by rank",
    commissionRule:{closedDefinition:"Order paid and payout released",payPath:"Marketplace payout",rateLabel:"10% commission default"} }),
  prog({ slug:"wear-goods", name:"Wear & Goods", sells:"Streetwear, sneakers and clothing, merchant-supplied, content-driven (Instagram BST)", audience:"Merchants, resellers and BST buyers",
    offer:"Authenticated, graded listings with escrow-style payout hold; authentication + grading are hard stages",
    commissionRule:{closedDefinition:"Payout released after authentication, delivery and rank hold",payPath:"Marketplace payout",rateLabel:"10% commission default; hold 7→5→3 days by rank"} }),
  prog({ slug:"home-build", name:"Home & Build", sells:"Skilled trades and home services (15 trades)", audience:"Tradespeople and home-service operators",
    offer:"Job routing to skilled providers (15 trades), affiliate fulfilment; development track DRAFT/TBD alongside",
    commissionRule:{closedDefinition:"Job paid; affiliate bonus if routed",payPath:"Customer/provider payment",rateLabel:"Per-job / affiliate bonus, agreed before routing"} }),
  prog({ slug:"digital-services", name:"Digital Services", sells:"Web design, content and AI receptionist services", audience:"Local businesses and agencies",
    offer:"Website design $50 deposit / $250 full build; AI receptionist + content creation pricing OPEN",
    commissionRule:{closedDefinition:"Final payment cleared (no launch/file release before final payment)",payPath:"Client payment",rateLabel:"Website $50 deposit + $200 balance ($250 total, confirm); AI/content pricing open"} }),
];
export function seedProgram(slug: string): ProgramConfig | null {
  return SEED_PROGRAMS.find(p => p.slug === slug) || null;
}
export function programFeaturesForTier(p: ProgramConfig, tier: TenantTier): Record<string, boolean> {
  const tierFeatures = tier === "external" ? EXTERNAL_FEATURES : INTERNAL_FEATURES;
  const out: Record<string, boolean> = {};
  for (const k of Object.keys(tierFeatures)) out[k] = (tierFeatures as Record<string,boolean>)[k] === true && p.features[k] !== false;
  return out;
}
export function slugifyProgram(name: string): string {
  return String(name||"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,60);
}
/** Snapshot clone: config only — never contacts/leads/opportunities. */
export function cloneProgramConfig(source: ProgramConfig, input:{name:string; slug?:string}): ProgramConfig {
  const name = String(input.name||"").trim();
  if (!name) throw new Error("Clone needs a program name");
  const slug = slugifyProgram(input.slug || name);
  if (!slug) throw new Error("Clone needs a valid slug");
  if (slug === source.slug) throw new Error("Clone slug must differ from source program");
  const copy = JSON.parse(JSON.stringify(source)) as ProgramConfig;
  if (!copy.pricing) copy.pricing = pricingForProgram(copy);
  return { ...copy, slug, name };
}
export function validateProgramConfig(input:any, opts:{tier?:TenantTier}={}): {ok:true;program:ProgramConfig}|{ok:false;error:string} {
  const slug = slugifyProgram(input?.slug || input?.name || "");
  if (!slug) return {ok:false,error:"Program slug/name required"};
  const base = seedProgram(slug);
  const name = String(input?.name || base?.name || "").trim();
  if (!name) return {ok:false,error:"Program name required"};
  const stages = Array.isArray(input?.pipelineStages) && input.pipelineStages.length
    ? input.pipelineStages.map((s:any)=>String(s).trim()).filter(Boolean) : base?.pipelineStages;
  if (!stages?.length) return {ok:false,error:"Pipeline stages required"};
  const program: ProgramConfig = {
    slug, name,
    sells:String(input?.sells ?? base?.sells ?? ""), audience:String(input?.audience ?? base?.audience ?? ""),
    offer:String(input?.offer ?? base?.offer ?? ""), pipelineStages:stages,
    scripts:Array.isArray(input?.scripts)?input.scripts:(base?.scripts||[]),
    commissionRule:{ closedDefinition:String(input?.commissionRule?.closedDefinition ?? base?.commissionRule.closedDefinition ?? "Paid"),
      payPath:String(input?.commissionRule?.payPath ?? base?.commissionRule.payPath ?? ""),
      rateLabel:String(input?.commissionRule?.rateLabel ?? base?.commissionRule.rateLabel ?? "") },
    relasWeights:{...(base?.relasWeights||{}), ...(input?.relasWeights||{})},
    channels:Array.isArray(input?.channels)?input.channels.map(String):(base?.channels||[]),
    features:{...INTERNAL_FEATURES, ...(input?.features||base?.features||{})},
    monthlyPriceUsd: Number.isFinite(Number(input?.monthlyPriceUsd)) && Number(input.monthlyPriceUsd)>=0 ? Number(input.monthlyPriceUsd) : (base?.monthlyPriceUsd ?? 50),
    aiAssistantIncluded:true,
    definition: (input?.definition && typeof input.definition==="object") ? { ...(base?.definition ?? tbdProgramDefinition(name)), ...input.definition } : (base?.definition ?? tbdProgramDefinition(name)),
    pricing: undefined as unknown as ProgramPricing, // derived below, once offer/definition/price are settled
    ...universalFor(slug, input, base),
  };
  program.pricing = pricingForProgram({ ...program, pricing: input?.pricing ?? base?.pricing ?? null });
  const checkedFields = validateCustomFieldDefs(program.customFields, opts.tier || "internal");
  if (!checkedFields.ok) return {ok:false,error:(checkedFields as {error:string}).error};
  program.customFields = checkedFields.fields;
  for (const t of program.partnerTypes)
    if (!PARTNER_TYPES.includes(t)) return {ok:false,error:`Partner type must be one of ${PARTNER_TYPES.join(", ")}`};
  return {ok:true,program};
}
// ── Setup wizard import: validate own CSV, report counts, no silent failure ──
export type WizardImportRow = { address:string; city:string; state:string; zipCode:string; ownerName:string; ownerPhone:string|null; ownerEmail:string|null };
export function parseWizardImportCsv(csv: string): { accepted: WizardImportRow[]; rejected: {line:number;reason:string}[]; total:number } {
  const lines = String(csv||"").split(/\r?\n/).filter(l=>l.trim().length);
  if (!lines.length) return {accepted:[],rejected:[{line:0,reason:"Empty import"}],total:0};
  const split = (l:string)=>{ const out:string[]=[]; let cur="",q=false;
    for (const ch of l){ if(ch==='"')q=!q; else if(ch===","&&!q){out.push(cur.trim());cur="";} else cur+=ch; } out.push(cur.trim()); return out; };
  const head = split(lines[0]).map(h=>h.toLowerCase().replace(/[^a-z]/g,""));
  const idx = (names:string[])=>head.findIndex(h=>names.includes(h));
  const col = { address:idx(["address","propertyaddress","street"]), city:idx(["city"]), state:idx(["state"]),
    zip:idx(["zip","zipcode","postalcode"]), owner:idx(["owner","ownername","name","contact"]),
    phone:idx(["phone","ownerphone"]), email:idx(["email","owneremail"]) };
  if (col.address<0) return {accepted:[],rejected:[{line:1,reason:"Missing address column"}],total:lines.length-1};
  const accepted:WizardImportRow[]=[]; const rejected:{line:number;reason:string}[]=[];
  lines.slice(1).forEach((l,i)=>{
    const c=split(l); const get=(n:number)=>n>=0?String(c[n]||"").trim():"";
    const stateRaw=get(col.state).trim();
    const row:WizardImportRow={address:get(col.address),city:get(col.city),
      state:/^[A-Za-z]{2}$/.test(stateRaw)?stateRaw.toUpperCase():"",
      zipCode:get(col.zip),ownerName:get(col.owner)||"Unknown",ownerPhone:get(col.phone)||null,ownerEmail:get(col.email)||null};
    // No fabricated identity: a row without city/state/ZIP cannot be
    // deduped, so it is rejected with the reason instead of imported as
    // "Unknown, FL 00000" (which minted duplicates on every re-import).
    if(!row.address) rejected.push({line:i+2,reason:"Missing address"});
    else if(!row.city) rejected.push({line:i+2,reason:"Missing city (required to dedupe)"});
    else if(!row.state) rejected.push({line:i+2,reason:"Missing/invalid state — use the 2-letter code"});
    else if(!/^\d{5}(-\d{4})?$/.test(row.zipCode)) rejected.push({line:i+2,reason:"Missing/invalid ZIP (required to dedupe)"});
    else if(row.ownerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.ownerEmail)) rejected.push({line:i+2,reason:"Invalid email"});
    else accepted.push(row);
  });
  return {accepted,rejected,total:lines.length-1};
}
export const WIZARD_STEPS = [
  {key:"program",label:"Pick your sales program"},
  {key:"branding",label:"Branding (white label optional)"},
  {key:"import",label:"Import your own leads"},
  {key:"ai_assistant",label:"AI assistant setup"},
  {key:"activation",label:"Activation checklist"},
] as const;

// ── Program-building access control (Benji, Dec 13, 2026) ──
// Only admins or super admins can build programs: create, clone/snapshot,
// or edit program config. Reuses the existing role model — global
// isSuperAdmin flag, global "admin" role, or team membership admin/owner
// (owner outranks admin in teamRoleRank). Managers, members, viewers,
// agents and every other role can use/switch/import into programs, but
// cannot build them. Server is the source of truth; UI mirrors this.
export const PROGRAM_BUILD_FORBIDDEN = "Only admins or super admins can build programs";
export function canBuildPrograms(
  user: { isSuperAdmin?: boolean | null; role?: string | null } | null | undefined,
  teamRole?: string | null,
): boolean {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const role = String(user.role || "").trim().toLowerCase();
  if (role === "admin" || role === "super_admin" || role === "super-admin" || role === "superadmin") return true;
  const team = String(teamRole || "").trim().toLowerCase();
  return team === "admin" || team === "owner";
}

// ── P0 slice 6 (mobile): active-program validation + bottom nav ────────────
/** Programs a caller may see/switch to — FAIL CLOSED (verifier gap,
 *  2026-12-29): admins see all; a non-admin sees exactly their memberships,
 *  so zero memberships means NO programs (empty state), never the whole
 *  catalog. Garden (all programs) likewise requires admin or at least one
 *  membership on top of the internal-tier flag. */
export function visibleProgramsForCaller<T extends { slug: string }>(input: {
  programs: T[]; memberships?: string[] | null; isAdmin?: boolean;
}): T[] {
  const programs = input.programs || [];
  if (input.isAdmin) return [...programs];
  const memberships = new Set(input.memberships || []);
  return programs.filter((p) => memberships.has(p.slug));
}
export function gardenVisibleForCaller(input: {
  memberships?: string[] | null; isAdmin?: boolean; gardenViewAvailable?: boolean;
}): boolean {
  if (!input.gardenViewAvailable) return false;
  return Boolean(input.isAdmin) || (input.memberships || []).length > 0;
}
export const NO_PROGRAMS_ASSIGNED_MESSAGE =
  "No programs assigned — ask an admin to add you to a program.";

/** Validate a stored (localStorage) program slug against the programs the
 *  server actually returned and the caller's memberships. A stale slug —
 *  deleted program, membership revoked, garden on an external tenant — must
 *  never silently file phone work under the wrong program: it resolves to
 *  the caller's first membership program (or the default, for label
 *  rendering only) and reports `cleared: true` so the client rewrites
 *  storage. Fail closed: a non-admin with zero memberships has NO valid
 *  stored program, garden included. Mirrors the server's
 *  decideProgramScope rules. */
export function resolveActiveProgramSlug(input: {
  stored?: string | null;
  programs: Array<{ slug: string }>;
  memberships?: string[] | null;
  isAdmin?: boolean;
  gardenViewAvailable?: boolean;
}): { slug: string; valid: boolean; cleared: boolean } {
  const slugs = (input.programs || []).map((p) => p.slug).filter(Boolean);
  const memberships = (input.memberships || []).filter((m) => slugs.includes(m));
  const fallback = memberships[0]
    || (slugs.includes(DEFAULT_PROGRAM_SLUG) ? DEFAULT_PROGRAM_SLUG : slugs[0] || DEFAULT_PROGRAM_SLUG);
  const stored = String(input.stored || "").trim();
  if (!stored) return { slug: fallback, valid: false, cleared: false };
  if (stored === ALL_PROGRAMS) {
    return gardenVisibleForCaller(input)
      ? { slug: ALL_PROGRAMS, valid: true, cleared: false }
      : { slug: fallback, valid: false, cleared: true };
  }
  if (!slugs.includes(stored)) return { slug: fallback, valid: false, cleared: true };
  if (!input.isAdmin && !memberships.includes(stored)) {
    return { slug: fallback, valid: false, cleared: true };
  }
  return { slug: stored, valid: true, cleared: false };
}

/** Program-aware mobile bottom nav: the four doors come from the active
 *  program's modules/labels, not hardcoded Wholesaling routes. Dialer only
 *  appears when the program has the dialer module; otherwise partners /
 *  documents / calculator fill in. Labels are the program's own. */
export function mobileBottomNavItems(
  program: ProgramConfig,
  tier: TenantTier,
): Array<{ href: string; label: string }> {
  const candidates: Array<{ href: string; label: string }> = [
    { href: "/leads", label: programLabel(program, "leads") },
    { href: "/opportunities", label: programLabel(program, "pipeline") },
    { href: "/dialer-workspace", label: "Dial" },
    { href: "/today", label: "Today" },
    { href: "/buyers", label: programLabel(program, "partners") },
    { href: "/contracts", label: programLabel(program, "documents") },
    { href: "/tasks", label: programLabel(program, "tasks") },
  ];
  return candidates.filter((c) => programNavVisible(program, tier, c.href)).slice(0, 4);
}

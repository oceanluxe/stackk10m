// Multi-program sales tool: Luxe RM is the selling foundation; a program is
// a sales workspace (GoHighLevel sub-account pattern) on the tenant tier /
// branding foundation in shared/tenant.ts. One sign-in, switch programs.
// Closed = paid, per program pay path. Unknown = no-data, never invented.
import { EXTERNAL_FEATURES, INTERNAL_FEATURES, type TenantTier } from "./tenant.js";
import { SEED_PROGRAM_DEFINITIONS, tbdProgramDefinition, type ProgramDefinition } from "./program-definitions.js";
export { PROGRAM_DEFINITION_POINTS, programDefinitionCompleteness, type ProgramDefinition, type ProgramPointKey } from "./program-definitions.js";

export type ProgramConfig = {
  slug: string; name: string; sells: string; audience: string;
  offer: string; pipelineStages: string[]; scripts: {key:string;label:string;body:string}[];
  commissionRule: { closedDefinition: string; payPath: string; rateLabel: string };
  relasWeights: Record<string, number>; channels: string[];
  features: Record<string, boolean>; monthlyPriceUsd: number; aiAssistantIncluded: true;
  definition: ProgramDefinition;
};
const baseRelas = { absentee:30, outOfState:10, yearsOwned10Plus:25, yearsOwned5Plus:15, yearsOwned2Plus:5, preForeclosure:20, probate:15, taxDelinquent:15, vacancy:10, highEquity:15, codeViolations:10, distressedSale:10 };
function prog(p: Partial<ProgramConfig> & Pick<ProgramConfig,"slug"|"name"|"sells"|"audience"|"offer"|"pipelineStages"|"commissionRule">): ProgramConfig {
  return { scripts:[], relasWeights:{...baseRelas}, channels:["mailer","campaigns"], features:{...INTERNAL_FEATURES}, monthlyPriceUsd:50, aiAssistantIncluded:true, definition: SEED_PROGRAM_DEFINITIONS[p.slug] ?? tbdProgramDefinition(p.name), ...p };
}
export const DEFAULT_PROGRAM_SLUG = "wholesaling";
export const SEED_PROGRAMS: ProgramConfig[] = [
  prog({ slug:"wholesaling", name:"Wholesaling / Ocean Luxe", sells:"Distressed-property seller deals, assigned to cash buyers", audience:"Wholesalers and acquisition teams",
    offer:"Cash as-is offer, assignment fee at closing", pipelineStages:["lead","contacted","qualified","negotiating","under_contract","disposition","closed_paid","dead"],
    scripts:[
      {key:"seller_intro",label:"DRAFT Seller intro",body:"DRAFT: Hi, this is Benjamin — I buy houses as-is for cash. Is selling something you'd consider if the number worked?"},
      {key:"qualification",label:"DRAFT Qualification",body:"DRAFT: What is your timeline, the condition/repairs needed, and the price that would make selling easy?"},
      {key:"offer",label:"DRAFT Offer",body:"DRAFT: Based on condition and comparable sales, I can offer cash as-is with no repairs. I may assign the contract to a buyer and profit — is that acceptable if the price works?"},
      {key:"objections",label:"DRAFT Objections",body:"DRAFT: Price/trust/timeline/other-offer responses — admin to approve exact wording."},
      {key:"buyer_disposition",label:"DRAFT Buyer disposition",body:"DRAFT: Address, beds/baths/sqft, ARV basis, repairs estimate, asking assignment price, closing timeline, proof-of-funds request."},
      {key:"voicemail_mail",label:"DRAFT Voicemail/mail",body:"DRAFT: Short callback + mailer follow-up referencing cash as-is offer; stop on opt-out."}],
    commissionRule:{closedDefinition:"Assignment fee paid at closing",payPath:"Title company disbursement",rateLabel:"Assignment fee; founding agents 70/30"}, channels:["mailer","campaigns","field_mode","contracts"] }),
  prog({ slug:"working-pros", name:"Working Pros", sells:"Homeowner job leads routed to local pros", audience:"Home-service pros and lead operators",
    offer:"Pro membership / lead routing", pipelineStages:["new","contacted","quoted","booked","completed","closed_paid","dead"],
    commissionRule:{closedDefinition:"Pro subscription or job paid",payPath:"Working Pros affiliate payout",rateLabel:"$3/mo affiliate residual per pro"} }),
  prog({ slug:"solar", name:"Solar", sells:"Solar appointments and installs", audience:"Solar setters and closers",
    offer:"Solar consultation / appointment", pipelineStages:["door","contacted","appointment_set","sat","proposal","closed_paid","dead"],
    commissionRule:{closedDefinition:"Install/commission paid by solar partner",payPath:"Solar partner commission",rateLabel:"Hourly + commission (partner terms)"}, channels:["field_mode","campaigns"] }),
  prog({ slug:"sofi-referrals", name:"SoFi Referrals", sells:"SoFi Coach, Banking, Invest and Crypto referrals", audience:"Referral partners with a warm network",
    offer:"Referral guidance, friend funds from own bank (P2P not eligible)", pipelineStages:["lead","qualified","coach_started","banking_started","funded","closed_paid","dead"],
    commissionRule:{closedDefinition:"Referral bonus paid by SoFi",payPath:"SoFi referral program",rateLabel:"Per SoFi program terms; disclose connection, no self-referral"} }),
  prog({ slug:"tech-devices", name:"Tech & Devices", sells:"iPhone repair and phones/devices (dropship, no inventory)", audience:"Phone repair and device sellers",
    offer:"iPhone repair $45/hr, screen by model; devices via supplier", pipelineStages:["inquiry","quoted","booked","in_repair","ready","closed_paid","dead"],
    commissionRule:{closedDefinition:"Repair/device payment received",payPath:"Customer payment",rateLabel:"Repair $45/hr; device margin per order"} }),
  prog({ slug:"merchant-world", name:"Merchant World / Wear & Goods", sells:"Streetwear, sneakers and merchant goods", audience:"Merchants and resellers",
    offer:"Merchant storefront and BST lead routing", pipelineStages:["merchant_lead","onboarded","listed","order","shipped","closed_paid","dead"],
    commissionRule:{closedDefinition:"Order paid and payout released",payPath:"Marketplace payout",rateLabel:"10% commission default"} }),
  prog({ slug:"home-build", name:"Home & Build", sells:"Skilled trades and home services (15 trades)", audience:"Tradespeople and home-service operators",
    offer:"Job routing to skilled providers, affiliate fulfilment", pipelineStages:["job_lead","matched","quoted","scheduled","completed","closed_paid","dead"],
    commissionRule:{closedDefinition:"Job paid; affiliate bonus if routed",payPath:"Customer/provider payment",rateLabel:"Per-job / affiliate bonus, agreed before routing"} }),
  prog({ slug:"digital-services", name:"Digital Services", sells:"Web design, content and AI receptionist services", audience:"Local businesses and agencies",
    offer:"Web design $250, content and AI services", pipelineStages:["lead","discovery","proposal","deposit","delivery","closed_paid","dead"],
    commissionRule:{closedDefinition:"Client payment received",payPath:"Client payment",rateLabel:"Web design $250; other services per proposal"} }),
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
  return { ...copy, slug, name };
}
export function validateProgramConfig(input:any): {ok:true;program:ProgramConfig}|{ok:false;error:string} {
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
    relasWeights:{...baseRelas, ...(input?.relasWeights||base?.relasWeights||{})},
    channels:Array.isArray(input?.channels)?input.channels.map(String):(base?.channels||["mailer","campaigns"]),
    features:{...INTERNAL_FEATURES, ...(input?.features||base?.features||{})},
    monthlyPriceUsd: Number.isFinite(Number(input?.monthlyPriceUsd)) && Number(input.monthlyPriceUsd)>=0 ? Number(input.monthlyPriceUsd) : (base?.monthlyPriceUsd ?? 50),
    aiAssistantIncluded:true,
    definition: (input?.definition && typeof input.definition==="object") ? { ...(base?.definition ?? tbdProgramDefinition(name)), ...input.definition } : (base?.definition ?? tbdProgramDefinition(name)),
  };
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
    const row:WizardImportRow={address:get(col.address),city:get(col.city),state:get(col.state).toUpperCase().slice(0,2),
      zipCode:get(col.zip),ownerName:get(col.owner)||"Unknown",ownerPhone:get(col.phone)||null,ownerEmail:get(col.email)||null};
    if(!row.address) rejected.push({line:i+2,reason:"Missing address"});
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

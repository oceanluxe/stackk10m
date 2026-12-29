// Tenant / white-label foundation: ONE codebase, branding + feature tier as
// config — not a diverging fork. Internal Ocean Luxe = free, full features.
// External = $50/mo, clean subset, optional white label, AI assistant included.
export type TenantTier = "internal"|"external";
export type TenantBranding = { productName:string; logoUrl:string|null; primaryColor:string; supportEmail:string|null; whiteLabel:boolean };
export type TenantConfig = { tier:TenantTier; monthlyPriceUsd:number; branding:TenantBranding; aiAssistantIncluded:boolean; aiAssistantSetupAtActivation:boolean; features:Record<string,boolean> };
export const INTERNAL_FEATURES={leads:true,opportunities:true,relas:true,playground:true,contracts:true,esign:true,campaigns:true,mailer:true,field_mode:true,buyers:true,dialer:true,rvm:true,skip_trace:true,comps:true,buyer_match:true,ai_enrichment:true,automations:true,white_label:true};
export const EXTERNAL_FEATURES={leads:true,opportunities:true,relas:true,playground:true,contracts:true,esign:true,campaigns:true,mailer:true,field_mode:true,buyers:true,dialer:false,rvm:false,skip_trace:false,comps:true,buyer_match:true,ai_enrichment:true,automations:true,white_label:true};
export function tenantConfig(input:{tier?:TenantTier;branding?:Partial<TenantBranding>}={}):TenantConfig{
  const tier=input.tier||"internal";
  return { tier, monthlyPriceUsd:tier==="external"?50:0,
    branding:{productName:"Luxe RM",logoUrl:null,primaryColor:"#D4A017",supportEmail:null,whiteLabel:false,...(input.branding||{})},
    aiAssistantIncluded:true, aiAssistantSetupAtActivation:true,
    features:{...(tier==="external"?EXTERNAL_FEATURES:INTERNAL_FEATURES)} };
}
export function featureEnabledForTenant(cfg:TenantConfig, feature:string, envFlags:Record<string,boolean>={}):boolean{
  if(envFlags[feature]===false) return false; // kill-switch wins
  return cfg.features[feature]===true;
}

// ── Gap 5: tier enforcement, branding, activation ──────────────────────────
export const FEATURE_LABELS: Record<string,string> = {
  leads:"Leads", opportunities:"Opportunities", relas:"RELAS scoring",
  playground:"Playground", contracts:"Contracts", esign:"E-sign",
  campaigns:"Campaigns", mailer:"Mailer", field_mode:"Field mode",
  buyers:"Buyers", dialer:"Dialer", rvm:"Ringless voicemail (RVM)",
  skip_trace:"Skip trace", comps:"Comps", buyer_match:"Buyer match",
  ai_enrichment:"AI enrichment", automations:"Automations", white_label:"White label",
};
/** Features in the internal (Ocean Luxe) tier only — off for external $50/mo. */
export const INTERNAL_ONLY_FEATURES = ["dialer","rvm","skip_trace"] as const;

/** Which tenant feature a UI route needs (absent = always visible). */
export const NAV_FEATURE_BY_HREF: Record<string,string> = {
  "/phone":"dialer", "/dialer":"dialer", "/dialer-workspace":"dialer",
  "/dialer/workspace":"dialer", "/voicemail":"rvm", "/rvm":"rvm",
  "/campaigns":"campaigns", "/field":"field_mode", "/buyers":"buyers",
  "/contracts":"contracts", "/enrichment-review":"ai_enrichment",
  "/automations":"automations", "/playground":"playground",
};
export function navVisibleForTenant(cfg:TenantConfig, href:string):boolean{
  const feature = NAV_FEATURE_BY_HREF[href];
  return !feature || cfg.features[feature]===true;
}

/** Which tenant feature an API path needs (null = not tier-gated). */
export function tenantFeatureForApiPath(path:string):string|null{
  const p = String(path||"").split("?")[0];
  if (p.includes("/skip-trace")) return "skip_trace";
  if (p.startsWith("/api/rvm/") || p==="/api/rvm" || p.startsWith("/api/telephony/voicemail")) return "rvm";
  if (p.startsWith("/api/dialer/") || p==="/api/dialer"
      || p.startsWith("/api/v1/telecom/call-sessions")
      || p.startsWith("/api/v1/telecom/agent-phone")
      || p.startsWith("/api/telephony/webrtc/")
      || p.startsWith("/api/telephony/outbound")
      || p.startsWith("/api/telephony/sms")
      || p.startsWith("/api/telephony/calls")
      || p.startsWith("/api/telephony/call-control")
      || p.includes("/telephony/inbound/")) return "dialer";
  return null;
}

export function validateBranding(input:Partial<TenantBranding>):{ok:true;branding:Partial<TenantBranding>}|{ok:false;error:string}{
  const out:Partial<TenantBranding> = {};
  if (input.productName !== undefined) {
    const name = String(input.productName||"").trim();
    if (!name || name.length>60) return {ok:false,error:"Product name must be 1-60 characters"};
    out.productName = name;
  }
  if (input.primaryColor !== undefined) {
    const color = String(input.primaryColor||"").trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) return {ok:false,error:"Primary color must be a hex color like #D4A017"};
    out.primaryColor = color;
  }
  if (input.logoUrl !== undefined) {
    const url = input.logoUrl===null ? null : String(input.logoUrl).trim();
    if (url && !(/^\//.test(url) || /^https:\/\//i.test(url))) return {ok:false,error:"Logo URL must be an https URL or a site-relative path"};
    out.logoUrl = url || null;
  }
  if (input.supportEmail !== undefined) {
    const email = input.supportEmail===null ? null : String(input.supportEmail).trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return {ok:false,error:"Support email is not a valid email address"};
    out.supportEmail = email || null;
  }
  if (input.whiteLabel !== undefined) out.whiteLabel = Boolean(input.whiteLabel);
  return {ok:true,branding:out};
}

// Activation checklist. The AI assistant step records setup state only —
// no external account is created by this system; setup happens with a human.
export const ACTIVATION_STEPS = [
  { key:"workspace", label:"Confirm workspace & team", hint:"Team name and owner are correct." },
  { key:"branding", label:"Set branding (white label optional)", hint:"Product name, logo, and color shown in the app shell." },
  { key:"ai_assistant", label:"Set up AI assistant account", hint:"Done with our help during activation. Record the account email here — no account is created automatically." },
  { key:"data_import", label:"Import first leads / opportunities", hint:"Bring in the first records so RELAS and the daily queue have data." },
  { key:"review_features", label:"Review included features", hint:"Confirm the plan subset (dialer, RVM, and skip trace are internal-only)." },
] as const;
export type ActivationStepKey = typeof ACTIVATION_STEPS[number]["key"];
export type ActivationStepState = { done:boolean; completedAt:string|null; note:string|null };
export type AiAssistantState = { status:"not_started"|"setup_recorded"|"active"; accountEmail:string|null };
export type ActivationState = { steps:Record<string,ActivationStepState>; aiAssistant:AiAssistantState };

export function emptyActivation():ActivationState{
  const steps:Record<string,ActivationStepState> = {};
  for (const s of ACTIVATION_STEPS) steps[s.key] = {done:false,completedAt:null,note:null};
  return { steps, aiAssistant:{status:"not_started",accountEmail:null} };
}
export function normalizeActivation(input:any):ActivationState{
  const base = emptyActivation();
  if (!input || typeof input!=="object") return base;
  for (const s of ACTIVATION_STEPS) {
    const row = input.steps?.[s.key];
    if (row && typeof row==="object") base.steps[s.key] = {
      done:Boolean(row.done),
      completedAt:row.completedAt?String(row.completedAt):null,
      note:row.note?String(row.note).slice(0,500):null,
    };
  }
  const ai = input.aiAssistant;
  if (ai && typeof ai==="object") {
    base.aiAssistant = {
      status:["setup_recorded","active"].includes(ai.status)?ai.status:"not_started",
      accountEmail:ai.accountEmail?String(ai.accountEmail).slice(0,255):null,
    };
  }
  return base;
}
export function setActivationStep(state:ActivationState, step:string, done:boolean,
  opts:{note?:string|null; aiAssistantEmail?:string|null; now?:Date}={}):ActivationState{
  if (!ACTIVATION_STEPS.some(s=>s.key===step)) throw new Error(`Unknown activation step "${step}"`);
  const next = normalizeActivation(JSON.parse(JSON.stringify(state)));
  next.steps[step] = { done, completedAt:done?(opts.now||new Date()).toISOString():null,
    note:opts.note!==undefined?(opts.note?String(opts.note).slice(0,500):null):next.steps[step].note };
  if (step==="ai_assistant") {
    if (opts.aiAssistantEmail!==undefined) {
      const email = opts.aiAssistantEmail?String(opts.aiAssistantEmail).trim():null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("AI assistant account email is not a valid email address");
      next.aiAssistant.accountEmail = email;
    }
    next.aiAssistant.status = done ? "setup_recorded" : "not_started";
  }
  return next;
}
export function activationProgress(state:ActivationState):{done:number;total:number;complete:boolean}{
  const total = ACTIVATION_STEPS.length;
  const done = ACTIVATION_STEPS.filter(s=>state.steps[s.key]?.done).length;
  return { done, total, complete:done===total };
}

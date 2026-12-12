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

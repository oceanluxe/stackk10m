// Public program catalog summary (GET /api/public/programs).
//
// The pre-sign-in catalog must show the per-program matching evidence —
// availability/purchasability, intake required fields, calculator formula,
// script count/draft status, labels and modules — without leaking internal
// config: no definition body, RELAS weights, feature flags, inventory
// markups, script bodies, or depth gates/documents/approvals. Availability
// comes from the program's own pricing truth (pricingForProgram via the
// seed): a program with undefined offer/pricing markers (Home & Build
// DRAFT/TBD, Digital Services OPEN pricing) is not_yet_available and never
// purchasable, even though the external list price is still $50/mo.
import { depthForProgram } from "../shared/program-depth.js";
import type { ProgramConfig } from "../shared/programs.js";

export function publicProgramSummary(p: ProgramConfig) {
  const depth = depthForProgram(p.slug);
  const scripts = Array.isArray(p.scripts) ? p.scripts : [];
  const draftCount = scripts.filter(
    (s) =>
      (s as any)?.approved === false ||
      /\bDRAFT\b/i.test(String(s?.label || "")) ||
      /\bDRAFT\b/i.test(String(s?.body || "")),
  ).length;
  const modules = p.modules || ({} as ProgramConfig["modules"]);
  return {
    slug: p.slug,
    name: p.name,
    sells: p.sells,
    audience: p.audience,
    offer: p.offer,
    // Back-compat list price; purchasable/availability below are the truth
    // a signup/checkout surface must gate on.
    monthlyPriceUsd: p.pricing.externalMonthlyPriceUsd,
    whiteLabel: true,
    aiAssistantIncluded: true,
    aiAssistantSetupAtActivation: true,
    availability: p.pricing.availability,
    availabilityReason: p.pricing.availabilityReason,
    purchasable: p.pricing.purchasable,
    pricing: {
      availability: p.pricing.availability,
      availabilityReason: p.pricing.availabilityReason,
      purchasable: p.pricing.purchasable,
      currency: p.pricing.currency,
      externalMonthlyPriceUsd: p.pricing.externalMonthlyPriceUsd,
      internalMonthlyPriceUsd: p.pricing.internalMonthlyPriceUsd,
      billingInterval: p.pricing.billingInterval,
      perProgram: p.pricing.perProgram,
      whiteLabel: p.pricing.whiteLabel,
      aiAssistantIncluded: p.pricing.aiAssistantIncluded,
    },
    commissionRule: p.commissionRule,
    pipelineStages: p.pipelineStages,
    intake: {
      requiredFields: depth ? [...depth.intake.requiredFields] : [],
      dedupeKey: depth ? depth.intake.dedupeKey : null,
    },
    // Pipeline/lane stage keys only (e.g. SoFi's 8 lanes) — no gates,
    // documents or approval internals from depth.
    pipelines: depth ? depth.pipelines.map(pl => ({ key: pl.key, label: pl.label, kind: pl.kind,
      stages: pl.stages.map(st => st.key) })) : [],
    calculator: p.calculator
      ? {
          formulaKey: p.calculator.formulaKey,
          inputs: [...(p.calculator.inputs || [])],
          outputs: [...(p.calculator.outputs || [])],
        }
      : null,
    // Count + draft status only — script wording stays internal.
    scripts: {
      count: scripts.length,
      draftCount,
      status:
        scripts.length === 0
          ? "none"
          : draftCount === scripts.length
            ? "draft"
            : draftCount > 0
              ? "mixed"
              : "approved",
    },
    labels: { ...(p.labels || {}) },
    modules: {
      enabled: Object.entries(modules)
        .filter(([, on]) => on === true)
        .map(([key]) => key),
      ...modules,
    },
  };
}

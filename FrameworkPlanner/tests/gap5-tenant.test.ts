import { describe, it, expect } from "vitest";
import {
  tenantConfig, featureEnabledForTenant, navVisibleForTenant,
  tenantFeatureForApiPath, validateBranding, emptyActivation,
  normalizeActivation, setActivationStep, activationProgress,
} from "../shared/tenant.js";

describe("Gap 5 tenant tiers", () => {
  it("internal full vs external $50 subset (dialer/RVM/skip-trace off)", () => {
    const internal = tenantConfig();
    const external = tenantConfig({ tier: "external" });
    expect(internal.monthlyPriceUsd).toBe(0);
    expect(external.monthlyPriceUsd).toBe(50);
    for (const f of ["dialer", "rvm", "skip_trace"]) {
      expect(featureEnabledForTenant(internal, f)).toBe(true);
      expect(featureEnabledForTenant(external, f)).toBe(false);
    }
    for (const f of ["leads", "opportunities", "mailer", "contracts", "ai_enrichment"]) {
      expect(featureEnabledForTenant(external, f)).toBe(true);
    }
    expect(external.aiAssistantIncluded).toBe(true);
    expect(external.aiAssistantSetupAtActivation).toBe(true);
  });
  it("nav visibility hides internal-only pages externally", () => {
    const external = tenantConfig({ tier: "external" });
    expect(navVisibleForTenant(external, "/dialer-workspace")).toBe(false);
    expect(navVisibleForTenant(external, "/rvm")).toBe(false);
    expect(navVisibleForTenant(external, "/phone")).toBe(false);
    expect(navVisibleForTenant(external, "/campaigns")).toBe(true);
    expect(navVisibleForTenant(tenantConfig(), "/rvm")).toBe(true);
  });
  it("API path -> tier feature mapping (webhooks/AI assistant not gated)", () => {
    expect(tenantFeatureForApiPath("/api/dialer/queue")).toBe("dialer");
    expect(tenantFeatureForApiPath("/api/v1/telecom/call-sessions/9/hangup")).toBe("dialer");
    expect(tenantFeatureForApiPath("/api/rvm/campaigns/3/launch")).toBe("rvm");
    expect(tenantFeatureForApiPath("/api/opportunities/57/skip-trace")).toBe("skip_trace");
    expect(tenantFeatureForApiPath("/api/skip-trace/jobs")).toBe("skip_trace");
    expect(tenantFeatureForApiPath("/api/v1/telecom/webhooks/telnyx")).toBeNull();
    expect(tenantFeatureForApiPath("/api/settings/telecom/ai-assistant")).toBeNull();
    expect(tenantFeatureForApiPath("/api/mailer/queue")).toBeNull();
    expect(tenantFeatureForApiPath("/api/leads")).toBeNull();
  });
});

describe("Gap 5 branding validation", () => {
  it("accepts valid branding, rejects bad color/logo/email", () => {
    expect(validateBranding({ productName: "Acme CRM", primaryColor: "#123abc", logoUrl: "https://x.example/logo.png", whiteLabel: true }).ok).toBe(true);
    expect(validateBranding({ primaryColor: "gold" }).ok).toBe(false);
    expect(validateBranding({ logoUrl: "javascript:alert(1)" }).ok).toBe(false);
    expect(validateBranding({ supportEmail: "nope" }).ok).toBe(false);
    expect(validateBranding({ productName: "  " }).ok).toBe(false);
  });
});

describe("Gap 5 activation checklist incl. AI assistant step", () => {
  it("records state only, tracks progress, validates AI email", () => {
    let state = emptyActivation();
    expect(activationProgress(state)).toEqual({ done: 0, total: 5, complete: false });
    state = setActivationStep(state, "ai_assistant", true, { aiAssistantEmail: "assistant@example.com" });
    expect(state.aiAssistant).toEqual({ status: "setup_recorded", accountEmail: "assistant@example.com" });
    expect(state.steps.ai_assistant.done).toBe(true);
    expect(state.steps.ai_assistant.completedAt).toBeTruthy();
    state = setActivationStep(state, "ai_assistant", false);
    expect(state.aiAssistant.status).toBe("not_started");
    expect(() => setActivationStep(state, "bogus", true)).toThrow(/Unknown activation step/);
    expect(() => setActivationStep(state, "ai_assistant", true, { aiAssistantEmail: "bad" })).toThrow(/valid email/);
  });
  it("normalize tolerates junk / partial persisted state", () => {
    expect(activationProgress(normalizeActivation(null)).done).toBe(0);
    const partial = normalizeActivation({ steps: { workspace: { done: true } }, aiAssistant: { status: "weird" } });
    expect(partial.steps.workspace.done).toBe(true);
    expect(partial.aiAssistant.status).toBe("not_started");
  });
});

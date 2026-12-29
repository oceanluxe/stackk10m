import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import {
  ENTITLEMENT_KEYS,
  PROGRAM_PLANS,
  SEED_PROGRAMS,
  checkEntitlement,
  defaultBillingState,
  hasEntitlement,
  moduleEnabledForProgram,
  pricingForProgram,
  publicProgramPricing,
  seedProgram,
  validateProgramConfig,
} from "../shared/programs";
import { EXTERNAL_FEATURES, INTERNAL_FEATURES } from "../shared/tenant";
import { featureEnvVars } from "../server/featureFlags";
import {
  billingConfigStatus,
  billingStateFromStripeEvent,
  constructBillingWebhookEvent,
  createProgramCheckout,
  entitlementGate,
  requireEntitlement,
} from "../server/services/billing/index";

// Pure/mocked only: no network, no real Stripe keys, no charges. The env
// values below are obvious test fixtures passed explicitly, never defaults.
const CONFIGURED_ENV = {
  FEATURE_BILLING: "true",
  STRIPE_SECRET_KEY: "test-secret-fixture",
  STRIPE_PRICE_ID_PROGRAM: "price_test_program",
  STRIPE_WEBHOOK_SECRET: "test-webhook-fixture",
};
const URLS = { successUrl: "https://example.com/billing/success", cancelUrl: "https://example.com/programs" };

describe("pricing truth (shared/programs)", () => {
  it("external is $50/month per program, internal free, white label optional, AI included", () => {
    expect(PROGRAM_PLANS.external.monthlyPriceUsd).toBe(50);
    expect(PROGRAM_PLANS.external.billingInterval).toBe("month");
    expect(PROGRAM_PLANS.external.perProgram).toBe(true);
    expect(PROGRAM_PLANS.internal.monthlyPriceUsd).toBe(0);
    expect(PROGRAM_PLANS.internal.billingInterval).toBeNull();
    for (const plan of [PROGRAM_PLANS.external, PROGRAM_PLANS.internal]) {
      expect(plan.whiteLabel).toBe("optional");
      expect(plan.aiAssistantIncluded).toBe(true);
      expect(plan.entitlements.ai_assistant).toBe(true);
      expect(plan.entitlements.white_label).toBe(true);
    }
  });

  it("entitlements per tier mirror the tenant feature tiers", () => {
    for (const k of Object.keys(INTERNAL_FEATURES))
      expect(PROGRAM_PLANS.internal.entitlements[k as keyof typeof INTERNAL_FEATURES])
        .toBe((INTERNAL_FEATURES as Record<string, boolean>)[k]);
    for (const k of Object.keys(EXTERNAL_FEATURES))
      expect(PROGRAM_PLANS.external.entitlements[k as keyof typeof EXTERNAL_FEATURES])
        .toBe((EXTERNAL_FEATURES as Record<string, boolean>)[k]);
    // Internal-only tools stay off the external $50 plan.
    expect(PROGRAM_PLANS.external.entitlements.dialer).toBe(false);
    expect(PROGRAM_PLANS.external.entitlements.rvm).toBe(false);
    expect(PROGRAM_PLANS.external.entitlements.skip_trace).toBe(false);
    expect(ENTITLEMENT_KEYS).toContain("ai_assistant");
  });

  it("every seed program carries pricing; undefined ones are not purchasable", () => {
    for (const p of SEED_PROGRAMS) {
      expect(p.pricing.externalMonthlyPriceUsd).toBe(50);
      expect(p.pricing.internalMonthlyPriceUsd).toBe(0);
      expect(p.pricing.whiteLabel).toBe("optional");
      expect(p.pricing.aiAssistantIncluded).toBe(true);
      expect(p.pricing.purchasable).toBe(p.pricing.availability === "available");
    }
    // Defined programs are available, SoFi included (its definition is defined).
    for (const slug of ["wholesaling", "working-pros", "solar", "sofi-referrals", "tech-devices", "merchant-world", "wear-goods"])
      expect(seedProgram(slug)!.pricing.availability, slug).toBe("available");
    // Undefined pricing/offer markers => not yet available, never purchasable.
    for (const slug of ["home-build", "digital-services"]) {
      const pricing = seedProgram(slug)!.pricing;
      expect(pricing.availability, slug).toBe("not_yet_available");
      expect(pricing.purchasable).toBe(false);
      expect(pricing.availabilityReason).toBeTruthy();
      expect(pricing.availabilityReason).not.toMatch(/\b(DRAFT|TBD|OPEN)\b/);
    }
  });

  it("public/API rows derive the same truth; unknown programs are not available", () => {
    // Shape of GET /api/public/programs rows (no definition/pricing fields).
    const row = (slug: string) => {
      const p = seedProgram(slug)!;
      return { slug: p.slug, name: p.name, sells: p.sells, audience: p.audience,
        offer: p.offer, monthlyPriceUsd: 50, commissionRule: p.commissionRule };
    };
    expect(publicProgramPricing(row("sofi-referrals")).purchasable).toBe(true);
    expect(publicProgramPricing(row("digital-services")).purchasable).toBe(false);
    expect(publicProgramPricing(row("home-build")).availability).toBe("not_yet_available");
    expect(publicProgramPricing({ slug: "no-such-program", offer: "Anything" }).purchasable).toBe(false);
    expect(publicProgramPricing(null).availability).toBe("not_yet_available");
  });

  it("a new undefined program validates as not yet available; explicit available cannot override undefined", () => {
    const v = validateProgramConfig({ slug: "brand-new", name: "Brand New", pipelineStages: ["lead", "closed_paid"] });
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.program.pricing.availability).toBe("not_yet_available");
    const forced = pricingForProgram({ offer: "Pricing OPEN", pricing: { availability: "available" } });
    expect(forced.purchasable).toBe(false);
    // Admin hold with a custom public reason is respected on a defined program.
    const held = pricingForProgram({ ...seedProgram("wholesaling")!,
      pricing: { availability: "not_yet_available", availabilityReason: "Opening to new teams next quarter." } });
    expect(held.availability).toBe("not_yet_available");
    expect(held.availabilityReason).toContain("next quarter");
  });

  it("billing status defaults are honest: internal free, external not configured, no invented Stripe ids", () => {
    expect(defaultBillingState("wholesaling", "internal"))
      .toMatchObject({ status: "internal_free", stripeCustomerId: null, stripeSubscriptionId: null });
    expect(defaultBillingState("wholesaling", "external"))
      .toMatchObject({ status: "not_configured", stripeCustomerId: null, stripeSubscriptionId: null, currentPeriodEnd: null });
  });
});

describe("entitlement helper + real module gate", () => {
  it("plan ∩ program ∩ billing status", () => {
    const w = seedProgram("wholesaling")!;
    expect(hasEntitlement({ tier: "external", program: w, billingStatus: "active" }, "mailer")).toBe(true);
    expect(hasEntitlement({ tier: "external", program: w, billingStatus: "trialing" }, "ai_assistant")).toBe(true);
    expect(checkEntitlement({ tier: "external", program: w, billingStatus: "active" }, "dialer").reason).toBe("not_in_plan");
    expect(checkEntitlement({ tier: "external", program: w, billingStatus: "past_due" }, "mailer").reason).toBe("billing_inactive");
    expect(checkEntitlement({ tier: "external", program: w, billingStatus: "not_configured" }, "mailer").allowed).toBe(false);
    expect(hasEntitlement({ tier: "internal", program: w, billingStatus: "internal_free" }, "dialer")).toBe(true);
    expect(checkEntitlement({ tier: "internal" }, "no_such_feature").reason).toBe("unknown_entitlement");
    // Feature-only check (no billing status) stays a visibility check.
    expect(hasEntitlement({ tier: "external", program: w }, "mailer")).toBe(true);
  });

  it("moduleEnabledForProgram gates through the entitlement helper", () => {
    const w = seedProgram("wholesaling")!;
    expect(moduleEnabledForProgram(w, "external", "dialer")).toBe(false);
    expect(moduleEnabledForProgram(w, "internal", "dialer")).toBe(true);
    expect(moduleEnabledForProgram(w, "external", "campaigns")).toBe(true);
    expect(moduleEnabledForProgram(w, "internal", "payments")).toBe(false);
  });

  it("server gate verdicts + middleware deny with structured 403", () => {
    expect(entitlementGate({ planTier: "external", billingStatus: "past_due" }, "mailer").code).toBe("BILLING_INACTIVE");
    expect(entitlementGate({ planTier: "external", billingStatus: "active" }, "dialer").code).toBe("ENTITLEMENT_REQUIRED");
    expect(entitlementGate({ planTier: "internal", billingStatus: "internal_free" }, "dialer").allowed).toBe(true);

    const res: any = { statusCode: 0, body: null,
      status(c: number) { this.statusCode = c; return this; },
      json(b: any) { this.body = b; return this; } };
    const next = vi.fn();
    requireEntitlement("dialer", () => ({ planTier: "external" as const, billingStatus: "active" as const }))({}, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe("ENTITLEMENT_REQUIRED");
    requireEntitlement("mailer", () => ({ planTier: "external" as const, billingStatus: "active" as const }))({}, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe("billing config gate (FEATURE_BILLING)", () => {
  it("flag is registered and defaults off with a clear blocker", () => {
    expect(featureEnvVars.billing).toBe("FEATURE_BILLING");
    const off = billingConfigStatus({});
    expect(off.enabled).toBe(false);
    expect(off.configured).toBe(false);
    expect(off.blocker).toContain("FEATURE_BILLING");
    expect(off.missing).toEqual(["STRIPE_SECRET_KEY", "STRIPE_PRICE_ID_PROGRAM", "STRIPE_WEBHOOK_SECRET"]);
  });

  it("flag on but Stripe env absent names exactly what is missing, never values", () => {
    const partial = billingConfigStatus({ FEATURE_BILLING: "true", STRIPE_SECRET_KEY: "test-secret-fixture" });
    expect(partial.configured).toBe(false);
    expect(partial.missing).toEqual(["STRIPE_PRICE_ID_PROGRAM", "STRIPE_WEBHOOK_SECRET"]);
    expect(JSON.stringify(partial)).not.toContain("test-secret-fixture");
    const ok = billingConfigStatus(CONFIGURED_ENV);
    expect(ok).toMatchObject({ enabled: true, configured: true, missing: [], blocker: null });
  });

  it(".env.example documents the flag and Stripe names with empty values only", () => {
    const env = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    expect(env).toContain("FEATURE_BILLING=false");
    for (const name of ["STRIPE_SECRET_KEY", "STRIPE_PRICE_ID_PROGRAM", "STRIPE_WEBHOOK_SECRET"])
      expect(env).toContain(`${name}=""`);
    expect(env).not.toMatch(/\bsk_(live|test)_[A-Za-z0-9]{8,}/);
  });
});

describe("checkout interface (mocked Stripe, no charges)", () => {
  const mockStripe = () => ({ checkout: { sessions: { create: vi.fn(async () => ({ id: "cs_test_fixture", url: "https://checkout.example/session" })) } } });

  it("disabled / not-configured returns blocker and never calls Stripe", async () => {
    const stripe = mockStripe();
    const disabled = await createProgramCheckout({ programSlug: "wholesaling", ...URLS }, { env: {}, stripeClient: stripe });
    expect(disabled).toMatchObject({ ok: false, code: "billing_disabled" });
    const missing = await createProgramCheckout({ programSlug: "wholesaling", ...URLS },
      { env: { FEATURE_BILLING: "true" }, stripeClient: stripe });
    expect(missing).toMatchObject({ ok: false, code: "billing_not_configured" });
    if (!missing.ok) expect(missing.missing).toContain("STRIPE_PRICE_ID_PROGRAM");
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("refuses unknown, not-yet-available and mispriced programs even when configured", async () => {
    const stripe = mockStripe();
    expect(await createProgramCheckout({ programSlug: "nope", ...URLS }, { env: CONFIGURED_ENV, stripeClient: stripe }))
      .toMatchObject({ ok: false, code: "program_not_found" });
    expect(await createProgramCheckout({ programSlug: "digital-services", ...URLS }, { env: CONFIGURED_ENV, stripeClient: stripe }))
      .toMatchObject({ ok: false, code: "program_not_available" });
    const mispriced = { ...seedProgram("wholesaling")!, monthlyPriceUsd: 75 };
    mispriced.pricing = pricingForProgram(mispriced);
    expect(await createProgramCheckout({ programSlug: "wholesaling", ...URLS },
      { env: CONFIGURED_ENV, stripeClient: stripe, program: mispriced }))
      .toMatchObject({ ok: false, code: "price_mismatch" });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("configured checkout creates one $50 program subscription session via the env price id", async () => {
    const stripe = mockStripe();
    const result = await createProgramCheckout(
      { programSlug: "sofi-referrals", ...URLS, customerEmail: "buyer@example.com", teamId: 7 },
      { env: CONFIGURED_ENV, stripeClient: stripe });
    expect(result).toMatchObject({ ok: true, checkoutUrl: "https://checkout.example/session", programSlug: "sofi-referrals" });
    const params = stripe.checkout.sessions.create.mock.calls[0][0] as any;
    expect(params.mode).toBe("subscription");
    expect(params.line_items).toEqual([{ price: "price_test_program", quantity: 1 }]);
    expect(params.metadata).toMatchObject({ programSlug: "sofi-referrals", planTier: "external", teamId: "7" });
    expect(params.subscription_data.metadata.programSlug).toBe("sofi-referrals");
    expect(JSON.stringify(params)).not.toContain("test-secret-fixture");
  });

  it("rejects non-https redirect URLs without calling Stripe", async () => {
    const stripe = mockStripe();
    const result = await createProgramCheckout(
      { programSlug: "wholesaling", successUrl: "http://evil.example/ok", cancelUrl: "/programs" },
      { env: CONFIGURED_ENV, stripeClient: stripe });
    expect(result).toMatchObject({ ok: false, code: "invalid_request" });
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });
});

describe("billing webhook (mocked verification, pure mapping)", () => {
  it("not-configured returns blocker; configured verifies via injected client", async () => {
    const stripe = { webhooks: { constructEvent: vi.fn(() => ({ type: "checkout.session.completed" })) } };
    expect(await constructBillingWebhookEvent("{}", "sig", { env: {}, stripeClient: stripe }))
      .toMatchObject({ ok: false, code: "billing_disabled" });
    expect(stripe.webhooks.constructEvent).not.toHaveBeenCalled();
    const ok = await constructBillingWebhookEvent("{}", "sig_fixture", { env: CONFIGURED_ENV, stripeClient: stripe });
    expect(ok.ok).toBe(true);
    expect(stripe.webhooks.constructEvent).toHaveBeenCalledWith("{}", "sig_fixture", "test-webhook-fixture");
  });

  it("maps events to billing state without inventing ids", () => {
    expect(billingStateFromStripeEvent({ type: "checkout.session.completed",
      data: { object: { payment_status: "paid", customer: "cus_fixture", subscription: "sub_fixture",
        metadata: { programSlug: "wholesaling" } } } }))
      .toMatchObject({ programSlug: "wholesaling", status: "active", stripeCustomerId: "cus_fixture", stripeSubscriptionId: "sub_fixture" });
    expect(billingStateFromStripeEvent({ type: "customer.subscription.updated",
      data: { object: { id: "sub_fixture", status: "past_due", customer: "cus_fixture",
        current_period_end: 1893456000, cancel_at_period_end: true, metadata: { programSlug: "solar" } } } }))
      .toMatchObject({ programSlug: "solar", status: "past_due", cancelAtPeriodEnd: true,
        currentPeriodEnd: new Date(1893456000 * 1000).toISOString() });
    expect(billingStateFromStripeEvent({ type: "customer.subscription.deleted",
      data: { object: { id: "sub_fixture", customer: "cus_fixture", metadata: {} } } }))
      .toMatchObject({ programSlug: null, status: "canceled" });
    expect(billingStateFromStripeEvent({ type: "invoice.payment_failed",
      data: { object: { customer: "cus_fixture", subscription: "sub_fixture", metadata: { programSlug: "solar" } } } }))
      .toMatchObject({ status: "past_due" });
    expect(billingStateFromStripeEvent({ type: "ping", data: { object: {} } })).toBeNull();
  });
});

describe("public programs page truthfulness", () => {
  it("public section gates signup on purchasable and shows not-yet-available", () => {
    const ui = readFileSync(new URL("../client/src/pages/programs.tsx", import.meta.url), "utf8");
    const publicSection = ui.slice(0, ui.indexOf("/** Setup wizard"));
    expect(publicSection).toContain("publicProgramPricing");
    expect(publicSection).toContain("PROGRAM_PLANS");
    expect(publicSection).toContain("Not yet available");
    expect(publicSection).toContain("/signup?program=${p.slug}");
    // The signup CTA only renders inside the available branch.
    expect(publicSection.indexOf("available ?")).toBeLessThan(publicSection.indexOf("/signup?program="));
    expect(publicSection).toContain("per program");
    expect(publicSection).toContain("White label optional");
    expect(publicSection).toContain("AI assistant included");
    // No undefined markers are printed as public copy in this section
    // (the guard helper name itself is not rendered text).
    const rendered = publicSection.replace(/hasUndefinedPublicMarker/g, "");
    expect(rendered).not.toMatch(/\b(DRAFT|TBD|OPEN)\b/);
  });
});

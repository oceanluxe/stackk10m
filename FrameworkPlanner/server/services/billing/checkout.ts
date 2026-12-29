// Checkout-ready program billing interface (FEATURE_BILLING-gated).
//
// One external program subscription = one Stripe Checkout session in
// subscription mode against STRIPE_PRICE_ID_PROGRAM (the $50/month
// recurring program price). Nothing here charges anyone: when the flag is
// off or Stripe env is absent, every call returns a clear not-configured
// blocker and no Stripe client is constructed. Programs that are not yet
// available (undefined definition/offer) and programs priced away from
// the $50 plan price are refused rather than sold at a wrong price.
import {
  EXTERNAL_PROGRAM_MONTHLY_PRICE_USD,
  pricingForProgram,
  seedProgram,
  type ProgramConfig,
} from "../../../shared/programs.js";
import {
  STRIPE_ENV_VARS,
  billingConfigStatus,
  stripeEnvValue,
  type BillingEnv,
} from "./config.js";

/** Minimal Stripe surface this module needs; tests inject a mock. */
export type StripeCheckoutClient = {
  checkout: {
    sessions: {
      create: (params: Record<string, unknown>) => Promise<{ id: string; url: string | null }>;
    };
  };
};

export type ProgramCheckoutRequest = {
  programSlug: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string | null;
  teamId?: number | string | null;
  userId?: number | string | null;
};

export type ProgramCheckoutResult =
  | { ok: true; checkoutUrl: string; sessionId: string; programSlug: string }
  | {
      ok: false;
      code:
        | "billing_disabled"
        | "billing_not_configured"
        | "program_not_found"
        | "program_not_available"
        | "price_mismatch"
        | "invalid_request"
        | "checkout_failed";
      message: string;
      missing?: string[];
    };

async function defaultStripeClient(secretKey: string): Promise<StripeCheckoutClient> {
  const mod: any = await import("stripe");
  const StripeCtor = mod.default ?? mod;
  // Same pinned API version as the existing Stripe routes.
  return new StripeCtor(secretKey, { apiVersion: "2026-04-22.dahlia" }) as StripeCheckoutClient;
}

function validRedirectUrl(raw: unknown): string | null {
  try {
    const url = new URL(String(raw || ""));
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)) return url.toString();
    return null;
  } catch {
    return null;
  }
}

export async function createProgramCheckout(
  request: ProgramCheckoutRequest,
  deps: { env?: BillingEnv; stripeClient?: StripeCheckoutClient; program?: ProgramConfig | null } = {},
): Promise<ProgramCheckoutResult> {
  const env = deps.env ?? process.env;
  const status = billingConfigStatus(env);
  if (!status.enabled) return { ok: false, code: "billing_disabled", message: status.blocker! };
  if (!status.configured)
    return { ok: false, code: "billing_not_configured", message: status.blocker!, missing: status.missing };

  const programSlug = String(request?.programSlug || "").trim();
  const program = deps.program ?? (programSlug ? seedProgram(programSlug) : null);
  if (!program || program.slug !== programSlug)
    return { ok: false, code: "program_not_found", message: `Program "${programSlug || "(empty)"}" was not found. No checkout was created.` };

  const pricing = pricingForProgram(program);
  if (!pricing.purchasable)
    return { ok: false, code: "program_not_available",
      message: `${program.name} is not yet available. ${pricing.availabilityReason || ""} No checkout was created.`.trim() };
  if (pricing.externalMonthlyPriceUsd !== EXTERNAL_PROGRAM_MONTHLY_PRICE_USD)
    return { ok: false, code: "price_mismatch",
      message: `${program.name} is priced at $${pricing.externalMonthlyPriceUsd}/month, but STRIPE_PRICE_ID_PROGRAM is the $${EXTERNAL_PROGRAM_MONTHLY_PRICE_USD}/month program price. Reset the program price to $${EXTERNAL_PROGRAM_MONTHLY_PRICE_USD} or create a matching Stripe price before checkout. No checkout was created.` };

  const successUrl = validRedirectUrl(request.successUrl);
  const cancelUrl = validRedirectUrl(request.cancelUrl);
  if (!successUrl || !cancelUrl)
    return { ok: false, code: "invalid_request",
      message: "successUrl and cancelUrl must be absolute https URLs (http only for localhost). No checkout was created." };
  const customerEmail = String(request.customerEmail || "").trim();
  if (customerEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customerEmail))
    return { ok: false, code: "invalid_request", message: "customerEmail is not a valid email address. No checkout was created." };

  const metadata: Record<string, string> = { programSlug, planTier: "external" };
  if (request.teamId != null && String(request.teamId).trim()) metadata.teamId = String(request.teamId);
  if (request.userId != null && String(request.userId).trim()) metadata.userId = String(request.userId);

  try {
    const stripe = deps.stripeClient
      ?? (await defaultStripeClient(stripeEnvValue(STRIPE_ENV_VARS.secretKey, env)));
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: stripeEnvValue(STRIPE_ENV_VARS.priceIdProgram, env), quantity: 1 }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      ...(customerEmail ? { customer_email: customerEmail } : {}),
      metadata,
      subscription_data: { metadata },
    });
    if (!session?.url)
      return { ok: false, code: "checkout_failed", message: "Stripe did not return a checkout URL. No charge was made by this call." };
    return { ok: true, checkoutUrl: session.url, sessionId: session.id, programSlug };
  } catch (e: any) {
    return { ok: false, code: "checkout_failed",
      message: `Stripe checkout could not be created: ${String(e?.message || e || "unknown error")}` };
  }
}

// Billing webhook verification + event → billing-state mapping.
// Verification is FEATURE_BILLING/config-gated exactly like checkout: when
// Stripe env is absent it returns the not-configured blocker instead of
// pretending to verify. The mapping is pure: it turns a verified Stripe
// event into ProgramBillingState fields for the caller to persist — it
// writes nothing itself and never invents ids or statuses.
import type { BillingStatus, ProgramBillingState } from "../../../shared/programs.js";
import {
  STRIPE_ENV_VARS,
  billingConfigStatus,
  stripeEnvValue,
  type BillingEnv,
} from "./config.js";

/** Minimal Stripe surface this module needs; tests inject a mock. */
export type StripeWebhookClient = {
  webhooks: {
    constructEvent: (rawBody: string | Buffer, signature: string, secret: string) => unknown;
  };
};

export type BillingWebhookResult =
  | { ok: true; event: any }
  | { ok: false; code: "billing_disabled" | "billing_not_configured" | "invalid_signature"; message: string; missing?: string[] };

async function defaultStripeClient(secretKey: string): Promise<StripeWebhookClient> {
  const mod: any = await import("stripe");
  const StripeCtor = mod.default ?? mod;
  return new StripeCtor(secretKey, { apiVersion: "2026-04-22.dahlia" }) as StripeWebhookClient;
}

export async function constructBillingWebhookEvent(
  rawBody: string | Buffer,
  signature: string | null | undefined,
  deps: { env?: BillingEnv; stripeClient?: StripeWebhookClient } = {},
): Promise<BillingWebhookResult> {
  const env = deps.env ?? process.env;
  const status = billingConfigStatus(env);
  if (!status.enabled) return { ok: false, code: "billing_disabled", message: status.blocker! };
  if (!status.configured)
    return { ok: false, code: "billing_not_configured", message: status.blocker!, missing: status.missing };
  const sig = String(signature || "").trim();
  if (!sig) return { ok: false, code: "invalid_signature", message: "Missing stripe-signature header." };
  try {
    const stripe = deps.stripeClient
      ?? (await defaultStripeClient(stripeEnvValue(STRIPE_ENV_VARS.secretKey, env)));
    const event = stripe.webhooks.constructEvent(
      rawBody, sig, stripeEnvValue(STRIPE_ENV_VARS.webhookSecret, env));
    return { ok: true, event };
  } catch (e: any) {
    return { ok: false, code: "invalid_signature",
      message: `Stripe webhook signature verification failed: ${String(e?.message || e || "unknown error")}` };
  }
}

const idOf = (v: any): string | null =>
  typeof v === "string" && v ? v : (v && typeof v.id === "string" ? v.id : null);

function mapSubscriptionStatus(raw: unknown): BillingStatus {
  switch (String(raw || "")) {
    case "active": return "active";
    case "trialing": return "trialing";
    case "past_due": case "unpaid": return "past_due";
    case "canceled": case "incomplete_expired": return "canceled";
    default: return "incomplete"; // incomplete, paused, unknown: not entitled
  }
}

/** Map a verified Stripe event to billing-state fields, or null when the
 *  event carries no program-billing state change. programSlug comes from
 *  the metadata checkout set; absent metadata stays null, never guessed. */
export function billingStateFromStripeEvent(
  event: any,
): (Partial<ProgramBillingState> & { programSlug: string | null }) | null {
  const type = String(event?.type || "");
  const obj = event?.data?.object;
  if (!obj || typeof obj !== "object") return null;
  const programSlug = typeof obj.metadata?.programSlug === "string" ? obj.metadata.programSlug : null;

  if (type === "checkout.session.completed") {
    return { programSlug, planTier: "external",
      status: obj.payment_status === "paid" ? "active" : "incomplete",
      stripeCustomerId: idOf(obj.customer),
      stripeSubscriptionId: idOf(obj.subscription) };
  }
  if (type === "customer.subscription.created" || type === "customer.subscription.updated") {
    return { programSlug, planTier: "external",
      status: mapSubscriptionStatus(obj.status),
      stripeCustomerId: idOf(obj.customer),
      stripeSubscriptionId: idOf(obj.id),
      currentPeriodEnd: Number.isFinite(Number(obj.current_period_end))
        ? new Date(Number(obj.current_period_end) * 1000).toISOString() : null,
      cancelAtPeriodEnd: Boolean(obj.cancel_at_period_end) };
  }
  if (type === "customer.subscription.deleted") {
    return { programSlug, planTier: "external", status: "canceled",
      stripeCustomerId: idOf(obj.customer),
      stripeSubscriptionId: idOf(obj.id),
      cancelAtPeriodEnd: false };
  }
  if (type === "invoice.payment_failed") {
    return { programSlug, planTier: "external", status: "past_due",
      stripeCustomerId: idOf(obj.customer),
      stripeSubscriptionId: idOf(obj.subscription) };
  }
  return null;
}

// Billing configuration truth. Program billing is OFF unless FEATURE_BILLING
// is explicitly true AND the three Stripe env vars are present in the server
// environment. Only env var NAMES live in code — never key values, never
// invented placeholders. Status/blocker output names what is missing
// without ever echoing a secret value.
import { parseEnvBool } from "../../featureFlags.js";

export const BILLING_FEATURE_FLAG = "FEATURE_BILLING" as const;
export const STRIPE_ENV_VARS = {
  secretKey: "STRIPE_SECRET_KEY",
  priceIdProgram: "STRIPE_PRICE_ID_PROGRAM",
  webhookSecret: "STRIPE_WEBHOOK_SECRET",
} as const;

export type BillingEnv = Record<string, string | undefined>;

export type BillingConfigStatus = {
  /** FEATURE_BILLING parses to true. */
  enabled: boolean;
  /** Enabled and every required Stripe env var is present. */
  configured: boolean;
  /** Names of required Stripe env vars that are absent/empty. */
  missing: string[];
  /** Human blocker when not configured; null when configured. */
  blocker: string | null;
};

const SETUP_STEP =
  "Set FEATURE_BILLING=true and provide STRIPE_SECRET_KEY, " +
  "STRIPE_PRICE_ID_PROGRAM (the $50/month recurring program price) and " +
  "STRIPE_WEBHOOK_SECRET in the server environment, then restart/redeploy.";

export function billingConfigStatus(env: BillingEnv = process.env): BillingConfigStatus {
  const enabled = parseEnvBool(env[BILLING_FEATURE_FLAG]) === true;
  const missing = Object.values(STRIPE_ENV_VARS)
    .filter((name) => !String(env[name] || "").trim());
  const configured = enabled && missing.length === 0;
  let blocker: string | null = null;
  if (!enabled) {
    blocker = `Billing is disabled: FEATURE_BILLING is not true, so no checkout can be created and no charge can occur. ${SETUP_STEP}`;
  } else if (missing.length > 0) {
    blocker = `Billing is not configured: missing ${missing.join(", ")}. No checkout was created and no charge occurred. ${SETUP_STEP}`;
  }
  return { enabled, configured, missing, blocker };
}

/** Read a configured Stripe env value. Call only after billingConfigStatus
 *  reports configured; the value is for the Stripe client, never logged. */
export function stripeEnvValue(
  name: (typeof STRIPE_ENV_VARS)[keyof typeof STRIPE_ENV_VARS],
  env: BillingEnv = process.env,
): string {
  return String(env[name] || "").trim();
}

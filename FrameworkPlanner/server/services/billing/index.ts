// Program billing: FEATURE_BILLING-gated, checkout-ready Stripe interface.
// Off/not-configured by default — see config.ts for the exact env step.
// Pricing/entitlement truth lives in shared/programs.ts (PROGRAM_PLANS).
export * from "./config.js";
export * from "./checkout.js";
export * from "./webhook.js";
export * from "./entitlements.js";

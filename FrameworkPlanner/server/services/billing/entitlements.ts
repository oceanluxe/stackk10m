// Server-side entitlement gate: plan tier ∩ program config ∩ billing
// status, via the shared checkEntitlement truth. Use entitlementGate for
// a verdict object, or requireEntitlement as route middleware. The shared
// helper is also wired into moduleEnabledForProgram (nav/module gate).
import {
  ENTITLEMENT_LABELS,
  checkEntitlement,
  type BillingStatus,
  type EntitlementCheck,
  type EntitlementKey,
  type PlanTierId,
  type ProgramConfig,
} from "../../../shared/programs.js";

export type EntitlementGateInput = {
  planTier: PlanTierId;
  program?: ProgramConfig | null;
  billingStatus?: BillingStatus | null;
};

export type EntitlementGateVerdict = EntitlementCheck & {
  code: "ENTITLED" | "ENTITLEMENT_REQUIRED" | "BILLING_INACTIVE";
  message: string;
};

export function entitlementGate(
  input: EntitlementGateInput,
  entitlement: EntitlementKey | string,
): EntitlementGateVerdict {
  const check = checkEntitlement(input, entitlement);
  const label = ENTITLEMENT_LABELS[entitlement as EntitlementKey] || entitlement;
  if (check.allowed)
    return { ...check, code: "ENTITLED", message: `${label} is included in the ${check.planTier} plan.` };
  if (check.reason === "billing_inactive")
    return { ...check, code: "BILLING_INACTIVE",
      message: `Billing is not active for this program (status: ${input.billingStatus}), so ${label} is unavailable until the subscription is active.` };
  if (check.reason === "disabled_for_program")
    return { ...check, code: "ENTITLEMENT_REQUIRED",
      message: `${label} is not enabled for this program.` };
  return { ...check, code: "ENTITLEMENT_REQUIRED",
    message: `${label} is not included in the ${check.planTier} plan.` };
}

/** Express-style middleware factory. `resolve` supplies the caller's plan
 *  tier, program and billing status per request; denial is a structured
 *  403, never a silent pass. */
export function requireEntitlement(
  entitlement: EntitlementKey | string,
  resolve: (req: any) => EntitlementGateInput,
) {
  return (req: any, res: any, next: any) => {
    const verdict = entitlementGate(resolve(req), entitlement);
    if (verdict.allowed) return next();
    return res.status(403).json({
      code: verdict.code,
      entitlement: verdict.entitlement,
      planTier: verdict.planTier,
      reason: verdict.reason,
      message: verdict.message,
    });
  };
}

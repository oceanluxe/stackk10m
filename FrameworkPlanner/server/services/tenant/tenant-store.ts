// Gap 5: tenant config persistence + resolution.
// Resolution order: tenant_configs row for the team, with deployment env
// overrides (TENANT_TIER, TENANT_PRODUCT_NAME, TENANT_LOGO_URL,
// TENANT_PRIMARY_COLOR, TENANT_SUPPORT_EMAIL) winning when set — that is how
// a white-label deployment is pinned without a diverging fork. No row and
// no env = internal tier (Ocean Luxe), full features.
import { sql } from "drizzle-orm";
import { db } from "../../db.js";
import {
  tenantConfig, normalizeActivation, validateBranding,
  type ActivationState, type TenantBranding, type TenantConfig, type TenantTier,
} from "../../../shared/tenant.js";

export type ResolvedTenant = {
  teamId: number | null;
  config: TenantConfig;
  activation: ActivationState;
  source: "db" | "env" | "default";
};

function envTier(): TenantTier | null {
  const raw = String(process.env.TENANT_TIER || "").trim().toLowerCase();
  return raw === "external" || raw === "internal" ? raw : null;
}
function envBranding(): Partial<TenantBranding> {
  const out: Partial<TenantBranding> = {};
  if (process.env.TENANT_PRODUCT_NAME) out.productName = process.env.TENANT_PRODUCT_NAME;
  if (process.env.TENANT_LOGO_URL) out.logoUrl = process.env.TENANT_LOGO_URL;
  if (process.env.TENANT_PRIMARY_COLOR) out.primaryColor = process.env.TENANT_PRIMARY_COLOR;
  if (process.env.TENANT_SUPPORT_EMAIL) out.supportEmail = process.env.TENANT_SUPPORT_EMAIL;
  if (process.env.TENANT_WHITE_LABEL) out.whiteLabel = /^(1|true|yes|on)$/i.test(process.env.TENANT_WHITE_LABEL.trim());
  const checked = validateBranding(out);
  return checked.ok ? checked.branding : {};
}

const cache = new Map<number, { at: number; value: ResolvedTenant }>();
const CACHE_MS = 30_000;
export function clearTenantCache(teamId?: number) {
  if (teamId) cache.delete(teamId); else cache.clear();
}

export async function resolveTenant(teamId: number | null): Promise<ResolvedTenant> {
  if (teamId && cache.has(teamId) && Date.now() - cache.get(teamId)!.at < CACHE_MS) {
    return cache.get(teamId)!.value;
  }
  let row: any = null;
  let lookupFailed = false;
  if (teamId) {
    try {
      const res: any = await db.execute(sql`
        SELECT tier, branding, activation FROM tenant_configs WHERE team_id = ${teamId} LIMIT 1`);
      row = res?.rows?.[0] || null;
    } catch {
      lookupFailed = true;
    }
  }
  // Fail closed (P0 slice 2): a team with no tenant row, or a failed lookup,
  // resolves EXTERNAL unless the deployment pins TENANT_TIER. Migration 0081
  // seeds existing teams internal so current Ocean Luxe teams keep access;
  // new/external teams never inherit internal features by omission.
  const tier = envTier() || (row?.tier === "internal" && !lookupFailed ? "internal" : "external");
  const dbBranding = row?.branding && typeof row.branding === "object" ? row.branding : {};
  const checked = validateBranding(dbBranding);
  const branding = { ...(checked.ok ? checked.branding : {}), ...envBranding() };
  const value: ResolvedTenant = {
    teamId,
    config: tenantConfig({ tier, branding }),
    activation: normalizeActivation(row?.activation),
    source: envTier() || Object.keys(envBranding()).length ? "env" : row ? "db" : "default",
  };
  if (teamId) cache.set(teamId, { at: Date.now(), value });
  return value;
}

export async function saveTenantConfig(input: {
  teamId: number; updatedBy: number;
  tier?: TenantTier; branding?: Partial<TenantBranding>; activation?: ActivationState;
}): Promise<ResolvedTenant> {
  const current = await resolveTenant(input.teamId);
  const tier = input.tier || current.config.tier;
  const branding = { ...current.config.branding, ...(input.branding || {}) };
  const activation = input.activation || current.activation;
  await db.execute(sql`
    INSERT INTO tenant_configs (team_id, tier, branding, activation, updated_by)
    VALUES (${input.teamId}, ${tier}, ${JSON.stringify(branding)}::jsonb,
            ${JSON.stringify(activation)}::jsonb, ${input.updatedBy})
    ON CONFLICT (team_id) DO UPDATE SET
      tier = EXCLUDED.tier, branding = EXCLUDED.branding,
      activation = EXCLUDED.activation, updated_by = EXCLUDED.updated_by,
      updated_at = NOW()`);
  clearTenantCache(input.teamId);
  return resolveTenant(input.teamId);
}

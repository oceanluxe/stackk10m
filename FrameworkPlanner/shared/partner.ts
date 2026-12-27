// Phase C universal Partner entity (Dec 17, 2026): the demand/fulfilment
// side of every program — cash buyers, pros, solar partner, supplier,
// merchants (never "vendors"), skilled providers, contractors, platform.
// Design choice: a new `partners` table, not extending `buyers` in place.
// Buyers columns are wholesaling-shaped (buy box, proof of funds) and legacy
// foreign keys (buyer_profiles, deal_assignments, buyer_communications)
// point at buyers; a parallel table with legacy_buyer_id mirrors the Phase B
// Opportunity/Asset split, keeps legacy reads working, and makes cutover a
// flag flip instead of a destructive rename. Closed = paid and RELAS are
// untouched. Unknown = no-data, never invented.
import { DEFAULT_PROGRAM_SLUG, PARTNER_TYPES, type PartnerType } from "./programs.js";
export { PARTNER_TYPES, type PartnerType };

export const UNIVERSAL_PARTNERS_FLAG = "FEATURE_UNIVERSAL_PARTNERS";
/** Flag off (default) = legacy buyers-backed behaviour, unchanged. */
export function universalPartnersEnabled(env: Record<string, string | undefined> = {}): boolean {
  const v = String(env[UNIVERSAL_PARTNERS_FLAG] ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export const PARTNER_STATUSES = ["active", "inactive", "paused", "archived"] as const;
export type PartnerStatus = typeof PARTNER_STATUSES[number];

export type PartnerRecord = {
  id?: number; legacyBuyerId: number | null; programSlug: string;
  type: PartnerType; name: string; company: string | null;
  email: string | null; phone: string | null; status: string;
  tags: string[]; notes: string | null;
  attributes: Record<string, unknown>; customFields: Record<string, unknown>;
  lastContactAt: string | null;
};
/** Loose legacy row shape: buyers columns, camelCase as storage returns. */
export type LegacyBuyerRow = Record<string, any> & { id: number };
/** buyer_profiles row (snake_case from raw SQL, camelCase tolerated). */
export type LegacyBuyerProfileRow = Record<string, any>;

/** Default partner type when a legacy buyer row migrates, by program. */
export const DEFAULT_PARTNER_TYPE_BY_PROGRAM: Record<string, PartnerType> = {
  "wholesaling": "cash_buyer", "working-pros": "pro", "solar": "solar_partner",
  "sofi-referrals": "platform", "tech-devices": "supplier",
  "merchant-world": "merchant", "home-build": "skilled_provider",
  "digital-services": "contractor",
};

const str = (v: any): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: any): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const arr = (v: any): string[] => (Array.isArray(v) ? v.map(String) : []);
const iso = (v: any): string | null => {
  if (!v) return null; const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
function pick(row: Record<string, any>, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (row[k] !== undefined && row[k] !== null) out[k] = row[k];
  return out;
}

// Buy-box columns: wholesaling partner attributes, preserved losslessly
// (arrays, money strings and timestamps exactly as stored).
const BUY_BOX_KEYS = ["preferredPropertyTypes", "preferredAreas", "zipCodes",
  "minBudget", "maxBudget", "minPrice", "maxPrice", "minBeds", "maxBeds",
  "propertyTypes", "dealsPerMonth", "proofOfFunds", "proofOfFundsVerifiedAt",
  "proofOfFundsNotes", "isVip", "totalDeals", "totalRevenue",
  "dedupeKey", "doNotCall", "dncUpdatedAt"];

/**
 * Pure mapping: one legacy buyer (+ optional buyer_profiles row) -> Partner.
 * Buy box lands in attributes.buyBox verbatim and scalar fields mirror into
 * the wholesaling partner custom fields. Nothing is invented.
 */
export function mapBuyerToPartner(row: LegacyBuyerRow, profile?: LegacyBuyerProfileRow | null): PartnerRecord {
  const programSlug = str(row.programSlug) || DEFAULT_PROGRAM_SLUG;
  const type = (PARTNER_TYPES as readonly string[]).includes(String(row.type || ""))
    ? (row.type as PartnerType)
    : (DEFAULT_PARTNER_TYPE_BY_PROGRAM[programSlug] || "generic");
  const buyBox = pick(row, BUY_BOX_KEYS);
  const attributes: Record<string, unknown> = {};
  if (Object.keys(buyBox).length) attributes.buyBox = buyBox;
  if (profile) {
    attributes.buyerProfile = {
      targetStates: arr(profile.targetStates ?? profile.target_states),
      targetZips: arr(profile.targetZips ?? profile.target_zips),
      strategies: arr(profile.strategies),
      minSpread: profile.minSpread ?? profile.min_spread ?? null,
      minYield: profile.minYield ?? profile.min_yield ?? null,
    };
  }
  const customFields: Record<string, unknown> = {};
  if (row.proofOfFunds !== undefined && row.proofOfFunds !== null) customFields.proof_of_funds = Boolean(row.proofOfFunds);
  if (num(row.minBudget) !== null) customFields.min_budget = num(row.minBudget);
  if (num(row.maxBudget) !== null) customFields.max_budget = num(row.maxBudget);
  if (num(row.dealsPerMonth) !== null) customFields.deals_per_month = num(row.dealsPerMonth);
  return {
    legacyBuyerId: row.id, programSlug, type,
    name: str(row.name) || `Partner ${row.id}`, company: str(row.company),
    email: str(row.email), phone: str(row.phone),
    status: str(row.status) || "active", tags: arr(row.tags), notes: str(row.notes),
    attributes, customFields, lastContactAt: iso(row.lastContactDate ?? row.lastContactAt),
  };
}

export type PartnerBackfillPlan = {
  dryRun: true;
  sourceCount: number; alreadyMigrated: number; toCreate: number;
  byProgram: Record<string, number>; byType: Record<string, number>;
  items: PartnerRecord[];
  reconciliation: { sourceEqualsMigratedPlusToCreate: boolean; duplicateLegacyIds: number[] };
};
/**
 * Dry-run planner. Idempotency key is legacyBuyerId: rows already present
 * in partners are skipped, so re-running creates nothing new.
 */
export function planPartnerBackfill(
  rows: LegacyBuyerRow[], existingLegacyBuyerIds: Iterable<number> = [],
  profilesByBuyerId: Map<number, LegacyBuyerProfileRow> = new Map(),
): PartnerBackfillPlan {
  const existing = new Set(existingLegacyBuyerIds);
  const seen = new Set<number>(); const duplicates: number[] = [];
  const items: PartnerRecord[] = [];
  const byProgram: Record<string, number> = {}; const byType: Record<string, number> = {};
  let alreadyMigrated = 0;
  for (const row of rows) {
    if (seen.has(row.id)) { duplicates.push(row.id); continue; }
    seen.add(row.id);
    if (existing.has(row.id)) { alreadyMigrated++; continue; }
    const item = mapBuyerToPartner(row, profilesByBuyerId.get(row.id) || null);
    items.push(item);
    byProgram[item.programSlug] = (byProgram[item.programSlug] || 0) + 1;
    byType[item.type] = (byType[item.type] || 0) + 1;
  }
  return {
    dryRun: true, sourceCount: seen.size, alreadyMigrated, toCreate: items.length,
    byProgram, byType, items,
    reconciliation: {
      sourceEqualsMigratedPlusToCreate: seen.size === alreadyMigrated + items.length,
      duplicateLegacyIds: duplicates,
    },
  };
}

/** Legacy buyer read shape for the Partners page during flag-gated cutover. */
export function partnerToLegacyBuyerShape(partner: PartnerRecord & { id?: number }): Record<string, unknown> {
  const b = ((partner.attributes || {}).buyBox || {}) as Record<string, any>;
  return {
    id: partner.legacyBuyerId ?? partner.id,
    universalPartnerId: partner.id ?? null,
    legacyBuyerId: partner.legacyBuyerId, programSlug: partner.programSlug,
    type: partner.type, name: partner.name, company: partner.company,
    email: partner.email, phone: partner.phone, status: partner.status,
    tags: partner.tags, notes: partner.notes, lastContactDate: partner.lastContactAt,
    preferredPropertyTypes: b.preferredPropertyTypes ?? null,
    preferredAreas: b.preferredAreas ?? null, zipCodes: b.zipCodes ?? null,
    minBudget: b.minBudget ?? null, maxBudget: b.maxBudget ?? null,
    minPrice: b.minPrice ?? null, maxPrice: b.maxPrice ?? null,
    minBeds: b.minBeds ?? null, maxBeds: b.maxBeds ?? null,
    propertyTypes: b.propertyTypes ?? null, dealsPerMonth: b.dealsPerMonth ?? null,
    proofOfFunds: b.proofOfFunds ?? null,
    proofOfFundsVerifiedAt: b.proofOfFundsVerifiedAt ?? null,
    proofOfFundsNotes: b.proofOfFundsNotes ?? null, isVip: b.isVip ?? null,
    totalDeals: b.totalDeals ?? null, totalRevenue: b.totalRevenue ?? null,
    doNotCall: b.doNotCall ?? null, dncUpdatedAt: b.dncUpdatedAt ?? null,
    attributes: partner.attributes, customFields: partner.customFields,
  };
}

// P0 slice 4: emit ONLY present fields (see opportunity-asset.ts) — a
// one-field PATCH must not reset program/type/status or wipe the buy-box.
const hasField = (input: any, key: string) =>
  input !== null && typeof input === "object" && key in input && input[key] !== undefined;

export function validatePartnerInput(input: any, allowedTypes?: PartnerType[]):
  { ok: true; value: Partial<PartnerRecord> } | { ok: false; error: string } {
  const value: Partial<PartnerRecord> = {};
  if (hasField(input, "name")) {
    const name = str(input.name);
    if (!name) return { ok: false, error: "Partner name required" };
    value.name = name;
  }
  if (hasField(input, "type")) {
    const type = str(input.type) as PartnerType | null;
    if (!type || !PARTNER_TYPES.includes(type))
      return { ok: false, error: `Partner type must be one of ${PARTNER_TYPES.join(", ")}` };
    if (allowedTypes?.length && !allowedTypes.includes(type))
      return { ok: false, error: `Partner type for this program must be one of ${allowedTypes.join(", ")}` };
    value.type = type;
  }
  if (hasField(input, "programSlug")) {
    const slug = str(input.programSlug);
    if (!slug) return { ok: false, error: "programSlug must not be empty" };
    value.programSlug = slug;
  }
  if (hasField(input, "email")) {
    const email = str(input.email);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return { ok: false, error: "Partner email must be a valid email" };
    value.email = email;
  }
  if (hasField(input, "company")) value.company = str(input.company);
  if (hasField(input, "phone")) value.phone = str(input.phone);
  if (hasField(input, "status")) {
    const status = str(input.status);
    if (!status) return { ok: false, error: "Partner status must not be empty" };
    value.status = status;
  }
  if (hasField(input, "tags")) value.tags = arr(input.tags);
  if (hasField(input, "notes")) value.notes = str(input.notes);
  if (hasField(input, "attributes")) {
    if (!input.attributes || typeof input.attributes !== "object" || Array.isArray(input.attributes))
      return { ok: false, error: "attributes must be an object" };
    value.attributes = input.attributes;
  }
  if (hasField(input, "customFields")) {
    if (!input.customFields || typeof input.customFields !== "object" || Array.isArray(input.customFields))
      return { ok: false, error: "customFields must be an object" };
    value.customFields = input.customFields;
  }
  if (hasField(input, "lastContactAt") || hasField(input, "lastContactDate"))
    value.lastContactAt = iso(input.lastContactAt ?? input.lastContactDate);
  // legacyBuyerId is system-owned (backfill); client values are stripped.
  return { ok: true, value };
}

/**
 * Wholesaling buyer-match scoring over universal partners. Same weights and
 * reasons as the legacy recompute in server/routes.ts (target zip +0.4,
 * target state +0.2, minimum spread +0.3, bought-in-zip history +0.3), so
 * flag-on results are at parity with flag-off for migrated buyers. Only
 * wholesaling cash buyers are scored; other programs' partners never leak in.
 */
export function scoreWholesalePartnerMatches(
  deal: { zipCode?: string | null; state?: string | null; spread?: number | null },
  partners: (PartnerRecord & { id?: number })[],
  historyLegacyBuyerIds: Iterable<number> = [],
): { partnerId: number | null; buyerId: number; scoreInt: number; reasons: string[] }[] {
  const history = new Set(historyLegacyBuyerIds);
  const dealZipCode = String(deal.zipCode || "").trim();
  const dealState = String(deal.state || "").trim();
  return partners
    .filter(p => (p.programSlug || DEFAULT_PROGRAM_SLUG) === "wholesaling" && p.type === "cash_buyer")
    .map(p => {
      const profile = ((p.attributes || {}).buyerProfile || {}) as Record<string, any>;
      const buyBox = ((p.attributes || {}).buyBox || {}) as Record<string, any>;
      const targetZips = arr(profile.targetZips).length ? arr(profile.targetZips) : arr(buyBox.zipCodes);
      const targetStates = arr(profile.targetStates);
      const minSpread = num(profile.minSpread);
      let score = 0; const reasons: string[] = [];
      if (dealZipCode && targetZips.includes(dealZipCode)) { score += 0.4; reasons.push(`Invests in ${dealZipCode}`); }
      if (dealState && targetStates.includes(dealState)) { score += 0.2; reasons.push(`Invests in ${dealState}`); }
      if (deal.spread !== null && deal.spread !== undefined && minSpread !== null && deal.spread >= minSpread) {
        score += 0.3; reasons.push("Meets minimum spread");
      }
      if (p.legacyBuyerId !== null && history.has(p.legacyBuyerId) && dealZipCode) {
        score += 0.3; reasons.push(`Has bought in ${dealZipCode}`);
      }
      return {
        partnerId: p.id ?? null,
        buyerId: p.legacyBuyerId ?? p.id ?? 0,
        scoreInt: Math.max(0, Math.round(score * 1000)), reasons,
      };
    })
    .filter(m => m.scoreInt > 0)
    .sort((a, b) => b.scoreInt - a.scoreInt)
    .slice(0, 50);
}

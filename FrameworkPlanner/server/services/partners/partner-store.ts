// Universal Partner persistence + backfill executor (Phase C).
// Backfill is dry-run by default: planning reads legacy buyers (and
// buyer_profiles when present) plus already-migrated legacy ids, writes
// nothing. Apply inserts with ON CONFLICT (legacy_buyer_id) DO NOTHING, so
// re-runs are idempotent. Legacy buyers is never updated or dropped here.
import { sql } from "drizzle-orm";
import { db } from "../../db.js";
import {
  planPartnerBackfill, type PartnerRecord,
} from "../../../shared/partner.js";

const rows = (res: any): any[] => res?.rows || [];
const PARTNER_COLS = sql`id, legacy_buyer_id AS "legacyBuyerId", program_slug AS "programSlug",
  type, name, company, email, phone, status, tags, notes, attributes,
  custom_fields AS "customFields", last_contact_at AS "lastContactAt",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function listPartners(program: string | null, garden: boolean, limit = 50, offset = 0) {
  const res: any = await db.execute(sql`
    SELECT ${PARTNER_COLS} FROM partners
    WHERE (${garden} OR ${program}::text IS NULL OR program_slug = ${program})
    ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`);
  return rows(res);
}
export async function getPartner(id: number) {
  const res: any = await db.execute(sql`
    SELECT ${PARTNER_COLS} FROM partners WHERE id = ${id} OR legacy_buyer_id = ${id}
    ORDER BY (id = ${id}) DESC LIMIT 1`);
  return rows(res)[0] || null;
}
export async function createPartner(v: Partial<PartnerRecord>) {
  const res: any = await db.execute(sql`
    INSERT INTO partners (legacy_buyer_id, program_slug, type, name, company, email,
      phone, status, tags, notes, attributes, custom_fields, last_contact_at)
    VALUES (${v.legacyBuyerId ?? null}, ${v.programSlug || "wholesaling"}, ${v.type || "generic"},
      ${v.name || "Untitled partner"}, ${v.company ?? null}, ${v.email ?? null},
      ${v.phone ?? null}, ${v.status || "active"}, ${v.tags || []}::text[], ${v.notes ?? null},
      ${JSON.stringify(v.attributes || {})}::jsonb,
      ${JSON.stringify(v.customFields || {})}::jsonb, ${v.lastContactAt ?? null})
    RETURNING ${PARTNER_COLS}`);
  return rows(res)[0];
}
// P0 slice 4: partial PATCH merge — absent fields keep current values; JSON
// bags merge by key (buy-box nested under attributes.buyBox merges too).
export function mergePartnerPatch(current: any, v: Partial<PartnerRecord>) {
  const mergedAttributes = v.attributes
    ? { ...(current.attributes || {}), ...v.attributes,
        ...((v.attributes as any).buyBox || (current.attributes as any)?.buyBox
          ? { buyBox: { ...((current.attributes as any)?.buyBox || {}), ...((v.attributes as any).buyBox || {}) } } : {}) }
    : current.attributes;
  return { ...current, ...v, attributes: mergedAttributes,
    customFields: v.customFields ? { ...(current.customFields || {}), ...v.customFields } : current.customFields };
}
export async function updatePartner(id: number, v: Partial<PartnerRecord>) {
  const current = await getPartner(id);
  if (!current) return null;
  const merged = mergePartnerPatch(current, v);
  const res: any = await db.execute(sql`
    UPDATE partners SET program_slug=${merged.programSlug}, type=${merged.type},
      name=${merged.name}, company=${merged.company ?? null}, email=${merged.email ?? null},
      phone=${merged.phone ?? null}, status=${merged.status}, tags=${merged.tags || []}::text[],
      notes=${merged.notes ?? null},
      attributes=${JSON.stringify(merged.attributes || {})}::jsonb,
      custom_fields=${JSON.stringify(merged.customFields || {})}::jsonb,
      last_contact_at=${merged.lastContactAt ?? null}, updated_at=NOW()
    WHERE id=${current.id} RETURNING ${PARTNER_COLS}`);
  return rows(res)[0] || null;
}

/** Wholesaling cash-buyer partners for buyer matching (flag-on path). */
export async function listWholesaleCashBuyerPartners(limit = 2000) {
  const res: any = await db.execute(sql`
    SELECT ${PARTNER_COLS} FROM partners
    WHERE program_slug = 'wholesaling' AND type = 'cash_buyer'
    ORDER BY id DESC LIMIT ${limit}`);
  return rows(res);
}

const snakeToCamelBuyer = (r: any) => ({
  ...r, programSlug: r.program_slug, preferredPropertyTypes: r.preferred_property_types,
  preferredAreas: r.preferred_areas, zipCodes: r.zip_codes,
  minBudget: r.min_budget, maxBudget: r.max_budget, minPrice: r.min_price,
  maxPrice: r.max_price, minBeds: r.min_beds, maxBeds: r.max_beds,
  propertyTypes: r.property_types, dealsPerMonth: r.deals_per_month,
  proofOfFunds: r.proof_of_funds, proofOfFundsVerifiedAt: r.proof_of_funds_verified_at,
  proofOfFundsNotes: r.proof_of_funds_notes, isVip: r.is_vip,
  totalDeals: r.total_deals, totalRevenue: r.total_revenue,
  lastContactDate: r.last_contact_date, dedupeKey: r.dedupe_key,
  doNotCall: r.do_not_call, dncUpdatedAt: r.dnc_updated_at,
});

/** Dry-run plan from live tables. Reads only; safe to run anywhere. */
export async function planPartnerBackfillFromDb() {
  const legacy: any = await db.execute(sql`SELECT * FROM buyers ORDER BY id`);
  const migrated: any = await db.execute(sql`
    SELECT legacy_buyer_id AS id FROM partners WHERE legacy_buyer_id IS NOT NULL`);
  const profilesByBuyerId = new Map<number, any>();
  try {
    const profiles: any = await db.execute(sql`SELECT * FROM buyer_profiles`);
    for (const r of rows(profiles)) profilesByBuyerId.set(Number(r.id), r);
  } catch { /* buyer_profiles absent in this environment: buy box still migrates */ }
  return planPartnerBackfill(
    rows(legacy).map(snakeToCamelBuyer),
    rows(migrated).map((r: any) => Number(r.id)),
    profilesByBuyerId,
  );
}
/** Apply a previously reviewed plan. Idempotent via legacy_buyer_id. */
export async function applyPartnerBackfillPlan(plan: ReturnType<typeof planPartnerBackfill>) {
  let created = 0;
  for (const partner of plan.items) {
    const res: any = await db.execute(sql`
      INSERT INTO partners (legacy_buyer_id, program_slug, type, name, company, email,
        phone, status, tags, notes, attributes, custom_fields, last_contact_at)
      VALUES (${partner.legacyBuyerId}, ${partner.programSlug}, ${partner.type}, ${partner.name},
        ${partner.company}, ${partner.email}, ${partner.phone}, ${partner.status},
        ${partner.tags}::text[], ${partner.notes},
        ${JSON.stringify(partner.attributes)}::jsonb,
        ${JSON.stringify(partner.customFields)}::jsonb, ${partner.lastContactAt})
      ON CONFLICT (legacy_buyer_id) DO NOTHING RETURNING id`);
    if (rows(res)[0]?.id) created++;
  }
  return { created, planned: plan.toCreate };
}

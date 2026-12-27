// Universal Opportunity/Asset persistence + backfill executor (Phase B).
// Backfill is dry-run by default: planning reads legacy properties and the
// already-migrated legacy ids, writes nothing. Apply inserts with
// ON CONFLICT (legacy_property_id) DO NOTHING, so re-runs are idempotent.
// Legacy properties is never updated or dropped here.
import { sql } from "drizzle-orm";
import { db } from "../../db.js";
import {
  planOpportunityAssetBackfill, type AssetRecord, type OpportunityRecord,
} from "../../../shared/opportunity-asset.js";
import { normalizeStreet } from "../intake/dedupe.js";

/** Universal identity: normalized title/label within program. Address-like
 * titles get street normalization ("123 Main St" == "123 Main Street"). */
export function normalizeUniversalTitle(raw: unknown): string {
  const s = String(raw || "").trim();
  if (/^\d/.test(s)) return normalizeStreet(s.split(",")[0]);
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
export async function findUniversalOpportunityDuplicate(programSlug: string, title: string, leadId?: number | null) {
  const key = normalizeUniversalTitle(title);
  if (!key) return null;
  const res: any = await db.execute(sql`
    SELECT ${OPP_COLS} FROM opportunities
    WHERE program_slug = ${programSlug || "wholesaling"}
      AND (${leadId ? sql`lead_id = ${leadId}` : sql`false`} OR lower(title) LIKE ${"%" + key.split(" ").slice(0, 3).join("%") + "%"})
    ORDER BY id ASC LIMIT 50`).catch(() => ({ rows: [] }));
  return rows(res).find((r: any) =>
    (leadId && Number(r.leadId) === Number(leadId)) || normalizeUniversalTitle(r.title) === key) || null;
}
export async function findAssetDuplicate(programSlug: string, type: string, label: string) {
  const key = normalizeUniversalTitle(label);
  if (!key) return null;
  const res: any = await db.execute(sql`
    SELECT ${ASSET_COLS} FROM assets
    WHERE program_slug = ${programSlug || "wholesaling"} AND type = ${type || "generic"}
    ORDER BY id ASC LIMIT 200`).catch(() => ({ rows: [] }));
  return rows(res).find((r: any) => normalizeUniversalTitle(r.label) === key) || null;
}

const rows = (res: any): any[] => res?.rows || [];
const OPP_COLS = sql`id, legacy_property_id AS "legacyPropertyId", program_slug AS "programSlug",
  title, stage, status, lead_id AS "leadId", contact_id AS "contactId", partner_id AS "partnerId",
  assigned_to AS "assignedTo", value_usd AS "valueUsd", fee_usd AS "feeUsd", score,
  score_confidence AS "scoreConfidence", score_reasons AS "scoreReasons",
  custom_fields AS "customFields", financials, notes,
  next_action_at AS "nextActionAt", stage_changed_at AS "stageChangedAt",
  created_at AS "createdAt", updated_at AS "updatedAt"`;
const ASSET_COLS = sql`id, legacy_property_id AS "legacyPropertyId", program_slug AS "programSlug",
  type, label, attributes, custom_fields AS "customFields",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

export async function listUniversalOpportunities(program: string | null, garden: boolean, limit = 50, offset = 0) {
  const res: any = await db.execute(sql`
    SELECT ${OPP_COLS} FROM opportunities
    WHERE (${garden} OR ${program}::text IS NULL OR program_slug = ${program})
    ORDER BY id LIMIT ${limit} OFFSET ${offset}`);
  return rows(res);
}
export async function getUniversalOpportunity(id: number) {
  const res: any = await db.execute(sql`SELECT ${OPP_COLS} FROM opportunities WHERE id = ${id} OR legacy_property_id = ${id} LIMIT 1`);
  const opportunity = rows(res)[0] || null;
  if (!opportunity) return null;
  const linked: any = await db.execute(sql`
    SELECT ${ASSET_COLS} FROM assets a JOIN opportunity_assets oa ON oa.asset_id = a.id
    WHERE oa.opportunity_id = ${opportunity.id} ORDER BY oa.id`);
  return { opportunity, assets: rows(linked) };
}
export async function createUniversalOpportunity(v: Partial<OpportunityRecord>, assetId?: number | null) {
  const res: any = await db.execute(sql`
    INSERT INTO opportunities (legacy_property_id, program_slug, title, stage, status, lead_id,
      contact_id, partner_id, assigned_to, value_usd, fee_usd, score, score_confidence,
      score_reasons, custom_fields, financials, notes, next_action_at, stage_changed_at)
    VALUES (${v.legacyPropertyId ?? null}, ${v.programSlug || "wholesaling"}, ${v.title || "Untitled"},
      ${v.stage || "lead"}, ${v.status || "active"}, ${v.leadId ?? null}, ${v.contactId ?? null},
      ${v.partnerId ?? null}, ${v.assignedTo ?? null}, ${v.valueUsd ?? null}, ${v.feeUsd ?? null},
      ${v.score ?? null}, ${v.scoreConfidence ?? null},
      ${v.scoreReasons ? JSON.stringify(v.scoreReasons) : null}::jsonb,
      ${JSON.stringify(v.customFields || {})}::jsonb, ${JSON.stringify(v.financials || {})}::jsonb,
      ${v.notes ?? null}, ${v.nextActionAt ?? null}, ${v.stageChangedAt ?? null})
    RETURNING ${OPP_COLS}`);
  const opportunity = rows(res)[0];
  if (assetId && opportunity) await linkOpportunityAsset(opportunity.id, assetId);
  return opportunity;
}
// P0 slice 4: partial PATCH merge — absent fields keep current values; JSON
// bags merge by key so editing one custom/financial field keeps the rest.
export function mergeOpportunityPatch(current: any, v: Partial<OpportunityRecord>) {
  return { ...current, ...v,
    customFields: v.customFields ? { ...(current.customFields || {}), ...v.customFields } : current.customFields,
    financials: v.financials ? { ...(current.financials || {}), ...v.financials } : current.financials };
}
export function mergeAssetPatch(current: any, v: Partial<AssetRecord>) {
  return { ...current, ...v,
    attributes: v.attributes ? { ...(current.attributes || {}), ...v.attributes } : current.attributes,
    customFields: v.customFields ? { ...(current.customFields || {}), ...v.customFields } : current.customFields };
}
export async function updateUniversalOpportunity(id: number, v: Partial<OpportunityRecord>) {
  const current = await getUniversalOpportunity(id);
  if (!current) return null;
  const merged = mergeOpportunityPatch(current.opportunity, v);
  const res: any = await db.execute(sql`
    UPDATE opportunities SET program_slug=${merged.programSlug}, title=${merged.title},
      stage=${merged.stage}, status=${merged.status}, lead_id=${merged.leadId ?? null},
      contact_id=${merged.contactId ?? null}, partner_id=${merged.partnerId ?? null},
      assigned_to=${merged.assignedTo ?? null}, value_usd=${merged.valueUsd ?? null},
      fee_usd=${merged.feeUsd ?? null}, score=${merged.score ?? null}, notes=${merged.notes ?? null},
      custom_fields=${JSON.stringify(merged.customFields || {})}::jsonb,
      financials=${JSON.stringify(merged.financials || {})}::jsonb, updated_at=NOW()
    WHERE id=${current.opportunity.id} RETURNING ${OPP_COLS}`);
  return rows(res)[0] || null;
}
export async function listAssets(program: string | null, garden: boolean, limit = 50, offset = 0) {
  const res: any = await db.execute(sql`
    SELECT ${ASSET_COLS} FROM assets
    WHERE (${garden} OR ${program}::text IS NULL OR program_slug = ${program})
    ORDER BY id LIMIT ${limit} OFFSET ${offset}`);
  return rows(res);
}
export async function getAsset(id: number) {
  const res: any = await db.execute(sql`SELECT ${ASSET_COLS} FROM assets WHERE id = ${id} LIMIT 1`);
  return rows(res)[0] || null;
}
export async function createAsset(v: Partial<AssetRecord>) {
  const res: any = await db.execute(sql`
    INSERT INTO assets (legacy_property_id, program_slug, type, label, attributes, custom_fields)
    VALUES (${v.legacyPropertyId ?? null}, ${v.programSlug || "wholesaling"}, ${v.type || "generic"},
      ${v.label || "Untitled asset"}, ${JSON.stringify(v.attributes || {})}::jsonb,
      ${JSON.stringify(v.customFields || {})}::jsonb)
    RETURNING ${ASSET_COLS}`);
  return rows(res)[0];
}
export async function updateAsset(id: number, v: Partial<AssetRecord>) {
  const found: any = await db.execute(sql`SELECT ${ASSET_COLS} FROM assets WHERE id = ${id} LIMIT 1`);
  const current = rows(found)[0];
  if (!current) return null;
  const merged = mergeAssetPatch(current, v);
  const res: any = await db.execute(sql`
    UPDATE assets SET program_slug=${merged.programSlug}, type=${merged.type}, label=${merged.label},
      attributes=${JSON.stringify(merged.attributes || {})}::jsonb,
      custom_fields=${JSON.stringify(merged.customFields || {})}::jsonb, updated_at=NOW()
    WHERE id=${id} RETURNING ${ASSET_COLS}`);
  return rows(res)[0] || null;
}
export async function linkOpportunityAsset(opportunityId: number, assetId: number, role = "primary") {
  await db.execute(sql`
    INSERT INTO opportunity_assets (opportunity_id, asset_id, role)
    VALUES (${opportunityId}, ${assetId}, ${role})
    ON CONFLICT (opportunity_id, asset_id) DO NOTHING`);
}

/** Dry-run plan from live tables. Reads only; safe to run anywhere. */
export async function planBackfillFromDb() {
  const legacy: any = await db.execute(sql`SELECT * FROM properties ORDER BY id`);
  const migrated: any = await db.execute(sql`
    SELECT legacy_property_id AS id FROM opportunities WHERE legacy_property_id IS NOT NULL`);
  const legacyRows = rows(legacy).map((r: any) => ({
    ...r, programSlug: r.program_slug, zipCode: r.zip_code, yearBuilt: r.year_built,
    propertyType: r.property_type, askingPrice: r.asking_price, assignmentFee: r.assignment_fee,
    repairCost: r.repair_cost, offerPrice: r.offer_price, relasScore: r.relas_score,
    relasConfidence: r.relas_confidence, relasReasons: r.relas_reasons,
    sourceLeadId: r.source_lead_id, assignedTo: r.assigned_to, ownerName: r.owner_name,
    ownerMailingAddress: r.owner_mailing_address, ownerMailingCity: r.owner_mailing_city,
    ownerMailingState: r.owner_mailing_state, ownerMailingZip: r.owner_mailing_zip,
    lastSaleDate: r.last_sale_date, lastSalePrice: r.last_sale_price, ownerType: r.owner_type,
    lotSize: r.lot_size, customFields: r.custom_fields, opportunityStatus: r.opportunity_status,
    internalSummary: r.internal_summary, nextActionAt: r.next_action_at,
    stageChangedAt: r.stage_changed_at, targetDispositionPrice: r.target_disposition_price,
    earnestMoney: r.earnest_money, soldPrice: r.sold_price, soldDate: r.sold_date,
    rentPerMonth: r.rent_per_month, rentedDate: r.rented_date, closingDate: r.closing_date,
    inspectionDeadline: r.inspection_deadline, enrichmentProvenance: r.enrichment_provenance,
  }));
  return planOpportunityAssetBackfill(legacyRows, rows(migrated).map((r: any) => Number(r.id)));
}
/** Apply a previously reviewed plan. Idempotent via legacy_property_id. */
export async function applyBackfillPlan(plan: ReturnType<typeof planOpportunityAssetBackfill>) {
  let created = 0;
  for (const { opportunity, asset } of plan.items) {
    const oppRes: any = await db.execute(sql`
      INSERT INTO opportunities (legacy_property_id, program_slug, title, stage, status, lead_id,
        assigned_to, value_usd, fee_usd, score, score_confidence, score_reasons,
        custom_fields, financials, notes, next_action_at, stage_changed_at)
      VALUES (${opportunity.legacyPropertyId}, ${opportunity.programSlug}, ${opportunity.title},
        ${opportunity.stage}, ${opportunity.status}, ${opportunity.leadId}, ${opportunity.assignedTo},
        ${opportunity.valueUsd}, ${opportunity.feeUsd}, ${opportunity.score},
        ${opportunity.scoreConfidence},
        ${opportunity.scoreReasons ? JSON.stringify(opportunity.scoreReasons) : null}::jsonb,
        ${JSON.stringify(opportunity.customFields)}::jsonb,
        ${JSON.stringify(opportunity.financials)}::jsonb, ${opportunity.notes},
        ${opportunity.nextActionAt}, ${opportunity.stageChangedAt})
      ON CONFLICT (legacy_property_id) DO NOTHING RETURNING id`);
    const assetRes: any = await db.execute(sql`
      INSERT INTO assets (legacy_property_id, program_slug, type, label, attributes, custom_fields)
      VALUES (${asset.legacyPropertyId}, ${asset.programSlug}, ${asset.type}, ${asset.label},
        ${JSON.stringify(asset.attributes)}::jsonb, ${JSON.stringify(asset.customFields)}::jsonb)
      ON CONFLICT (legacy_property_id) DO NOTHING RETURNING id`);
    const oppId = rows(oppRes)[0]?.id; const assetId = rows(assetRes)[0]?.id;
    if (oppId && assetId) { await linkOpportunityAsset(oppId, assetId); created++; }
  }
  return { created, planned: plan.toCreate };
}

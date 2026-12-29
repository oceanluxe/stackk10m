// Phase B universal entities (Dec 14, 2026): Opportunity (the deal) split
// from Asset (the house/device/listing/roof/project it concerns).
// Legacy `properties` conflates both; it stays intact and read-only during
// transition. Cutover is flag-gated and defaults to legacy behaviour.
// Closed = paid: status "closed_paid" mirrors the closed_paid stage; the
// linked-payment enforcement is server-side (P0 slice 3, server/money.ts).
import { DEFAULT_PROGRAM_SLUG } from "./programs.js";

export const UNIVERSAL_OPPORTUNITIES_FLAG = "FEATURE_UNIVERSAL_OPPORTUNITIES";
/** Flag off (default) = legacy properties-backed behaviour, unchanged. */
export function universalOpportunitiesEnabled(env: Record<string, string | undefined> = {}): boolean {
  const v = String(env[UNIVERSAL_OPPORTUNITIES_FLAG] ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

export const OPPORTUNITY_STATUSES = ["active", "closed_paid", "dead", "voided"] as const;
export type OpportunityStatus = typeof OPPORTUNITY_STATUSES[number];
export const ASSET_TYPES = ["property", "device", "listing", "roof", "project", "job_site", "generic"] as const;
export type AssetType = typeof ASSET_TYPES[number];

export type OpportunityRecord = {
  id?: number; legacyPropertyId: number | null; programSlug: string;
  title: string; stage: string; status: OpportunityStatus;
  leadId: number | null; contactId: number | null; partnerId: number | null;
  assignedTo: number | null; valueUsd: string | null; feeUsd: string | null;
  score: number | null; scoreConfidence: string | null; scoreReasons: unknown;
  customFields: Record<string, unknown>; financials: Record<string, unknown>;
  notes: string | null; nextActionAt: string | null; stageChangedAt: string | null;
};
export type AssetRecord = {
  id?: number; legacyPropertyId: number | null; programSlug: string;
  type: AssetType; label: string;
  attributes: Record<string, unknown>; customFields: Record<string, unknown>;
};
/** Loose legacy row shape: properties columns, camelCase as storage returns. */
export type LegacyPropertyRow = Record<string, any> & { id: number };

const str = (v: any): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const num = (v: any): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const money = (v: any): string | null => { const n = num(v); return n === null ? null : n.toFixed(2); };
const iso = (v: any): string | null => {
  if (!v) return null; const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
function pick(row: LegacyPropertyRow, keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (row[k] !== undefined && row[k] !== null) out[k] = row[k];
  return out;
}

/** Deal status derives from legacy stage/status; stage keys are preserved. */
export function opportunityStatusFor(row: LegacyPropertyRow): OpportunityStatus {
  const stage = String(row.stage || "").toLowerCase();
  const status = String(row.opportunityStatus || row.status || "").toLowerCase();
  if (stage === "closed_paid" || status === "closed_paid") return "closed_paid";
  if (stage === "dead" || status === "dead") return "dead";
  if (stage === "voided" || status === "voided") return "voided";
  return "active";
}

const ASSET_ATTRIBUTE_KEYS = ["address","city","state","zipCode","beds","baths","sqft","apn","yearBuilt",
  "propertyType","condition","latitude","longitude","lotSize","occupancy","images","ownerName",
  "ownerMailingAddress","ownerMailingCity","ownerMailingState","ownerMailingZip","lastSaleDate",
  "lastSalePrice","ownerType","enrichmentProvenance"];
const FINANCIAL_KEYS = ["price","askingPrice","arv","repairCost","mao","offerPrice","assignmentFee",
  "targetDispositionPrice","earnestMoney","soldPrice","soldDate","rentPerMonth","rentedDate",
  "closingDate","inspectionDeadline"];

/**
 * Pure mapping: one legacy property -> one opportunity + one asset.
 * Financials stay single-source on the opportunity; house facts on the asset.
 * Nothing is invented: absent legacy values stay null / omitted.
 */
export function mapPropertyToOpportunityAsset(row: LegacyPropertyRow):
  { opportunity: OpportunityRecord; asset: AssetRecord } {
  const programSlug = str(row.programSlug) || DEFAULT_PROGRAM_SLUG;
  const label = [row.address, row.city, row.state, row.zipCode].filter(Boolean).join(", ") || `Property ${row.id}`;
  const opportunity: OpportunityRecord = {
    legacyPropertyId: row.id, programSlug,
    title: label,
    stage: str(row.stage) || "lead",
    status: opportunityStatusFor(row),
    leadId: num(row.sourceLeadId), contactId: null, partnerId: null,
    assignedTo: num(row.assignedTo),
    valueUsd: money(row.askingPrice ?? row.price),
    feeUsd: money(row.assignmentFee),
    score: num(row.relasScore), scoreConfidence: str(row.relasConfidence),
    scoreReasons: row.relasReasons ?? null,
    customFields: (row.customFields && typeof row.customFields === "object") ? row.customFields : {},
    financials: pick(row, FINANCIAL_KEYS),
    notes: str(row.notes) ?? str(row.internalSummary),
    nextActionAt: iso(row.nextActionAt), stageChangedAt: iso(row.stageChangedAt),
  };
  const asset: AssetRecord = {
    legacyPropertyId: row.id, programSlug, type: "property", label,
    attributes: pick(row, ASSET_ATTRIBUTE_KEYS), customFields: {},
  };
  return { opportunity, asset };
}

export type BackfillPlan = {
  dryRun: true;
  sourceCount: number; alreadyMigrated: number; toCreate: number;
  byProgram: Record<string, number>; byStage: Record<string, number>;
  items: { opportunity: OpportunityRecord; asset: AssetRecord }[];
  reconciliation: { sourceEqualsMigratedPlusToCreate: boolean; duplicateLegacyIds: number[] };
};
/**
 * Dry-run planner. Idempotency key is legacyPropertyId: rows already present
 * in opportunities/assets are skipped, so re-running creates nothing new.
 */
export function planOpportunityAssetBackfill(
  rows: LegacyPropertyRow[], existingLegacyPropertyIds: Iterable<number> = [],
): BackfillPlan {
  const existing = new Set(existingLegacyPropertyIds);
  const seen = new Set<number>(); const duplicates: number[] = [];
  const items: BackfillPlan["items"] = [];
  const byProgram: Record<string, number> = {}; const byStage: Record<string, number> = {};
  let alreadyMigrated = 0;
  for (const row of rows) {
    if (seen.has(row.id)) { duplicates.push(row.id); continue; }
    seen.add(row.id);
    if (existing.has(row.id)) { alreadyMigrated++; continue; }
    const item = mapPropertyToOpportunityAsset(row);
    items.push(item);
    byProgram[item.opportunity.programSlug] = (byProgram[item.opportunity.programSlug] || 0) + 1;
    byStage[item.opportunity.stage] = (byStage[item.opportunity.stage] || 0) + 1;
  }
  return {
    dryRun: true, sourceCount: seen.size, alreadyMigrated, toCreate: items.length,
    byProgram, byStage, items,
    reconciliation: {
      sourceEqualsMigratedPlusToCreate: seen.size === alreadyMigrated + items.length,
      duplicateLegacyIds: duplicates,
    },
  };
}

/** Legacy read shape for Pipeline/detail during flag-gated cutover. */
export function opportunityAssetToLegacyShape(
  opportunity: OpportunityRecord & { id?: number }, asset: AssetRecord | null,
): Record<string, unknown> {
  const a = asset?.attributes || {}; const f = opportunity.financials || {};
  return {
    id: opportunity.legacyPropertyId ?? opportunity.id,
    universalOpportunityId: opportunity.id ?? null,
    address: a.address ?? opportunity.title, city: a.city ?? null, state: a.state ?? null,
    zipCode: a.zipCode ?? null, beds: a.beds ?? null, baths: a.baths ?? null, sqft: a.sqft ?? null,
    yearBuilt: a.yearBuilt ?? null, propertyType: a.propertyType ?? null, condition: a.condition ?? null,
    occupancy: a.occupancy ?? null, images: a.images ?? [], ownerName: a.ownerName ?? null,
    stage: opportunity.stage, opportunityStatus: opportunity.status,
    status: opportunity.status === "active" ? "active" : opportunity.status,
    programSlug: opportunity.programSlug, assignedTo: opportunity.assignedTo,
    sourceLeadId: opportunity.leadId, notes: opportunity.notes,
    askingPrice: f.askingPrice ?? opportunity.valueUsd, price: f.price ?? opportunity.valueUsd,
    arv: f.arv ?? null, repairCost: f.repairCost ?? null, mao: f.mao ?? null,
    offerPrice: f.offerPrice ?? null, assignmentFee: f.assignmentFee ?? opportunity.feeUsd,
    relasScore: opportunity.score, relasConfidence: opportunity.scoreConfidence,
    relasReasons: opportunity.scoreReasons, customFields: opportunity.customFields,
    nextActionAt: opportunity.nextActionAt, stageChangedAt: opportunity.stageChangedAt,
    asset: asset ? { id: asset.id ?? null, type: asset.type, label: asset.label, attributes: asset.attributes } : null,
  };
}

// P0 slice 4: validators emit ONLY fields present in the input. The old
// shape filled every absent field with a default (program wholesaling,
// links null, financials/customFields {}), and stores merged that over the
// record — editing a title wiped program, links, financials and buy-box.
// Explicit null clears a nullable field; absent means "leave it alone".
const has = (input: any, key: string) => input !== null && typeof input === "object" && key in input && input[key] !== undefined;

export function validateOpportunityInput(input: any, stages?: string[]):
  { ok: true; value: Partial<OpportunityRecord> } | { ok: false; error: string } {
  const value: Partial<OpportunityRecord> = {};
  if (has(input, "title")) {
    const title = str(input.title);
    if (!title) return { ok: false, error: "Opportunity title required" };
    value.title = title;
  }
  if (has(input, "stage")) {
    const stage = str(input.stage);
    if (!stage) return { ok: false, error: "Opportunity stage required" };
    if (stages?.length && !stages.includes(stage))
      return { ok: false, error: `Stage must be one of ${stages.join(", ")}` };
    value.stage = stage;
    if (stage === "closed_paid") value.status = "closed_paid"; // closed = paid, one meaning
  }
  if (has(input, "status") && value.status === undefined) {
    const status = str(input.status) as OpportunityStatus | null;
    if (!status || !OPPORTUNITY_STATUSES.includes(status))
      return { ok: false, error: `Status must be one of ${OPPORTUNITY_STATUSES.join(", ")}` };
    value.status = status;
  }
  if (has(input, "programSlug")) {
    const slug = str(input.programSlug);
    if (!slug) return { ok: false, error: "programSlug must not be empty" };
    value.programSlug = slug;
  }
  for (const key of ["leadId", "contactId", "partnerId", "assignedTo"] as const) {
    if (has(input, key)) value[key] = num(input[key]);
  }
  for (const key of ["valueUsd", "feeUsd"] as const) {
    if (has(input, key)) {
      const n = num(input[key]);
      if (input[key] !== null && input[key] !== "" && n === null)
        return { ok: false, error: `${key} must be a number` };
      if (n !== null && n < 0) return { ok: false, error: `${key} must not be negative` };
      value[key] = money(input[key]);
    }
  }
  if (has(input, "notes")) value.notes = str(input.notes);
  if (has(input, "customFields")) {
    if (!input.customFields || typeof input.customFields !== "object" || Array.isArray(input.customFields))
      return { ok: false, error: "customFields must be an object" };
    value.customFields = input.customFields;
  }
  if (has(input, "financials")) {
    if (!input.financials || typeof input.financials !== "object" || Array.isArray(input.financials))
      return { ok: false, error: "financials must be an object" };
    value.financials = input.financials;
  }
  if (has(input, "nextActionAt")) value.nextActionAt = iso(input.nextActionAt);
  if (has(input, "stageChangedAt")) value.stageChangedAt = iso(input.stageChangedAt);
  // legacyPropertyId / score / scoreConfidence / scoreReasons are system-owned
  // (backfill + RELAS); client-supplied values are stripped, never stored.
  return { ok: true, value };
}
export function validateAssetInput(input: any):
  { ok: true; value: Partial<AssetRecord> } | { ok: false; error: string } {
  const value: Partial<AssetRecord> = {};
  if (has(input, "label")) {
    const label = str(input.label);
    if (!label) return { ok: false, error: "Asset label required" };
    value.label = label;
  }
  if (has(input, "type")) {
    const type = str(input.type) as AssetType | null;
    if (!type || !ASSET_TYPES.includes(type))
      return { ok: false, error: `Asset type must be one of ${ASSET_TYPES.join(", ")}` };
    value.type = type;
  }
  if (has(input, "programSlug")) {
    const slug = str(input.programSlug);
    if (!slug) return { ok: false, error: "programSlug must not be empty" };
    value.programSlug = slug;
  }
  if (has(input, "attributes")) {
    if (!input.attributes || typeof input.attributes !== "object" || Array.isArray(input.attributes))
      return { ok: false, error: "attributes must be an object" };
    value.attributes = input.attributes;
  }
  if (has(input, "customFields")) {
    if (!input.customFields || typeof input.customFields !== "object" || Array.isArray(input.customFields))
      return { ok: false, error: "customFields must be an object" };
    value.customFields = input.customFields;
  }
  return { ok: true, value };
}

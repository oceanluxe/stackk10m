// PARKED-COLUMNS-HOTFIX (Dec 26, 2026)
//
// Migrations 0110-0118 are parked (migrations/parked-2026-12-15/), so prod
// does NOT have the columns/tables they add — but shared-schema.ts already
// declares those columns. Drizzle emits every declared column on
// select-all, insert (all columns, `default` placeholders) and bare
// returning(), so every such query against an affected table throws
// Postgres "column does not exist" in prod. That is what broke skip-trace
// (entity load), FSBO lead creation, and lead/property loads on Dec 15.
//
// This module is the single place that knows which fields are parked. For
// each affected table it exports a `<table>Prod` clone of the Drizzle table
// object with the parked columns removed from its column map. Queries built
// against the clone emit only prod-existing columns; the underlying table
// name and shared column objects are unchanged, so where/orderBy clauses
// referencing the original table's columns keep working. Insert/update
// payloads may still carry parked keys — the query builder only maps keys
// that exist on the (cloned) table, so they are ignored rather than sent.
//
// Rows read through a clone lack the parked keys. fillParkedFields() adds
// them back (null, except programSlug/customFields which get their
// migration defaults 'wholesaling'/{} — every prod row is implicitly
// wholesaling) so callers keep the full row type.
//
// REVERT: when migrations 0110-0118 are applied to prod, delete this module
// and point every `*Prod` reference back at the original table (search
// PARKED-COLUMNS-HOTFIX). Nothing here deletes schema columns or touches
// the parked migration files.
import { getTableColumns, sql, type SQL } from "drizzle-orm";
import { Table } from "drizzle-orm/table";
import {
  leads,
  properties,
  campaigns,
  campaignEnrollments,
  campaignDeliveries,
  contracts,
  tasks,
  buyers,
} from "./shared-schema.js";

/** JS field names whose DB columns only exist in parked migrations 0110-0118. */
export const PARKED_FIELDS = {
  // 0110 relasConfidence/Reasons/ScoredAt (relasScore pre-exists),
  // 0111 ownerMailing*/lastSale*/ownerType/enrichmentProvenance,
  // 0115 programSlug, 0116 customFields
  leads: [
    "ownerMailingAddress",
    "ownerMailingCity",
    "ownerMailingState",
    "ownerMailingZip",
    "lastSaleDate",
    "lastSalePrice",
    "ownerType",
    "enrichmentProvenance",
    "relasConfidence",
    "relasReasons",
    "relasScoredAt",
    "programSlug",
    "customFields",
  ],
  // 0110 relasScore/Confidence/Reasons/ScoredAt, 0111 ownerName/ownerMailing*/
  // lastSale*/ownerType/enrichmentProvenance/assignmentFee/mao/offerPrice,
  // 0115 programSlug, 0116 customFields
  properties: [
    "ownerName",
    "ownerMailingAddress",
    "ownerMailingCity",
    "ownerMailingState",
    "ownerMailingZip",
    "lastSaleDate",
    "lastSalePrice",
    "ownerType",
    "enrichmentProvenance",
    "assignmentFee",
    "mao",
    "offerPrice",
    "relasScore",
    "relasConfidence",
    "relasReasons",
    "relasScoredAt",
    "programSlug",
    "customFields",
  ],
  // 0116 programSlug
  campaigns: ["programSlug"],
  // 0113 opportunityId/ownerName/mailingAddress/propertyAddress/offerPrice/
  // pdf*/markedAt/markNote (lead_id NOT NULL drop also parked)
  campaignEnrollments: [
    "opportunityId",
    "ownerName",
    "mailingAddress",
    "propertyAddress",
    "offerPrice",
    "pdfDocumentId",
    "pdfStorageKey",
    "pdfSha256",
    "pdfBase64",
    "markedAt",
    "markNote",
  ],
  // 0111 scheduledFor/returnedReason/repliedAt, 0113 opportunityId
  campaignDeliveries: ["opportunityId", "scheduledFor", "returnedReason", "repliedAt"],
  // 0116 programSlug
  contracts: ["programSlug"],
  // 0115 programSlug
  tasks: ["programSlug"],
  // 0116 programSlug
  buyers: ["programSlug"],
} as const;

export type ParkedTableKey = keyof typeof PARKED_FIELDS;

/**
 * Clone a Drizzle table with the parked columns removed from its column
 * map. The clone shares the original column objects (same DB table/column
 * names) so existing column references stay valid in where/orderBy.
 * Typed as the original table so call sites and row types are unchanged.
 */
export function withoutParkedColumns<T>(table: T, parked: readonly string[]): T {
  const columns: Record<string, unknown> = { ...(getTableColumns(table as any) as any) };
  for (const field of parked) delete columns[field];
  const clone: any = Object.assign(Object.create(Object.getPrototypeOf(table as any)), table as any);
  for (const sym of Object.getOwnPropertySymbols(table as any)) {
    clone[sym] = (table as any)[sym];
  }
  clone[(Table as any).Symbol.Columns] = columns;
  for (const field of parked) delete clone[field];
  return clone as T;
}

export const leadsProd = withoutParkedColumns(leads, PARKED_FIELDS.leads);
export const propertiesProd = withoutParkedColumns(properties, PARKED_FIELDS.properties);
export const campaignsProd = withoutParkedColumns(campaigns, PARKED_FIELDS.campaigns);
export const campaignEnrollmentsProd = withoutParkedColumns(
  campaignEnrollments,
  PARKED_FIELDS.campaignEnrollments,
);
export const campaignDeliveriesProd = withoutParkedColumns(
  campaignDeliveries,
  PARKED_FIELDS.campaignDeliveries,
);
export const contractsProd = withoutParkedColumns(contracts, PARKED_FIELDS.contracts);
export const tasksProd = withoutParkedColumns(tasks, PARKED_FIELDS.tasks);
export const buyersProd = withoutParkedColumns(buyers, PARKED_FIELDS.buyers);

/** Remove parked keys from an insert/update payload (defense in depth: the
 *  cloned-table builder already ignores them, this keeps payloads honest). */
export function stripParkedFields<T extends Record<string, any>>(table: ParkedTableKey, payload: T): T {
  if (!payload || typeof payload !== "object") return payload;
  const out: Record<string, any> = { ...payload };
  for (const field of PARKED_FIELDS[table]) delete out[field];
  return out as T;
}

function parkedFillValue(field: string): unknown {
  // Migration defaults: every prod row is implicitly wholesaling with no
  // custom fields. Everything else is honestly null (column absent).
  if (field === "programSlug") return "wholesaling";
  if (field === "customFields") return {};
  return null;
}

/** Add parked keys back onto a row read through a *Prod clone, preserving
 *  the full row shape callers expect. Existing values are never overwritten. */
export function fillParkedFields<T>(table: ParkedTableKey, row: T): T {
  if (!row || typeof row !== "object") return row;
  const out: Record<string, any> = { ...(row as any) };
  for (const field of PARKED_FIELDS[table]) {
    if (!(field in out) || out[field] === undefined) out[field] = parkedFillValue(field);
  }
  return out as T;
}

export function fillParkedRows<T>(table: ParkedTableKey, rows: T[]): T[] {
  return (rows || []).map((row) => fillParkedFields(table, row));
}

/**
 * Replacement for `eq(<table>.programSlug, slug)` on tables with no other
 * program evidence (tasks) while program_slug is parked: those prod rows
 * are all implicitly 'wholesaling'. Leads/properties DO carry evidence
 * (tag / notes envelope / intake dedupe) — use the filters below there.
 */
export function parkedProgramSlugWhere(slug: string): SQL {
  return String(slug || "").trim() === "wholesaling" ? sql`true` : sql`false`;
}

/** Lead program filter while program_slug is parked: non-wholesaling
 *  rows are identified by their program tag, notes envelope, or intake
 *  dedupe prefix; wholesaling is everything without other-program
 *  evidence. Slug is sanitized to [a-z0-9-] before interpolation. */
export function parkedLeadProgramWhere(slug: string): SQL {
  const clean = String(slug || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!clean || clean === "wholesaling") {
    return sql`(COALESCE(notes, '') NOT LIKE '%"programIntake"%' OR notes LIKE '%"programSlug":"wholesaling"%')
      AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(tags, ARRAY[]::text[])) t WHERE t LIKE 'program:%' AND t <> 'program:wholesaling')
      AND COALESCE(dedupe_key, '') NOT LIKE 'intake:%'`;
  }
  return sql`(COALESCE(tags, ARRAY[]::text[]) @> ARRAY[${"program:" + clean}]::text[]
    OR COALESCE(notes, '') LIKE ${'%"programSlug":"' + clean + '"%'}
    OR COALESCE(dedupe_key, '') LIKE ${"intake:" + clean + ":%"})`;
}

/** Property/opportunity program filter while program_slug is parked:
 *  properties have no tags column, so evidence is the notes envelope or
 *  the intake dedupe prefix; wholesaling is no other-program evidence. */
export function parkedPropertyProgramWhere(slug: string): SQL {
  const clean = String(slug || "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!clean || clean === "wholesaling") {
    return sql`((COALESCE(notes, '') NOT LIKE '%"programIntake"%' OR notes LIKE '%"programSlug":"wholesaling"%')
      AND COALESCE(dedupe_key, '') NOT LIKE 'intake:%')`;
  }
  return sql`(COALESCE(notes, '') LIKE ${'%"programSlug":"' + clean + '"%'}
    OR COALESCE(dedupe_key, '') LIKE ${"intake:" + clean + ":%"})`;
}

/**
 * Raw stage-count queries for programPipelineCounts. Never interpolate
 * the slug VALUE as a column comparison (`WHERE ${slug} = 'wholesaling'`
 * compared a bound parameter to a literal) and never reference the
 * parked program_slug column (throws in prod). Counts use the same
 * evidence filters as program-scoped list queries, so a non-wholesaling
 * intake lead counts in its own pipeline — not in wholesaling, not zero.
 * REVERT with this module: filter `program_slug = ${slug}` on both tables.
 */
export function parkedProgramStageCountQueries(slug: string): { leads: SQL; properties: SQL } {
  return {
    leads: sql`SELECT status FROM leads WHERE ${parkedLeadProgramWhere(slug)} AND archived_at IS NULL`,
    properties: sql`SELECT stage FROM properties WHERE ${parkedPropertyProgramWhere(slug)}`,
  };
}

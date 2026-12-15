// Gap 3: enrichment proposal persistence + review queue (migration 0074).
//
// A proposal is evidence, not a write: it sits `pending` until a human
// verifies it, and verify applies through the existing enrichment apply
// path (applyVerifiedProposals -> storage update -> RELAS rescore).
// Source + confidence are mandatory; unknown stays no-data.
import { sql } from "drizzle-orm";
import { db } from "../../db.js";
import {
  ENRICHABLE_FIELDS, validateProposal,
  type EnrichableField, type EnrichmentProposal,
} from "./enrichment.js";

export type ProposalEntityType = "opportunity" | "lead";
export type ProposalStatus = "pending" | "verified" | "rejected";

export type ProposalInput = {
  entityType: ProposalEntityType;
  entityId: number;
  field: EnrichableField;
  proposedValue: string;
  currentValue?: string | null;
  source: string;
  sourceUrl?: string | null;
  confidence: number;
  proposedBy: "ai_assistant" | "human";
  retrievedAt?: string;
};

export type ProposalRecord = ProposalInput & {
  id: number;
  status: ProposalStatus;
  aiSourced: boolean;
  /** Display label, e.g. "AI-sourced · OCPA parcel …". */
  label: string;
  reviewedBy: number | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  entityAddress?: string | null;
  entityOwnerName?: string | null;
};

export class ProposalValidationError extends Error {
  errors: string[];
  constructor(errors: string[]) {
    super(errors.join("; "));
    this.errors = errors;
  }
}

/** Validate + normalize an untrusted create payload. Throws ProposalValidationError. */
export function normalizeProposalInput(raw: any): ProposalInput {
  const errors: string[] = [];
  const entityType = String(raw?.entityType || "").trim().toLowerCase();
  if (entityType !== "opportunity" && entityType !== "lead") {
    errors.push("entityType must be 'opportunity' or 'lead'");
  }
  const entityId = Number(raw?.entityId);
  if (!Number.isInteger(entityId) || entityId <= 0) errors.push("entityId must be a positive integer");

  const field = String(raw?.field || "").trim();
  // leads have no occupancy column (owner_occupied boolean instead) — a
  // proposal that can never apply is refused at the door, not in review.
  if (entityType === "lead" && field === "occupancy") {
    errors.push("occupancy proposals apply to opportunities only (leads have no occupancy field)");
  }
  const proposedByRaw = String(raw?.proposedBy || "ai_assistant").trim().toLowerCase();
  if (proposedByRaw !== "ai_assistant" && proposedByRaw !== "human") {
    errors.push("proposedBy must be 'ai_assistant' or 'human'");
  }
  const sourceUrl = raw?.sourceUrl ? String(raw.sourceUrl).trim() : null;
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) errors.push("sourceUrl must be an http(s) URL");

  const input: ProposalInput = {
    entityType: entityType as ProposalEntityType,
    entityId,
    field: field as EnrichableField,
    proposedValue: String(raw?.proposedValue ?? raw?.value ?? "").trim(),
    currentValue: raw?.currentValue != null ? String(raw.currentValue) : null,
    source: String(raw?.source || "").trim(),
    sourceUrl,
    confidence: typeof raw?.confidence === "number" ? raw.confidence : Number(raw?.confidence),
    proposedBy: proposedByRaw as ProposalInput["proposedBy"],
    retrievedAt: raw?.retrievedAt ? String(raw.retrievedAt) : undefined,
  };
  if (input.retrievedAt && Number.isNaN(Date.parse(input.retrievedAt))) {
    errors.push("retrievedAt must be a date");
  }
  errors.push(...validateProposal({
    field: input.field, value: input.proposedValue, source: input.source,
    sourceUrl: input.sourceUrl, confidence: input.confidence, proposedBy: input.proposedBy,
  }));
  if (errors.length) throw new ProposalValidationError([...new Set(errors)]);
  return input;
}

export function proposalLabel(p: { aiSourced: boolean; source: string }): string {
  return p.aiSourced ? `AI-sourced · ${p.source}` : p.source;
}

export function rowToProposal(row: any): ProposalRecord {
  const aiSourced = row.aiSourced ?? row.ai_sourced ?? row.proposedBy === "ai_assistant";
  const source = String(row.source || "");
  return {
    id: Number(row.id),
    entityType: row.entityType,
    entityId: Number(row.entityId),
    field: row.field,
    proposedValue: String(row.proposedValue ?? ""),
    currentValue: row.currentValue ?? null,
    source,
    sourceUrl: row.sourceUrl ?? null,
    confidence: Number(row.confidence),
    status: row.status,
    proposedBy: row.proposedBy,
    aiSourced: !!aiSourced,
    label: proposalLabel({ aiSourced: !!aiSourced, source }),
    retrievedAt: row.retrievedAt ? new Date(row.retrievedAt).toISOString() : undefined,
    reviewedBy: row.reviewedBy ?? null,
    reviewedAt: row.reviewedAt ? new Date(row.reviewedAt).toISOString() : null,
    reviewNote: row.reviewNote ?? null,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    entityAddress: row.entityAddress ?? null,
    entityOwnerName: row.entityOwnerName ?? null,
  };
}

/** Adapter into the existing apply path (status vocabulary differs by design). */
export function toApplyProposal(p: ProposalRecord): EnrichmentProposal {
  return {
    field: p.field,
    value: p.proposedValue,
    source: p.source,
    sourceUrl: p.sourceUrl ?? null,
    retrievedAt: p.retrievedAt || p.createdAt || new Date().toISOString(),
    confidence: p.confidence,
    status: p.status === "pending" ? "proposed" : p.status,
    proposedBy: p.proposedBy,
  };
}

const SELECT_COLS = sql`
  ep.id, ep.entity_type AS "entityType", ep.entity_id AS "entityId", ep.field,
  ep.proposed_value AS "proposedValue", ep.current_value AS "currentValue",
  ep.source, ep.source_url AS "sourceUrl", ep.confidence, ep.status,
  ep.proposed_by AS "proposedBy", ep.ai_sourced AS "aiSourced",
  ep.retrieved_at AS "retrievedAt", ep.reviewed_by AS "reviewedBy",
  ep.reviewed_at AS "reviewedAt", ep.review_note AS "reviewNote",
  ep.created_at AS "createdAt", ep.updated_at AS "updatedAt",
  COALESCE(p.address, l.address) AS "entityAddress",
  COALESCE(p.owner_name, l.owner_name) AS "entityOwnerName"`;
const JOINS = sql`
  FROM enrichment_proposals ep
  LEFT JOIN properties p ON ep.entity_type = 'opportunity' AND p.id = ep.entity_id
  LEFT JOIN leads l ON ep.entity_type = 'lead' AND l.id = ep.entity_id`;

function rowsOf(result: any): any[] {
  return Array.isArray(result?.rows) ? result.rows : Array.isArray(result) ? result : [];
}

/** Insert a pending proposal; an identical pending one dedupes to the existing row. */
export async function createProposal(input: ProposalInput): Promise<{ proposal: ProposalRecord; created: boolean }> {
  const aiSourced = input.proposedBy === "ai_assistant";
  const inserted = rowsOf(await db.execute(sql`
    INSERT INTO enrichment_proposals
      (entity_type, entity_id, field, proposed_value, current_value, source, source_url,
       confidence, status, proposed_by, ai_sourced, retrieved_at)
    VALUES (${input.entityType}, ${input.entityId}, ${input.field}, ${input.proposedValue},
            ${input.currentValue ?? null}, ${input.source}, ${input.sourceUrl ?? null},
            ${input.confidence}, 'pending', ${input.proposedBy}, ${aiSourced},
            ${input.retrievedAt ? new Date(input.retrievedAt) : new Date()})
    ON CONFLICT (entity_type, entity_id, field, proposed_value) WHERE status = 'pending'
    DO NOTHING
    RETURNING id`));
  if (inserted[0]?.id) {
    const proposal = await getProposal(Number(inserted[0].id));
    return { proposal: proposal!, created: true };
  }
  const existing = rowsOf(await db.execute(sql`
    SELECT ${SELECT_COLS} ${JOINS}
    WHERE ep.entity_type = ${input.entityType} AND ep.entity_id = ${input.entityId}
      AND ep.field = ${input.field} AND ep.proposed_value = ${input.proposedValue}
      AND ep.status = 'pending'
    LIMIT 1`));
  return { proposal: rowToProposal(existing[0]), created: false };
}

export async function getProposal(id: number): Promise<ProposalRecord | null> {
  const rows = rowsOf(await db.execute(sql`SELECT ${SELECT_COLS} ${JOINS} WHERE ep.id = ${id} LIMIT 1`));
  return rows[0] ? rowToProposal(rows[0]) : null;
}

export async function listProposals(opts: {
  status?: ProposalStatus | "all";
  entityType?: ProposalEntityType;
  entityId?: number;
  limit?: number;
} = {}): Promise<ProposalRecord[]> {
  const status = opts.status ?? "pending";
  const limit = Math.max(1, Math.min(500, opts.limit ?? 100));
  const rows = rowsOf(await db.execute(sql`
    SELECT ${SELECT_COLS} ${JOINS}
    WHERE (${status} = 'all' OR ep.status = ${status})
      AND (${opts.entityType ?? null}::text IS NULL OR ep.entity_type = ${opts.entityType ?? null})
      AND (${opts.entityId ?? null}::int IS NULL OR ep.entity_id = ${opts.entityId ?? null})
    ORDER BY ep.created_at ASC, ep.id ASC
    LIMIT ${limit}`));
  return rows.map(rowToProposal);
}

/** Transition pending -> verified/rejected. Returns null if not pending (already reviewed). */
export async function markProposalReviewed(
  id: number,
  status: "verified" | "rejected",
  reviewedBy: number,
  reviewNote?: string | null,
): Promise<ProposalRecord | null> {
  const rows = rowsOf(await db.execute(sql`
    UPDATE enrichment_proposals
    SET status = ${status}, reviewed_by = ${reviewedBy}, reviewed_at = now(),
        review_note = ${reviewNote ?? null}, updated_at = now()
    WHERE id = ${id} AND status = 'pending'
    RETURNING id`));
  if (!rows[0]?.id) return null;
  return getProposal(id);
}

/** True when the proposals table is missing (migration 0074 not applied yet). */
export function isMissingProposalsTable(error: any): boolean {
  const code = error?.code || error?.cause?.code;
  const message = String(error?.message || "");
  return code === "42P01" || /enrichment_proposals.*does not exist/i.test(message);
}

export { ENRICHABLE_FIELDS };

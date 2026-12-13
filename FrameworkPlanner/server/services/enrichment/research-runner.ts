// Gap 3: pluggable research runner for AI enrichment.
//
// Design rules (Slice 4 addendum): FREE public sources only (county
// property appraiser, clerk official records, Sunbiz, public web), no
// paid APIs, no scraping in this layer, every proposal carries source +
// confidence, unknown stays no-data, and a human verifies before apply.
// A future automated runner implements the same interface and inherits
// the validation + review gate in runResearch(); it must additionally
// respect source terms/robots and log retrieval dates.
import {
  missingEnrichmentFields, validateProposal,
  type EnrichableField,
} from "./enrichment.js";
import {
  normalizeProposalInput, ProposalValidationError,
  type ProposalEntityType, type ProposalInput, type ProposalRecord,
} from "./proposals.js";

export type ResearchContext = {
  entityType: ProposalEntityType;
  entityId: number;
  record: Record<string, any>;
};

export type SuggestedSource = { field: EnrichableField; sourceName: string; note: string };

export type ResearchResult = {
  runner: string;
  status: "needs_human_research" | "proposals_ready" | "no_missing_fields";
  missingFields: EnrichableField[];
  suggestedSources: SuggestedSource[];
  proposals: ProposalInput[];
};

/** Free public source guidance per field. Names only — no guessed URLs;
 *  a proposal's sourceUrl must be the page actually retrieved. */
export const FREE_PUBLIC_SOURCES: Record<EnrichableField, { sourceName: string; note: string }> = {
  ownerName: { sourceName: "County property appraiser parcel record", note: "Owner of record for the parcel" },
  ownerMailingAddress: { sourceName: "County property appraiser parcel record", note: "Mailing address on the tax roll" },
  ownerMailingCity: { sourceName: "County property appraiser parcel record", note: "Mailing city on the tax roll" },
  ownerMailingState: { sourceName: "County property appraiser parcel record", note: "Mailing state on the tax roll" },
  ownerMailingZip: { sourceName: "County property appraiser parcel record", note: "Mailing ZIP on the tax roll" },
  lastSaleDate: { sourceName: "County property appraiser / clerk official records", note: "Most recent deed recording date" },
  lastSalePrice: { sourceName: "County property appraiser / clerk official records", note: "Sale price on the recorded deed, when stated" },
  ownerType: { sourceName: "Sunbiz (FL Division of Corporations) / property appraiser", note: "Entity vs individual vs municipal owner" },
  occupancy: { sourceName: "Field observation / property appraiser use code", note: "Vacant vs owner-occupied; never guessed from mailing alone" },
};

export function suggestedSourcesFor(fields: EnrichableField[]): SuggestedSource[] {
  return fields.map((field) => ({ field, ...FREE_PUBLIC_SOURCES[field] }));
}

export interface ResearchRunner {
  name: string;
  kind: "manual" | "automated";
  research(ctx: ResearchContext): Promise<ResearchResult>;
}

/**
 * Manual / no-op runner: identifies what's missing and where a human (or
 * the AI assistant in chat) should look, but proposes nothing itself —
 * no evidence has been retrieved yet, so no values are invented.
 */
export class ManualResearchRunner implements ResearchRunner {
  name = "manual";
  kind = "manual" as const;
  async research(ctx: ResearchContext): Promise<ResearchResult> {
    const missingFields = missingEnrichmentFields(ctx.record)
      .filter((f) => !(ctx.entityType === "lead" && f === "occupancy"));
    return {
      runner: this.name,
      status: missingFields.length ? "needs_human_research" : "no_missing_fields",
      missingFields,
      suggestedSources: suggestedSourcesFor(missingFields),
      proposals: [],
    };
  }
}

const RUNNERS: Record<string, () => ResearchRunner> = {
  manual: () => new ManualResearchRunner(),
  noop: () => new ManualResearchRunner(),
};

export function getResearchRunner(name?: string | null): ResearchRunner {
  const key = String(name || "manual").trim().toLowerCase();
  const factory = RUNNERS[key];
  if (!factory) {
    throw new Error(`Unknown research runner: ${name} (available: ${Object.keys(RUNNERS).join(", ")})`);
  }
  return factory();
}

export type RunResearchOutcome = ResearchResult & {
  persisted: Array<{ proposal: ProposalRecord; created: boolean }>;
  rejected: Array<{ proposal: unknown; errors: string[] }>;
};

/**
 * Run a runner and (optionally) persist its proposals. Every returned
 * proposal is re-validated here — source + confidence mandatory — so no
 * runner implementation can bypass the evidence gate.
 */
export async function runResearch(
  runner: ResearchRunner,
  ctx: ResearchContext,
  persist?: (input: ProposalInput) => Promise<{ proposal: ProposalRecord; created: boolean }>,
): Promise<RunResearchOutcome> {
  const result = await runner.research(ctx);
  const persisted: RunResearchOutcome["persisted"] = [];
  const rejected: RunResearchOutcome["rejected"] = [];
  for (const raw of result.proposals || []) {
    try {
      const input = normalizeProposalInput({ ...raw, entityType: ctx.entityType, entityId: ctx.entityId });
      const errors = validateProposal({
        field: input.field, value: input.proposedValue, source: input.source,
        confidence: input.confidence, proposedBy: input.proposedBy,
      });
      if (errors.length) throw new ProposalValidationError(errors);
      if (persist) persisted.push(await persist(input));
    } catch (e: any) {
      rejected.push({ proposal: raw, errors: e instanceof ProposalValidationError ? e.errors : [String(e?.message || e)] });
    }
  }
  return { ...result, proposals: result.proposals || [], persisted, rejected };
}

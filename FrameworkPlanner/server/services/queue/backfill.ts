// Gap 2: RELAS backfill/rescore + follow-up dedupe execution.
//
// Dry-run is the default everywhere: planning computes counts and the exact
// change list, writers are only invoked when the caller passes the explicit
// apply flags. Rescore writes go through the caller's storage update path
// (updateLead/updateProperty), which recomputes RELAS + snapshots in the
// same write — this module never writes scores directly, never sends
// outreach, and unknown data stays no-data (relasPatch returns {} and the
// record is left untouched).
import { relasPatch } from "../leadScoring/derive.js";
import { dedupeFollowUpsDryRun, type QueueTask } from "./daily-queue.js";

export type BackfillRecord = Record<string, any> & { id: number };

export type RescoreChange = {
  id: number;
  fromScore: number | null;
  toScore: number | null;
  confidence: string | null;
  excluded: boolean;
};

export type RescorePlan = {
  total: number;
  wouldChange: number;
  unchanged: number;
  /** Zero known factors: no score is invented, existing value preserved. */
  noData: number;
  excluded: number;
  changes: RescoreChange[];
};

function sameReasons(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function planRescore(records: BackfillRecord[], now = new Date()): RescorePlan {
  const plan: RescorePlan = { total: records.length, wouldChange: 0, unchanged: 0, noData: 0, excluded: 0, changes: [] };
  for (const record of records) {
    const patch = relasPatch(record, now);
    if (!Object.keys(patch).length) { plan.noData++; continue; }
    const excluded = patch.relasScore === null
      && Array.isArray(patch.relasReasons)
      && (patch.relasReasons as any[]).some((r) => r?.key === "excluded");
    if (excluded) plan.excluded++;
    const fromScore = typeof record.relasScore === "number" ? record.relasScore : null;
    const toScore = typeof patch.relasScore === "number" ? patch.relasScore : null;
    const changed = fromScore !== toScore
      || String(record.relasConfidence ?? "") !== String(patch.relasConfidence ?? "")
      || !sameReasons(record.relasReasons, patch.relasReasons);
    if (!changed) { plan.unchanged++; continue; }
    plan.wouldChange++;
    plan.changes.push({
      id: record.id, fromScore, toScore,
      confidence: patch.relasConfidence != null ? String(patch.relasConfidence) : null,
      excluded,
    });
  }
  return plan;
}

export type BackfillWriters = {
  /** Storage update that rescores in the same write (e.g. storage.updateLead). */
  rescoreLead: (id: number) => Promise<unknown>;
  rescoreOpportunity: (id: number) => Promise<unknown>;
  /** Cancel (not delete) a duplicate follow-up so history survives. */
  cancelTask: (id: number) => Promise<unknown>;
};

export type BackfillOptions = {
  /** Explicit opt-in for rescore writes. Default false = dry-run. */
  apply?: boolean;
  /** Explicit opt-in for dedupe execution, independent of `apply`. */
  applyDedupe?: boolean;
  now?: Date;
};

export type BackfillReport = {
  dryRun: boolean;
  dedupeDryRun: boolean;
  leads: RescorePlan;
  opportunities: RescorePlan;
  followUpDedupe: ReturnType<typeof dedupeFollowUpsDryRun>;
  applied: { leadsRescored: number; opportunitiesRescored: number; duplicateFollowUpsCanceled: number };
};

export async function runBackfill(
  input: { leads: BackfillRecord[]; opportunities: BackfillRecord[]; tasks: QueueTask[] },
  writers: BackfillWriters,
  options: BackfillOptions = {},
): Promise<BackfillReport> {
  const apply = options.apply === true;
  const applyDedupe = options.applyDedupe === true;
  const leads = planRescore(input.leads, options.now);
  const opportunities = planRescore(input.opportunities, options.now);
  const followUpDedupe = dedupeFollowUpsDryRun(input.tasks);
  const applied = { leadsRescored: 0, opportunitiesRescored: 0, duplicateFollowUpsCanceled: 0 };

  if (apply) {
    for (const change of leads.changes) { await writers.rescoreLead(change.id); applied.leadsRescored++; }
    for (const change of opportunities.changes) { await writers.rescoreOpportunity(change.id); applied.opportunitiesRescored++; }
  }
  if (applyDedupe) {
    for (const group of followUpDedupe.groups) {
      for (const duplicateId of group.duplicateIds) {
        await writers.cancelTask(duplicateId);
        applied.duplicateFollowUpsCanceled++;
      }
    }
  }
  return { dryRun: !apply, dedupeDryRun: !applyDedupe, leads, opportunities, followUpDedupe, applied };
}

export type BackfillArgs = { apply: boolean; applyDedupe: boolean; limit: number | null; json: boolean };

/** CLI flags: dry-run unless --apply / --apply-dedupe are spelled out. */
export function parseBackfillArgs(argv: string[]): BackfillArgs {
  const args: BackfillArgs = { apply: false, applyDedupe: false, limit: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") args.apply = true;
    else if (arg === "--apply-dedupe") args.applyDedupe = true;
    else if (arg === "--json") args.json = true;
    else if (arg === "--limit") {
      const n = parseInt(argv[++i] ?? "", 10);
      if (!Number.isFinite(n) || n <= 0) throw new Error("--limit needs a positive integer");
      args.limit = n;
    } else if (arg.startsWith("--limit=")) {
      const n = parseInt(arg.slice("--limit=".length), 10);
      if (!Number.isFinite(n) || n <= 0) throw new Error("--limit needs a positive integer");
      args.limit = n;
    } else {
      throw new Error(`Unknown flag: ${arg} (expected --apply, --apply-dedupe, --limit N, --json)`);
    }
  }
  return args;
}

import { db } from "../db.js";
import { sql } from "drizzle-orm";
import { storage } from "../storage.js";
import { createSkipTraceJob, runSkipTraceJob } from "../services/skipTrace/orchestrator.js";

/**
 * Daily free-lane enrichment routine.
 *
 * Selects up to N leads (SKIP_TRACE_DAILY_FREE_LIMIT, default 100) that have
 * no owner phone, no active job, no completed trace within the re-trace
 * window (SKIP_TRACE_RETRACE_DAYS, default 30), and no successful skip trace
 * in the last 90 days (matched by the skip-trace cache key), prioritized by
 * lead score then recency, and queues free public_research jobs for them.
 *
 * Jobs are attributed to no user (requestedByUserId = null) — the system
 * convention for automated work. Queued jobs are drained by
 * drainSkipTraceQueue() (via POST /api/skip-trace/process-queue), because the
 * in-process worker does not run on serverless deployments; no paid provider
 * is ever invoked by this routine.
 *
 * Env:
 *   SKIP_TRACE_DAILY_FREE_LIMIT   optional — max leads per run (default 100)
 *   SKIP_TRACE_DAILY_ENABLED      optional — "false" disables the routine
 *   SKIP_TRACE_RETRACE_DAYS       optional — don't re-trace a lead traced
 *                                 within this many days (default 30)
 */

export function skipTraceCacheKey(input: { ownerName: string; address: string; city: string; state: string; zipCode: string }) {
  return `${input.ownerName}|${input.address}|${input.city}|${input.state}|${input.zipCode}`.trim().toLowerCase();
}

/**
 * Pure helper: does an entity carry every field requireProviderInput()
 * (server/services/skipTrace/orchestrator.ts) demands before a trace can
 * run? Entities missing any of these fail instantly at job-run time, so
 * the top-up must not queue them and the drain must skip past them.
 */
export function hasRequiredTraceFields(input: {
  ownerName?: unknown;
  address?: unknown;
  city?: unknown;
  state?: unknown;
  zipCode?: unknown;
}): boolean {
  return [input.ownerName, input.address, input.city, input.state, input.zipCode]
    .every((v) => String(v ?? "").trim().length > 0);
}

function envInt(name: string, fallback: number): number {
  const raw = String(process.env[name] || "").trim();
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export type DailyEnrichmentResult = {
  ok: boolean;
  queued: number;
  skippedRecentlyTraced: number;
  limit: number;
  enabled: boolean;
};

export async function runDailyFreeLaneEnrichment(): Promise<DailyEnrichmentResult> {
  const enabled = String(process.env.SKIP_TRACE_DAILY_ENABLED || "").trim().toLowerCase() !== "false";
  const limit = envInt("SKIP_TRACE_DAILY_FREE_LIMIT", 100);
  // Don't re-trace a lead whose last completed trace is newer than this —
  // a miss stays a miss for a while; re-tracing daily just burns the
  // CourtListener quota on the same phone-less leads.
  const retraceDays = envInt("SKIP_TRACE_RETRACE_DAYS", 30);
  if (!enabled) {
    return { ok: true, queued: 0, skippedRecentlyTraced: 0, limit, enabled: false };
  }

  // Candidate leads: no usable phone, not archived, no active (queued or
  // running) job from the last 7 days, and no completed trace within the
  // re-trace window — so the routine is safe to re-run on a schedule and
  // works through untraced leads instead of churning misses.
  // Complete owner name/address/city/state/zip only: requireProviderInput()
  // throws instantly on anything less, so queueing incomplete leads just
  // burns drain slots on guaranteed failures.
  // Prioritized by score then recency.
  const candidates: any = await db.execute(sql`
    SELECT l.id, l.owner_name, l.address, l.city, l.state, l.zip_code, l.relas_score
    FROM leads l
    WHERE (l.owner_phone IS NULL OR regexp_replace(l.owner_phone, '\\D', '', 'g') = '')
      AND l.archived_at IS NULL
      AND btrim(coalesce(l.owner_name, '')) <> ''
      AND btrim(coalesce(l.address, '')) <> ''
      AND btrim(coalesce(l.city, '')) <> ''
      AND btrim(coalesce(l.state, '')) <> ''
      AND btrim(coalesce(l.zip_code, '')) <> ''
      AND NOT EXISTS (
        SELECT 1 FROM skip_trace_jobs j
        WHERE j.entity_type = 'lead' AND j.entity_id = l.id
          AND j.status IN ('queued', 'running')
          AND j.created_at > now() - interval '7 days'
      )
      AND NOT EXISTS (
        SELECT 1 FROM skip_trace_jobs j
        WHERE j.entity_type = 'lead' AND j.entity_id = l.id
          AND j.status = 'completed'
          AND j.created_at > now() - (${retraceDays} || ' days')::interval
      )
    ORDER BY l.relas_score DESC NULLS LAST, l.id DESC
    LIMIT ${limit * 2}
  `);
  const rows: any[] = (candidates as any).rows || [];

  // Cache keys of successful traces in the last 90 days — one lookup, not N+1.
  const recent: any = await db.execute(sql`
    SELECT DISTINCT r.cache_key AS k
    FROM skip_trace_results r
    WHERE r.status = 'success'
      AND r.completed_at > now() - interval '90 days'
      AND r.provider_name <> 'mock'
  `);
  const tracedKeys = new Set(((recent as any).rows || []).map((r: any) => String(r.k || "").trim().toLowerCase()));

  let queued = 0;
  let skippedRecentlyTraced = 0;
  for (const row of rows) {
    if (queued >= limit) break;
    // Belt-and-braces with the SQL filter above: never queue a lead the
    // job runner would reject instantly for missing required fields.
    if (!hasRequiredTraceFields({
      ownerName: row.owner_name, address: row.address, city: row.city, state: row.state, zipCode: row.zip_code,
    })) continue;
    const key = skipTraceCacheKey({
      ownerName: String(row.owner_name || ""),
      address: String(row.address || ""),
      city: String(row.city || ""),
      state: String(row.state || ""),
      zipCode: String(row.zip_code || ""),
    });
    if (tracedKeys.has(key)) {
      skippedRecentlyTraced++;
      continue;
    }
    try {
      await createSkipTraceJob({
        entityType: "lead",
        entityId: Number(row.id),
        mode: "public_research",
        requestedByUserId: null as any,
      });
      tracedKeys.add(key); // avoid double-queueing the same property in one run
      queued++;
    } catch (e: any) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_daily_enrichment", kind: "queue_failed", leadId: row.id, message: String(e?.message || e) }));
    }
  }

  await storage.createGlobalActivity({
    userId: 0, // 0 denotes system
    action: "skip_trace_daily_enrichment",
    description: `Daily free-lane enrichment queued ${queued} lead(s) for public research`,
    metadata: JSON.stringify({ queued, skippedRecentlyTraced, limit }),
  } as any).catch(() => {});

  return { ok: true, queued, skippedRecentlyTraced, limit, enabled: true };
}

export type QueueDrainResult = {
  ok: boolean;
  checked: number;
  succeeded: number;
  failed: number;
  batchLimit: number;
  /** Jobs claimed but not started because the invocation ran out of time budget. */
  deferred: number;
  /**
   * Queued jobs passed over (and marked failed) because their entity is
   * missing required trace fields. They consume no batch slot and no
   * inter-job pacing — the runner would only reject them instantly.
   */
  skipped: number;
};

/** Pure helper: resolve the per-invocation drain batch size. */
export function resolveDrainBatchLimit(raw?: number | null): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return envInt("SKIP_TRACE_PROCESS_BATCH", 6);
}

/** Pure helper: ms to wait between drained jobs (CourtListener: 5 req/min). */
export function resolveDrainJobDelayMs(raw?: number | null): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return envInt("SKIP_TRACE_DRAIN_JOB_DELAY_MS", 35000);
}

/**
 * Pure helper: latest elapsed ms at which a drain invocation may START
 * another job. Serverless kills the function around ~270-300s; a drain
 * that starts a job too late loses the whole invocation (empty reply, no
 * result, in-flight job outcome unknown). Jobs past the budget stay
 * queued for the next invocation. 0 disables the budget.
 */
export function resolveDrainBudgetMs(raw?: number | null): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return envInt("SKIP_TRACE_DRAIN_BUDGET_MS", 150000);
}

/** Pure helper: may the drain start another job at this elapsed time? */
export function shouldStartDrainJob(elapsedMs: number, budgetMs: number): boolean {
  if (budgetMs <= 0) return true;
  return elapsedMs <= budgetMs;
}

/**
 * Pure helper: max incomplete jobs one drain invocation may skip past
 * (mark failed) while looking for runnable ones. Bounds the work a
 * clogged queue front can make a single invocation do. 0 disables
 * skip-marking (incomplete jobs stay queued).
 */
export function resolveDrainSkipCap(raw?: number | null): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return envInt("SKIP_TRACE_DRAIN_SKIP_CAP", 100);
}

export type DrainCandidate = { id: number; traceable: boolean };

/**
 * Pure helper: split queued candidates (oldest first) into jobs to
 * skip-mark (entity missing required fields, up to skipCap) and jobs to
 * actually run (traceable, up to batchLimit). Incomplete jobs never
 * consume a batch slot, so a clogged queue front cannot starve the
 * runnable jobs behind it.
 */
export function planDrainCandidates(
  candidates: DrainCandidate[],
  batchLimit: number,
  skipCap: number,
): { skipIds: number[]; runIds: number[] } {
  const skipIds: number[] = [];
  const runIds: number[] = [];
  for (const c of candidates) {
    if (c.traceable) {
      if (runIds.length < batchLimit) runIds.push(c.id);
    } else if (skipIds.length < skipCap) {
      skipIds.push(c.id);
    }
    if (runIds.length >= batchLimit && skipIds.length >= skipCap) break;
  }
  return { skipIds, runIds };
}

type CandidateTraceability = { traceable: boolean; reason: string | null };

/**
 * Check required-field completeness for queued candidates with raw SQL
 * over long-standing columns only (owner_name/address/city/state/
 * zip_code). Deliberately avoids ORM select-all entity loading: the
 * leads/properties schemas name columns from parked migrations that do
 * not exist in prod yet, so a select-all throws before the runner can
 * even look at the entity.
 */
async function loadCandidateTraceability(
  candidates: Array<{ id: number; entityType: string; entityId: number }>,
): Promise<Map<number, CandidateTraceability>> {
  const out = new Map<number, CandidateTraceability>();
  const leadIds = [...new Set(candidates.filter((c) => c.entityType === "lead").map((c) => c.entityId))];
  const propertyIds = [...new Set(candidates.filter((c) => c.entityType === "opportunity").map((c) => c.entityId))];

  const leadFields = new Map<number, any>();
  if (leadIds.length) {
    const q: any = await db.execute(sql`
      SELECT id, owner_name, address, city, state, zip_code
      FROM leads
      WHERE id IN (${sql.join(leadIds.map((id) => sql`${id}`), sql`, `)})
    `);
    for (const r of ((q as any).rows || []) as any[]) leadFields.set(Number(r.id), r);
  }

  const propertyFields = new Map<number, any>();
  if (propertyIds.length) {
    const q: any = await db.execute(sql`
      SELECT p.id, p.address, p.city, p.state, p.zip_code, l.owner_name AS source_owner_name
      FROM properties p
      LEFT JOIN leads l ON l.id = p.source_lead_id
      WHERE p.id IN (${sql.join(propertyIds.map((id) => sql`${id}`), sql`, `)})
    `);
    for (const r of ((q as any).rows || []) as any[]) propertyFields.set(Number(r.id), r);
  }

  for (const c of candidates) {
    if (c.entityType === "lead") {
      const r = leadFields.get(c.entityId);
      if (!r) out.set(c.id, { traceable: false, reason: "entity_not_found" });
      else {
        const ok = hasRequiredTraceFields({ ownerName: r.owner_name, address: r.address, city: r.city, state: r.state, zipCode: r.zip_code });
        out.set(c.id, { traceable: ok, reason: ok ? null : "missing_required_fields" });
      }
    } else if (c.entityType === "opportunity") {
      const r = propertyFields.get(c.entityId);
      if (!r) out.set(c.id, { traceable: false, reason: "entity_not_found" });
      else {
        const ok = hasRequiredTraceFields({ ownerName: r.source_owner_name, address: r.address, city: r.city, state: r.state, zipCode: r.zip_code });
        out.set(c.id, { traceable: ok, reason: ok ? null : "missing_required_fields" });
      }
    } else {
      // Unknown entity type: let the runner handle (and fail) it as before.
      out.set(c.id, { traceable: true, reason: null });
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Drain the free-lane queue on serverless deployments.
 *
 * Claims up to `batchLimit` queued public_research jobs (oldest first) and
 * runs each inline via the orchestrator. Only the free lane is drained here:
 * paid/provider jobs stay manual so automation never spends without a human
 * starting it (spend caps + kill switch remain the backstop).
 *
 * Jobs are paced ~35s apart so the burst stays under CourtListener's
 * 5 req/min free-tier limit (SKIP_TRACE_DRAIN_JOB_DELAY_MS overrides).
 *
 * A time budget caps when further jobs may start: slow batches (FL leads
 * with multiple court searches) can push a 4-job drain past the ~270s
 * serverless kill point, losing the whole invocation. Jobs past the
 * budget are deferred — they stay queued for the next invocation.
 *
 * Candidates are pre-checked for required trace fields (owner name /
 * address / city / state / zip). Jobs whose entity is incomplete are
 * marked failed with a clear reason and skipped past — no batch slot,
 * no pacing — so a clogged queue front of untraceable leads cannot
 * consume every drain slot on instant runner rejections. At most
 * SKIP_TRACE_DRAIN_SKIP_CAP (default 100) are skipped per invocation.
 *
 * runSkipTraceJob() claims each job atomically and no-ops on already
 * completed/failed/running jobs, so concurrent drain invocations are safe.
 * Skip-marking is likewise guarded on status='queued'.
 *
 * Env:
 *   SKIP_TRACE_PROCESS_BATCH   optional — max jobs per invocation (default 6)
 *   SKIP_TRACE_DRAIN_BUDGET_MS optional — latest start time for another job (default 150000)
 *   SKIP_TRACE_DRAIN_SKIP_CAP  optional — max incomplete jobs skipped per invocation (default 100)
 */
export async function drainSkipTraceQueue(limit?: number): Promise<QueueDrainResult> {
  const startedAt = Date.now();
  const batchLimit = resolveDrainBatchLimit(limit);
  const jobDelayMs = resolveDrainJobDelayMs();
  const budgetMs = resolveDrainBudgetMs();
  const skipCap = resolveDrainSkipCap();
  // Fetch enough candidates to skip past a clogged front and still fill
  // the batch with runnable jobs.
  const q: any = await db.execute(sql`
    SELECT id, entity_type, entity_id FROM skip_trace_jobs
    WHERE status = 'queued' AND mode = 'public_research'
    ORDER BY id ASC
    LIMIT ${batchLimit + skipCap}
  `);
  const candidates = (((q as any).rows || []) as any[])
    .map((r: any) => ({
      id: Number(r.id),
      entityType: String(r.entity_type || "").trim().toLowerCase(),
      entityId: Number(r.entity_id),
    }))
    .filter((c) => Number.isFinite(c.id) && c.id > 0 && Number.isFinite(c.entityId) && c.entityId > 0);

  const traceability = await loadCandidateTraceability(candidates);
  const { skipIds, runIds } = planDrainCandidates(
    candidates.map((c) => ({ id: c.id, traceable: traceability.get(c.id)?.traceable ?? true })),
    batchLimit,
    skipCap,
  );

  // Skip-mark incomplete jobs first: fast, unpaced, no batch slot. The
  // status='queued' guard keeps concurrent drains from double-marking
  // or overwriting a job another invocation already claimed.
  let skipped = 0;
  for (const id of skipIds) {
    const reason = traceability.get(id)?.reason || "missing_required_fields";
    const message = reason === "entity_not_found"
      ? "Skipped by queue drain: entity not found"
      : "Skipped by queue drain: entity is missing required fields (owner name/address/city/state/zip)";
    try {
      const upd: any = await db.execute(sql`
        UPDATE skip_trace_jobs
        SET status = 'failed', completed_at = now(), error_message = ${message}
        WHERE id = ${id} AND status = 'queued'
        RETURNING id
      `);
      if ((((upd as any).rows || []) as any[]).length > 0) {
        skipped++;
        await storage.createSkipTraceJobEvent({
          jobId: id, status: "failed", message, metadataJson: { skipped: true, reason },
        } as any).catch(() => {});
      }
    } catch (e: any) {
      console.error(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_queue_drain", kind: "skip_mark_failed", jobId: id, message: String(e?.message || e).slice(0, 200) }));
    }
  }
  if (skipped > 0) {
    console.log(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_queue_drain", kind: "skipped_incomplete", skipped, elapsedMs: Date.now() - startedAt }));
  }

  const ids = runIds;
  let succeeded = 0;
  let failed = 0;
  let attempted = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (i > 0) {
      // Time budget: only pace+start another job if it can start within
      // the budget. Past it, stop here — the remaining jobs stay queued
      // for the next invocation instead of dying with this one.
      if (!shouldStartDrainJob(Date.now() - startedAt + jobDelayMs, budgetMs)) break;
      // Pace jobs so the burst stays under CourtListener's 5 req/min
      // free-tier limit (up to 3 court searches per job for FL leads).
      // No delay after the last job. Env:
      //   SKIP_TRACE_DRAIN_JOB_DELAY_MS   optional — ms between jobs (default 35000)
      if (jobDelayMs > 0) await sleep(jobDelayMs);
    }
    attempted++;
    try {
      const out = await runSkipTraceJob(id);
      if (String((out.job as any).status || "").toLowerCase() === "completed") succeeded++;
      else failed++;
    } catch (e: any) {
      failed++;
      console.error(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_queue_drain", kind: "job_run_failed", jobId: id, message: String(e?.message || e).slice(0, 200) }));
    }
  }

  const deferred = ids.length - attempted;
  if (deferred > 0) {
    console.log(JSON.stringify({ ts: new Date().toISOString(), event: "skip_trace_queue_drain", kind: "budget_deferred", deferred, elapsedMs: Date.now() - startedAt, budgetMs }));
  }

  return { ok: true, checked: attempted, succeeded, failed, batchLimit, deferred, skipped };
}

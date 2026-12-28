/**
 * Working Pros — shared domain rules for the Luxe RM launch slice.
 *
 * Server and client both import from here so a stage, a gate, and a dollar
 * mean exactly one thing everywhere. Dependency-free and side-effect-free so
 * it bundles into the browser and the Node server alike.
 *
 * The rules encoded here, in plain terms:
 * - A homeowner job only enters the pipeline when it scores >= 60 AND passes
 *   all five points of the five-point test (hiring intent, residential,
 *   single trade, current need, traceable permalink).
 * - Job flow: New -> Contacted -> Quoted -> Booked -> Completed ->
 *   Closed-Paid. "Booked" is PRE-closed (quote accepted + date + payment
 *   method on file) — it is not closed and it is not revenue. A job is
 *   Closed-Paid only when the job payment has cleared.
 * - Pro onboarding: Applied -> Vetting -> Agreement + W-9 -> Active /
 *   Routable. Suspended is reversible back to Active / Routable with
 *   refreshed evidence.
 * - Money lives in three ledgers that are never blended: job revenue
 *   (closed-paid jobs only), pro membership ($9.99/mo), and affiliate
 *   residual ($3/mo, 30-day hold). summarizeWpDashboard keeps them separate.
 * - The 100-link registry attributes leads by link_id. Links are registered
 *   by a human/import; this module never invents a URL.
 * - No lead hunting and no outreach happen here. Intake validation only
 *   checks a job someone already captured; notifications carry no PII and a
 *   human sends every message.
 */

export const WP_PROGRAM_SLUG = "working-pros";
export const WP_MEMBERSHIP_USD = 9.99;
export const WP_RESIDUAL_USD = 3;
export const WP_RESIDUAL_HOLD_DAYS = 30;
export const WP_SCORE_BAR = 60;

/**
 * The canonical 15-trade list is still TBD. Until it is decided, `trade` is
 * validated as a non-empty string only — do not invent a trade list here.
 */
export const WP_TRADES_TBD =
  "Canonical 15-trade list TBD — validate trade as a non-empty string; do not invent trade names.";

// ---------------------------------------------------------------------------
// Sides and stages
// ---------------------------------------------------------------------------

export type WpSide = "homeowner" | "pro";

export type WpJobStage =
  | "new"
  | "contacted"
  | "quoted"
  | "booked"
  | "completed"
  | "closed_paid"
  | "dead";

export interface WpJobStageDef {
  key: WpJobStage;
  label: string;
  /**
   * open = still being worked; pre_closed = booked/completed but the money
   * has not cleared (NOT closed, NOT revenue); closed_paid = payment
   * cleared; terminal = no further movement.
   */
  kind: "open" | "pre_closed" | "closed_paid" | "terminal";
}

export const WP_JOB_STAGES: WpJobStageDef[] = [
  { key: "new", label: "New", kind: "open" },
  { key: "contacted", label: "Contacted", kind: "open" },
  { key: "quoted", label: "Quoted", kind: "open" },
  { key: "booked", label: "Booked (pre-closed)", kind: "pre_closed" },
  { key: "completed", label: "Completed", kind: "pre_closed" },
  { key: "closed_paid", label: "Closed-Paid", kind: "closed_paid" },
  { key: "dead", label: "Dead", kind: "terminal" },
];

export type WpProStage =
  | "applied"
  | "vetting"
  | "agreement_w9"
  | "active_routable"
  | "suspended";

export interface WpProStageDef {
  key: WpProStage;
  label: string;
  /** onboarding = not routable yet; active = routable; suspended = paused, reversible. */
  kind: "onboarding" | "active" | "suspended";
}

export const WP_PRO_STAGES: WpProStageDef[] = [
  { key: "applied", label: "Applied", kind: "onboarding" },
  { key: "vetting", label: "Vetting", kind: "onboarding" },
  { key: "agreement_w9", label: "Agreement + W-9", kind: "onboarding" },
  { key: "active_routable", label: "Active / Routable", kind: "active" },
  { key: "suspended", label: "Suspended", kind: "suspended" },
];

// ---------------------------------------------------------------------------
// Dispositions
// ---------------------------------------------------------------------------

export interface WpDispositionDef {
  key: string;
  label: string;
  /** True when the job should be offered to another pro instead of dying. */
  reroute?: boolean;
}

export const WP_DISPOSITIONS: WpDispositionDef[] = [
  { key: "pro_no_response", label: "Pro did not respond", reroute: true },
  { key: "homeowner_ghosted", label: "Homeowner ghosted" },
  { key: "price_too_high", label: "Price too high" },
  { key: "hired_elsewhere", label: "Hired someone else" },
  { key: "job_cancelled", label: "Job cancelled" },
  { key: "pro_no_show", label: "Pro no-show" },
  { key: "homeowner_no_show", label: "Homeowner no-show" },
  { key: "payment_failed", label: "Payment failed" },
  { key: "dispute_comeback", label: "Dispute / comeback" },
  { key: "license_expired", label: "License expired" },
  { key: "insurance_expired", label: "Insurance expired" },
  { key: "membership_lapsed", label: "Membership lapsed" },
  { key: "vetting_failed", label: "Vetting failed" },
  { key: "expired_unworked", label: "Expired unworked" },
];

// ---------------------------------------------------------------------------
// Job intake
// ---------------------------------------------------------------------------

export interface WpFivePoint {
  hiringIntent: boolean;
  residential: boolean;
  singleTrade: boolean;
  currentNeed: boolean;
  traceablePermalink: boolean;
}

export interface WpJobIntake {
  side?: WpSide;
  source: string;
  permalink: string;
  postId: string;
  trade: string;
  jobType: string;
  serviceArea: string;
  city?: string;
  state?: string;
  zip?: string;
  urgency?: string;
  score: number;
  fivePoint: WpFivePoint;
  homeownerName?: string;
  contactChannel?: string;
  contactHandle?: string;
  linkId?: string;
  captureMethod?: string;
  notes?: string;
}

const FIVE_POINT_LABELS: Array<{ key: keyof WpFivePoint; label: string }> = [
  { key: "hiringIntent", label: "hiring intent" },
  { key: "residential", label: "residential job" },
  { key: "singleTrade", label: "single trade" },
  { key: "currentNeed", label: "current need" },
  { key: "traceablePermalink", label: "traceable permalink" },
];

function isBlank(value: unknown): boolean {
  return typeof value !== "string" || value.trim() === "";
}

/**
 * Gate for a job entering the pipeline: required capture fields present,
 * score at or above the bar, and every point of the five-point test true.
 * `missing` names the absent required fields; `errors` is the plain-language
 * list to show a human (it includes a line for each missing field).
 */
export function validateWpJobIntake(input: Partial<WpJobIntake>): {
  ok: boolean;
  errors: string[];
  missing: string[];
} {
  const errors: string[] = [];
  const missing: string[] = [];
  const data = input ?? {};

  const required: Array<{ key: string; label: string; value: unknown }> = [
    { key: "source", label: "source", value: data.source },
    { key: "permalink", label: "permalink", value: data.permalink },
    { key: "postId", label: "post ID", value: data.postId },
    { key: "trade", label: "trade", value: data.trade },
    { key: "jobType", label: "job type", value: data.jobType },
    { key: "serviceArea", label: "service area", value: data.serviceArea },
  ];
  for (const field of required) {
    if (isBlank(field.value)) {
      missing.push(field.key);
      errors.push(`Missing ${field.label}.`);
    }
  }

  if (data.side !== undefined && data.side !== "homeowner" && data.side !== "pro") {
    errors.push('Side must be "homeowner" or "pro".');
  }

  if (data.score === undefined || data.score === null) {
    missing.push("score");
    errors.push("Missing score.");
  } else if (typeof data.score !== "number" || !Number.isFinite(data.score)) {
    errors.push("Score must be a number between 0 and 100.");
  } else if (data.score < 0 || data.score > 100) {
    errors.push("Score must be between 0 and 100.");
  } else if (data.score < WP_SCORE_BAR) {
    errors.push(
      `Score ${data.score} is below the ${WP_SCORE_BAR} bar — this job does not qualify.`,
    );
  }

  if (!data.fivePoint || typeof data.fivePoint !== "object") {
    missing.push("fivePoint");
    errors.push("Missing the five-point test.");
  } else {
    for (const point of FIVE_POINT_LABELS) {
      if (data.fivePoint[point.key] !== true) {
        missing.push(`fivePoint.${point.key}`);
        errors.push(`Five-point test failed: ${point.label} is not confirmed.`);
      }
    }
  }

  return { ok: errors.length === 0, errors, missing };
}

/** Stable dedupe key for a captured post: one job per source + post. */
export function wpDedupeKey(source: string, postId: string): string {
  return `wp:${WP_PROGRAM_SLUG}:${source.trim().toLowerCase()}:${postId.trim()}`;
}

/** Human-facing shared lead id, e.g. WP-123. Carries no PII. */
export function wpSharedLeadId(leadId: number): string {
  return `WP-${leadId}`;
}

// ---------------------------------------------------------------------------
// Job stage transitions
// ---------------------------------------------------------------------------

export interface WpJobEvidence {
  quotePriceUsd?: number;
  quoteAccepted?: boolean;
  bookedDate?: string;
  paymentMethod?: string;
  homeownerConfirmedComplete?: boolean;
  paymentCleared?: boolean;
  paymentAmountUsd?: number;
  deadReason?: string;
  disposition?: string;
}

const JOB_STAGE_ORDER: WpJobStage[] = [
  "new",
  "contacted",
  "quoted",
  "booked",
  "completed",
  "closed_paid",
];

function isPositiveAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Forward-only movement through the job pipeline, with evidence gates:
 * quoted needs a real quote price; booked (pre-closed) needs an accepted
 * quote, a booked date, and a payment method; completed needs the homeowner
 * to confirm the work is done; closed_paid is reachable only from completed
 * and only when the job payment has cleared for a positive amount. Booked
 * is never "closed". A job can go dead from any non-terminal stage, but
 * only with a recorded reason/disposition.
 */
export function validateWpJobTransition(
  from: WpJobStage,
  to: WpJobStage,
  evidence: WpJobEvidence = {},
): { ok: boolean; blockers: string[] } {
  const blockers: string[] = [];
  const ev = evidence ?? {};

  if (!WP_JOB_STAGES.some((s) => s.key === from)) {
    return { ok: false, blockers: [`Unknown current stage "${from}".`] };
  }
  if (!WP_JOB_STAGES.some((s) => s.key === to)) {
    return { ok: false, blockers: [`Unknown target stage "${to}".`] };
  }
  if (from === to) {
    return { ok: false, blockers: [`Job is already in stage "${from}".`] };
  }
  if (from === "closed_paid" || from === "dead") {
    return {
      ok: false,
      blockers: [`A ${from === "dead" ? "dead" : "closed-paid"} job cannot move to "${to}".`],
    };
  }

  if (to === "dead") {
    if (isBlank(ev.deadReason) && isBlank(ev.disposition)) {
      blockers.push("Marking a job dead requires a dead reason or a disposition.");
    } else if (
      !isBlank(ev.disposition) &&
      !WP_DISPOSITIONS.some((d) => d.key === ev.disposition)
    ) {
      blockers.push(`Unknown disposition "${ev.disposition}".`);
    }
    return { ok: blockers.length === 0, blockers };
  }

  if (JOB_STAGE_ORDER.indexOf(to) < JOB_STAGE_ORDER.indexOf(from)) {
    blockers.push(`Jobs only move forward — cannot go from "${from}" back to "${to}".`);
    return { ok: false, blockers };
  }

  if (to === "quoted" && !isPositiveAmount(ev.quotePriceUsd)) {
    blockers.push("Quoted requires a quote price greater than $0.");
  }
  if (to === "booked") {
    if (ev.quoteAccepted !== true) {
      blockers.push("Booked requires the homeowner to have accepted the quote.");
    }
    if (isBlank(ev.bookedDate)) {
      blockers.push("Booked requires a booked date.");
    }
    if (isBlank(ev.paymentMethod)) {
      blockers.push("Booked requires a payment method on file.");
    }
  }
  if (to === "completed" && ev.homeownerConfirmedComplete !== true) {
    blockers.push("Completed requires the homeowner to confirm the work is complete.");
  }
  if (to === "closed_paid") {
    if (from !== "completed") {
      blockers.push(
        "Closed-Paid is only reachable from Completed — booked is pre-closed, not closed.",
      );
    }
    if (ev.paymentCleared !== true) {
      blockers.push("Closed-Paid requires the job payment to have cleared.");
    }
    if (!isPositiveAmount(ev.paymentAmountUsd)) {
      blockers.push("Closed-Paid requires a cleared payment amount greater than $0.");
    }
  }

  return { ok: blockers.length === 0, blockers };
}

// ---------------------------------------------------------------------------
// Pro stage transitions
// ---------------------------------------------------------------------------

export interface WpProEvidence {
  vettingApproved?: boolean;
  agreementSigned?: boolean;
  w9Collected?: boolean;
  licenseCoiCurrent?: boolean;
  membershipActive?: boolean;
  refreshEvidence?: boolean;
}

const PRO_STAGE_ORDER: WpProStage[] = [
  "applied",
  "vetting",
  "agreement_w9",
  "active_routable",
];

/**
 * Forward-only onboarding with evidence gates: Agreement + W-9 requires
 * approved vetting; Active / Routable requires a signed agreement and a
 * collected W-9 (and blocks when license/COI or membership is known to be
 * lapsed). An active pro can be suspended; a suspended pro returns to
 * Active / Routable only with refreshed evidence.
 */
export function validateWpProTransition(
  from: WpProStage,
  to: WpProStage,
  evidence: WpProEvidence = {},
): { ok: boolean; blockers: string[] } {
  const blockers: string[] = [];
  const ev = evidence ?? {};

  if (!WP_PRO_STAGES.some((s) => s.key === from)) {
    return { ok: false, blockers: [`Unknown current stage "${from}".`] };
  }
  if (!WP_PRO_STAGES.some((s) => s.key === to)) {
    return { ok: false, blockers: [`Unknown target stage "${to}".`] };
  }
  if (from === to) {
    return { ok: false, blockers: [`Pro is already in stage "${from}".`] };
  }

  if (to === "suspended") {
    if (from !== "active_routable") {
      blockers.push("Only an active / routable pro can be suspended.");
    }
    return { ok: blockers.length === 0, blockers };
  }

  if (from === "suspended") {
    if (to !== "active_routable") {
      blockers.push(
        "A suspended pro can only return to Active / Routable (with refreshed evidence).",
      );
      return { ok: false, blockers };
    }
    if (ev.refreshEvidence !== true) {
      blockers.push(
        "Returning from Suspended to Active / Routable requires refreshed evidence.",
      );
    }
    if (ev.licenseCoiCurrent === false) {
      blockers.push("License / COI is not current — the pro cannot be routable.");
    }
    if (ev.membershipActive === false) {
      blockers.push("Membership is not active — the pro cannot be routable.");
    }
    return { ok: blockers.length === 0, blockers };
  }

  if (PRO_STAGE_ORDER.indexOf(to) < PRO_STAGE_ORDER.indexOf(from)) {
    blockers.push(`Pros only move forward — cannot go from "${from}" back to "${to}".`);
    return { ok: false, blockers };
  }

  if (to === "agreement_w9" && ev.vettingApproved !== true) {
    blockers.push("Agreement + W-9 requires approved vetting.");
  }
  if (to === "active_routable") {
    if (ev.agreementSigned !== true) {
      blockers.push("Active / Routable requires a signed agreement.");
    }
    if (ev.w9Collected !== true) {
      blockers.push("Active / Routable requires a collected W-9.");
    }
    if (ev.licenseCoiCurrent === false) {
      blockers.push("License / COI is not current — the pro cannot be routable.");
    }
    if (ev.membershipActive === false) {
      blockers.push("Membership is not active — the pro cannot be routable.");
    }
  }

  return { ok: blockers.length === 0, blockers };
}

// ---------------------------------------------------------------------------
// 100-link registry
// ---------------------------------------------------------------------------

export interface WpLink {
  linkId: string;
  trade: string;
  serviceArea: string;
  url: string;
  label?: string;
  affiliateCode?: string;
  status: "live" | "paused" | "retired";
  createdAt?: string;
}

const WP_LINK_STATUSES = ["live", "paused", "retired"] as const;

/**
 * A registry link must carry its attribution id, trade, and service area,
 * plus a real http(s) URL supplied by whoever registered it — this module
 * never invents URLs.
 */
export function validateWpLink(input: Partial<WpLink>): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const data = input ?? {};

  if (isBlank(data.linkId)) errors.push("Missing link ID.");
  if (isBlank(data.trade)) errors.push("Missing trade.");
  if (isBlank(data.serviceArea)) errors.push("Missing service area.");
  if (isBlank(data.url)) {
    errors.push("Missing URL.");
  } else {
    let parsed: URL | null = null;
    try {
      parsed = new URL(String(data.url).trim());
    } catch {
      parsed = null;
    }
    if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
      errors.push("URL must be a valid http:// or https:// address.");
    }
  }
  if (
    data.status !== undefined &&
    !(WP_LINK_STATUSES as readonly string[]).includes(data.status)
  ) {
    errors.push('Status must be "live", "paused", or "retired".');
  }

  return { ok: errors.length === 0, errors };
}

function normalizeWpLink(input: Partial<WpLink>): WpLink {
  const link: WpLink = {
    linkId: String(input.linkId).trim(),
    trade: String(input.trade).trim(),
    serviceArea: String(input.serviceArea).trim(),
    url: String(input.url).trim(),
    status: input.status ?? "live",
  };
  if (!isBlank(input.label)) link.label = String(input.label).trim();
  if (!isBlank(input.affiliateCode)) link.affiliateCode = String(input.affiliateCode).trim();
  if (!isBlank(input.createdAt)) link.createdAt = String(input.createdAt).trim();
  return link;
}

/** Minimal CSV row split honoring double-quoted cells ("" escapes a quote). */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

/**
 * Parse a bulk link import: either a JSON array of link objects, or CSV
 * lines of `linkId,trade,serviceArea,url[,affiliateCode]` (a header row
 * containing "linkId" is skipped). Bad lines are reported, never silently
 * dropped, and duplicate link IDs in one import are rejected.
 */
export function parseWpLinksImport(text: string): { links: WpLink[]; errors: string[] } {
  const links: WpLink[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  const accept = (candidate: Partial<WpLink>, where: string) => {
    const { ok, errors: linkErrors } = validateWpLink(candidate);
    if (!ok) {
      errors.push(`${where}: ${linkErrors.join(" ")}`);
      return;
    }
    const link = normalizeWpLink(candidate);
    if (seen.has(link.linkId)) {
      errors.push(`${where}: duplicate link ID "${link.linkId}" in this import.`);
      return;
    }
    seen.add(link.linkId);
    links.push(link);
  };

  const trimmed = (text ?? "").trim();
  if (trimmed === "") {
    return { links, errors: ["Import is empty — paste a JSON array or CSV lines."] };
  }

  if (trimmed.startsWith("[")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { links, errors: ["Import looks like JSON but could not be parsed."] };
    }
    if (!Array.isArray(parsed)) {
      return { links, errors: ["JSON import must be an array of link objects."] };
    }
    parsed.forEach((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push(`Item ${index + 1}: not a link object.`);
        return;
      }
      accept(item as Partial<WpLink>, `Item ${index + 1}`);
    });
    return { links, errors };
  }

  const lines = trimmed.split(/\r?\n/);
  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (line === "") return;
    if (index === 0 && /link_?id/i.test(line)) return; // header row
    const cells = splitCsvLine(line);
    if (cells.length < 4 || cells.length > 5) {
      errors.push(
        `Line ${index + 1}: expected linkId,trade,serviceArea,url[,affiliateCode] — got ${cells.length} field(s).`,
      );
      return;
    }
    const [linkId, trade, serviceArea, url, affiliateCode] = cells;
    accept(
      { linkId, trade, serviceArea, url, affiliateCode: affiliateCode || undefined },
      `Line ${index + 1}`,
    );
  });

  return { links, errors };
}

// ---------------------------------------------------------------------------
// Affiliate residual ($3/mo, 30-day hold)
// ---------------------------------------------------------------------------

export type WpResidualStatus = "pending" | "matured" | "paid" | "clawed_back";

export interface WpResidual {
  id: string;
  affiliateCode: string;
  proId: string | number;
  amountUsd: number;
  status: WpResidualStatus;
  earnedAt: string;
  maturesAt: string;
  paidAt?: string;
  clawbackReason?: string;
}

/**
 * Create a pending $3 residual that matures 30 days after it was earned.
 * The id is deterministic from the inputs so re-creating the same residual
 * (e.g. a retried job) collides instead of double-paying.
 */
export function createWpResidual(
  affiliateCode: string,
  proId: string | number,
  earnedAtIso: string,
): WpResidual {
  const earned = new Date(earnedAtIso);
  if (Number.isNaN(earned.getTime())) {
    throw new Error(`Invalid earnedAt date: "${earnedAtIso}".`);
  }
  const matures = new Date(earned.getTime() + WP_RESIDUAL_HOLD_DAYS * 24 * 60 * 60 * 1000);
  return {
    id: `residual:${affiliateCode.trim()}:${proId}:${earned.toISOString()}`,
    affiliateCode: affiliateCode.trim(),
    proId,
    amountUsd: WP_RESIDUAL_USD,
    status: "pending",
    earnedAt: earned.toISOString(),
    maturesAt: matures.toISOString(),
  };
}

/**
 * Where a residual stands at a moment in time. Paid and clawed-back are
 * terminal. If the pro's membership is no longer active, a pending/matured
 * residual is clawed back instead of paying out. Otherwise a pending
 * residual matures once its 30-day hold has elapsed.
 */
export function residualStatusAt(
  residual: WpResidual,
  nowIso: string,
  membershipActive: boolean,
): WpResidualStatus {
  if (residual.status === "paid" || residual.status === "clawed_back") {
    return residual.status;
  }
  if (!membershipActive) return "clawed_back";
  const now = new Date(nowIso).getTime();
  const matures = new Date(residual.maturesAt).getTime();
  if (!Number.isNaN(now) && !Number.isNaN(matures) && matures <= now) {
    return "matured";
  }
  return residual.status === "matured" ? "matured" : "pending";
}

// ---------------------------------------------------------------------------
// Dashboard summary — three ledgers, never blended
// ---------------------------------------------------------------------------

export interface WpLedgerTotals {
  /** Closed-paid job payments only. Booked/completed money is NOT here. */
  jobRevenueUsd: number;
  /** Active pro memberships at $9.99/mo. */
  membershipUsd: number;
  residualPendingUsd: number;
  residualMaturedUsd: number;
  residualPaidUsd: number;
  residualClawedBackUsd: number;
}

export interface WpDashboardJob {
  stage: WpJobStage;
  trade?: string;
  serviceArea?: string;
  source?: string;
  linkId?: string;
  jobValueUsd?: number;
  paymentAmountUsd?: number;
}

export interface WpDashboardSummary {
  pipelineCounts: Record<string, number>;
  proCounts: Record<string, number>;
  demandByTrade: Record<string, number>;
  demandByArea: Record<string, number>;
  ledgers: WpLedgerTotals;
  linkPerformance: Array<{
    linkId: string;
    leads: number;
    booked: number;
    closedPaid: number;
    jobRevenueUsd: number;
  }>;
  /** Jobs sitting in Booked — pre-closed, not closed, not revenue. */
  bookedPreClosed: number;
  /** Jobs Closed-Paid — payment cleared. */
  closedPaid: number;
}

function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** Revenue a job contributes: only closed-paid jobs, cleared amount first. */
function jobRevenue(job: WpDashboardJob): number {
  if (job.stage !== "closed_paid") return 0;
  if (isPositiveAmount(job.paymentAmountUsd)) return job.paymentAmountUsd;
  if (isPositiveAmount(job.jobValueUsd)) return job.jobValueUsd;
  return 0;
}

/**
 * Roll jobs, pros, links, and residuals into the dashboard numbers. The
 * three ledgers stay separate: job revenue counts closed-paid payments
 * only (booked is pre-closed and contributes $0), membership counts active
 * pros with an active membership at $9.99, and residuals are bucketed by
 * their status at `nowIso` (membership assumed active here — a residual
 * already clawed back stays clawed back).
 */
export function summarizeWpDashboard(input: {
  jobs: WpDashboardJob[];
  pros: Array<{ stage: WpProStage; membershipActive?: boolean }>;
  links: WpLink[];
  residuals: WpResidual[];
  nowIso?: string;
}): WpDashboardSummary {
  const jobs = input.jobs ?? [];
  const pros = input.pros ?? [];
  const links = input.links ?? [];
  const residuals = input.residuals ?? [];
  const nowIso = input.nowIso ?? new Date().toISOString();

  const pipelineCounts: Record<string, number> = {};
  for (const stage of WP_JOB_STAGES) pipelineCounts[stage.key] = 0;
  const demandByTrade: Record<string, number> = {};
  const demandByArea: Record<string, number> = {};
  let jobRevenueUsd = 0;

  const linkStats = new Map<
    string,
    { linkId: string; leads: number; booked: number; closedPaid: number; jobRevenueUsd: number }
  >();
  for (const link of links) {
    if (!linkStats.has(link.linkId)) {
      linkStats.set(link.linkId, {
        linkId: link.linkId,
        leads: 0,
        booked: 0,
        closedPaid: 0,
        jobRevenueUsd: 0,
      });
    }
  }

  for (const job of jobs) {
    if (job.stage in pipelineCounts) {
      pipelineCounts[job.stage] = (pipelineCounts[job.stage] ?? 0) + 1;
    }
    if (!isBlank(job.trade)) {
      const trade = String(job.trade).trim();
      demandByTrade[trade] = (demandByTrade[trade] ?? 0) + 1;
    }
    if (!isBlank(job.serviceArea)) {
      const area = String(job.serviceArea).trim();
      demandByArea[area] = (demandByArea[area] ?? 0) + 1;
    }
    jobRevenueUsd += jobRevenue(job);

    if (!isBlank(job.linkId)) {
      const linkId = String(job.linkId).trim();
      let stats = linkStats.get(linkId);
      if (!stats) {
        // Attribution for a link no longer in the registry still counts.
        stats = { linkId, leads: 0, booked: 0, closedPaid: 0, jobRevenueUsd: 0 };
        linkStats.set(linkId, stats);
      }
      stats.leads += 1;
      if (job.stage === "booked") stats.booked += 1;
      if (job.stage === "closed_paid") stats.closedPaid += 1;
      stats.jobRevenueUsd += jobRevenue(job);
    }
  }

  const proCounts: Record<string, number> = {};
  for (const stage of WP_PRO_STAGES) proCounts[stage.key] = 0;
  let payingMembers = 0;
  for (const pro of pros) {
    if (pro.stage in proCounts) proCounts[pro.stage] = (proCounts[pro.stage] ?? 0) + 1;
    if (pro.stage === "active_routable" && pro.membershipActive === true) {
      payingMembers += 1;
    }
  }

  const ledgers: WpLedgerTotals = {
    jobRevenueUsd: roundCents(jobRevenueUsd),
    membershipUsd: roundCents(payingMembers * WP_MEMBERSHIP_USD),
    residualPendingUsd: 0,
    residualMaturedUsd: 0,
    residualPaidUsd: 0,
    residualClawedBackUsd: 0,
  };
  for (const residual of residuals) {
    const status = residualStatusAt(residual, nowIso, true);
    const amount = isPositiveAmount(residual.amountUsd) ? residual.amountUsd : 0;
    if (status === "pending") ledgers.residualPendingUsd += amount;
    else if (status === "matured") ledgers.residualMaturedUsd += amount;
    else if (status === "paid") ledgers.residualPaidUsd += amount;
    else ledgers.residualClawedBackUsd += amount;
  }
  ledgers.residualPendingUsd = roundCents(ledgers.residualPendingUsd);
  ledgers.residualMaturedUsd = roundCents(ledgers.residualMaturedUsd);
  ledgers.residualPaidUsd = roundCents(ledgers.residualPaidUsd);
  ledgers.residualClawedBackUsd = roundCents(ledgers.residualClawedBackUsd);

  const linkPerformance = [...linkStats.values()]
    .map((stats) => ({ ...stats, jobRevenueUsd: roundCents(stats.jobRevenueUsd) }))
    .sort((a, b) => a.linkId.localeCompare(b.linkId));

  return {
    pipelineCounts,
    proCounts,
    demandByTrade,
    demandByArea,
    ledgers,
    linkPerformance,
    bookedPreClosed: pipelineCounts.booked ?? 0,
    closedPaid: pipelineCounts.closed_paid ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Discord notification (no PII, no auto-contact)
// ---------------------------------------------------------------------------

/**
 * Payload for announcing a qualified job in Discord. Carries only the
 * shared lead id, trade, service area, score, and CRM path — never a name,
 * phone, handle, or permalink. Intake always lands in #v2-intake; hot-lead
 * routing to state channels is decided by the existing routing rules, not
 * here. A human sends every message; nothing auto-contacts anyone.
 */
export function discordNotificationPayload(input: {
  sharedLeadId: string;
  trade: string;
  serviceArea: string;
  score: number;
  crmPath: string;
}): { content: string; channels: string[] } {
  const content = [
    `New Working Pros job ${input.sharedLeadId} — ${input.trade} in ${input.serviceArea} (score ${input.score}).`,
    `CRM: ${input.crmPath}`,
    "Hot-lead routing is decided by the existing routing rules. A human sends every message — no auto-contact.",
  ].join("\n");
  return { content, channels: ["#v2-intake"] };
}

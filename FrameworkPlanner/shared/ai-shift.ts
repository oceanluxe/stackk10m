// Ocean Luxe AI shift system (Benjamin, Jan 1 2027): every bot works an
// 8-hour shift, 7 days/week, first 3 hours Driving for Dollars. This module
// is the single source for the lane timeline, funnel derivation, and the
// import-ready CSV shapes used by the D4D AI page and the AI timesheet.
// Pure functions only — no invented data; unknown stays unknown.

export interface ShiftLane {
  key: string;
  label: string;
  startEt: string; // "10:00"
  endEt: string;
  detail: string;
}

export const SHIFT_START_ET = "10:00";
export const SHIFT_END_ET = "18:00";
export const REPORT_TIME_ET = "18:30";

export const SHIFT_LANES: ShiftLane[] = [
  { key: "d4d", label: "Driving for Dollars", startEt: "10:00", endEt: "13:00", detail: "Route prep, virtual research, distressed/vacant flags — first 3 hours, bare-minimum intake." },
  { key: "automation", label: "Automation lanes", startEt: "13:00", endEt: "15:00", detail: "Tax lien / pre-foreclosure / probate / code / FSBO / absentee intake, stacking, dedupe, scoring." },
  { key: "summary", label: "Wake-up summary & route pick", startEt: "15:00", endEt: "15:45", detail: "Human handoff check-in, route pick for the physical drive." },
  { key: "drive", label: "Physical D4D drive", startEt: "15:45", endEt: "17:15", detail: "Daylight drive of the picked route; photo notes + occupancy capture." },
  { key: "packets", label: "Packets & cleanup", startEt: "17:15", endEt: "18:00", detail: "Skip-trace queue, comp/MAO packets, mail/SMS drafts, sheet cleanup." },
  { key: "report", label: "Shift report", startEt: "18:00", endEt: "18:30", detail: "Daily report out by 6:30 PM ET: hours by lane, counts, blocked + owner." },
];

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

/** Current lane for an ET wall-clock "HH:MM", or null outside the shift. */
export function laneAtEt(hhmm: string): ShiftLane | null {
  const t = minutesOf(hhmm);
  return SHIFT_LANES.find((l) => t >= minutesOf(l.startEt) && t < minutesOf(l.endEt)) || null;
}

export function shiftProgressEt(hhmm: string): number {
  const t = minutesOf(hhmm);
  const start = minutesOf(SHIFT_START_ET);
  const end = minutesOf(REPORT_TIME_ET);
  if (t <= start) return 0;
  if (t >= end) return 1;
  return (t - start) / (end - start);
}

/** ET wall clock "HH:MM" for a Date, America/New_York regardless of viewer tz. */
export function etClock(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const h = parts.find((p) => p.type === "hour")?.value || "00";
  const m = parts.find((p) => p.type === "minute")?.value || "00";
  return `${h === "24" ? "00" : h}:${m}`;
}

export type Temperature = "HOT" | "WARM" | "COLD" | "UNSCORED";

/** RELAS score → temperature. Unscored stays UNSCORED, never guessed. */
export function temperatureOf(score: unknown): Temperature {
  const n = typeof score === "number" ? score : Number(score);
  if (score === null || score === undefined || score === "" || !Number.isFinite(n)) return "UNSCORED";
  if (n >= 70) return "HOT";
  if (n >= 40) return "WARM";
  return "COLD";
}

export interface FunnelStage { key: string; label: string; count: number; }

// Opportunity stage vocabulary → offer funnel. Order matters: a record counts
// at its furthest stage and every stage before it (cumulative funnel).
const STAGE_RANK: Record<string, number> = {
  lead: 0, new: 0, intake: 0,
  contacted: 1, conversation: 1, qualifying: 1, negotiating: 2,
  appointment: 2, appointment_set: 2, offer: 3, offer_made: 3, offer_sent: 3,
  in_disposition: 4, disposition: 4, under_contract: 4, contract: 4, pending: 4,
  closed: 5, closed_paid: 5, assigned: 5, won: 5,
};

export const FUNNEL_LABELS = ["Leads", "Conversations", "Appointments", "Offers", "Contracts", "Closed"];

export function offerFunnel(rows: Array<{ stage?: unknown; status?: unknown }>): FunnelStage[] {
  const counts = FUNNEL_LABELS.map(() => 0);
  for (const row of rows || []) {
    const stage = String(row?.stage || row?.status || "lead").trim().toLowerCase();
    const rank = STAGE_RANK[stage] ?? 0;
    for (let i = 0; i <= rank; i++) counts[i]++;
  }
  return FUNNEL_LABELS.map((label, i) => ({ key: label.toLowerCase(), label, count: counts[i] }));
}

/** Stage-to-stage conversion %, null when the base is zero (never fake a rate). */
export function conversionPct(from: number, to: number): number | null {
  if (!from) return null;
  return Math.round((to / from) * 1000) / 10;
}

// Import-ready CSV shapes — identical headers to the spreadsheet system used
// while the CRM was down, so sheet rows import without remapping.
export const LEAD_SHEET_HEADERS = [
  "lead_id","date_found","source_channel","territory","address","city","state","zip",
  "distress_signals","signal_stack_count","photo_notes","owner_name_public","occupancy",
  "owner_mailing_public","tax_status_public","foreclosure_status_public","probate_status_public",
  "arv_estimate","arv_source","repair_estimate","mao","score","score_reason","skiptrace_status",
  "comp_mao_status","mail_status","sms_status","next_step","next_step_owner","next_touch_date","notes",
];

export const AI_TIMESHEET_HEADERS = [
  "date","bot","owner_human","shift_start_et","shift_end_et","hours_total","hours_d4d",
  "hours_intake","hours_skiptrace","hours_comp_mao","hours_mail_sms_prep","hours_handoff",
  "d4d_routes","d4d_flagged","d4d_net_new","intake_records","stacked_signals","hot","warm",
  "cold","skiptrace_queued","skiptrace_done","packets_ready_human_call","mail_prepared",
  "sms_prepared","blocked_notes",
];

export const TIMESHEET_LANES = [
  { key: "d4d", label: "D4D", start: "10:00", end: "13:00" },
  { key: "intake", label: "Intake / stacking", start: "13:00", end: "15:00" },
  { key: "skiptrace", label: "Skip-trace queue", start: "15:00", end: "16:00" },
  { key: "comp_mao", label: "Comp / MAO", start: "16:00", end: "17:00" },
  { key: "mail_sms", label: "Mail / SMS prep", start: "17:00", end: "17:30" },
  { key: "handoff", label: "Human-call handoff + report", start: "17:30", end: "18:00" },
] as const;

/** AI shift entries are booked on the existing timesheet table with this
 *  task prefix + bot name in `employee`, so no new table/migration is needed
 *  and human timesheet rows are never mixed into AI totals. */
export const AI_TASK_PREFIX = "AI shift";
export function aiTaskLabel(laneLabel: string, note?: string): string {
  return note?.trim() ? `${AI_TASK_PREFIX} — ${laneLabel} | ${note.trim()}` : `${AI_TASK_PREFIX} — ${laneLabel}`;
}
export function isAiShiftEntry(entry: { task?: unknown }): boolean {
  return String(entry?.task || "").startsWith(AI_TASK_PREFIX);
}

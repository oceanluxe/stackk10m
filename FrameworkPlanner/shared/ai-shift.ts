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

// ONE lane set for both pages (Timmy review fix): 8h shift 10 AM–6 PM ET.
// The 6:30 PM report is after-shift delivery, NOT a paid/booked lane.
export const SHIFT_LANES: ShiftLane[] = [
  { key: "d4d", label: "Driving for Dollars", startEt: "10:00", endEt: "13:00", detail: "Route prep, virtual research, distressed/vacant flags — first 3 hours, bare-minimum intake." },
  { key: "intake", label: "Intake / stacking", startEt: "13:00", endEt: "15:00", detail: "Tax lien / pre-foreclosure / probate / code / FSBO / absentee intake, stacking, dedupe, scoring." },
  { key: "skiptrace", label: "Skip-trace queue", startEt: "15:00", endEt: "16:00", detail: "Wake-up summary & route pick, owner lookup queued; human physical D4D drive runs in parallel 3:45–5:15 PM daylight." },
  { key: "comp_mao", label: "Comp / MAO", startEt: "16:00", endEt: "17:00", detail: "Comps, ARV range with sources, repair estimate, MAO math — parallel while skip-trace runs." },
  { key: "mail_sms", label: "Mail / SMS prep", startEt: "17:00", endEt: "17:30", detail: "Direct-mail pieces + SMS drafts prepared; sends only with approved template/process." },
  { key: "handoff", label: "Human-call handoff + report prep", startEt: "17:30", endEt: "18:00", detail: "Packets to human caller, sheet cleanup, report drafted. Report delivered 6:30 PM ET, after shift." },
];

export function laneHours(lane: { startEt?: string; endEt?: string; start?: string; end?: string }): number {
  return (minutesOf(lane.endEt || lane.end || "0:00") - minutesOf(lane.startEt || lane.start || "0:00")) / 60;
}
export const SHIFT_TOTAL_HOURS = SHIFT_LANES.reduce((sum, l) => sum + laneHours(l), 0); // 8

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
  const end = minutesOf(SHIFT_END_ET);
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

export function unknownStageCount(rows: Array<{ stage?: unknown; status?: unknown }>): number {
  return (rows || []).filter((r) => STAGE_RANK[String(r?.stage || r?.status || "").trim().toLowerCase()] === undefined).length;
}

export function offerFunnel(rows: Array<{ stage?: unknown; status?: unknown }>): FunnelStage[] {
  const counts = FUNNEL_LABELS.map(() => 0);
  for (const row of rows || []) {
    const stage = String(row?.stage || row?.status || "").trim().toLowerCase();
    const rank = STAGE_RANK[stage];
    if (rank === undefined) continue; // unknown stage never inflates Leads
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

export const TIMESHEET_LANES = SHIFT_LANES.map((l) => ({
  key: l.key, label: l.label, start: l.startEt, end: l.endEt,
}));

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

// ---- CSV export: actual rows, exact spec headers, unknown = blank ----
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = Array.isArray(v) ? v.map((x: any) => typeof x === "string" ? x : x?.label || x?.key || "").filter(Boolean).join("; ") : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCsv(headers: string[], records: Array<Record<string, unknown>>): string {
  return [headers.join(","), ...records.map((r) => headers.map((h) => csvCell(r[h])).join(","))].join("\n") + "\n";
}
const cf = (r: any, k: string) => r?.customFields?.[k];
const dateOnly = (v: unknown) => v ? String(v).slice(0, 10) : "";

export function leadSheetCsv(rows: any[]): string {
  return toCsv(LEAD_SHEET_HEADERS, (rows || []).map((r) => ({
    lead_id: r?.id, date_found: dateOnly(cf(r, "date_found") || r?.createdAt),
    source_channel: cf(r, "source_channel") || r?.source, territory: cf(r, "territory"),
    address: r?.address, city: r?.city, state: r?.state, zip: r?.zipCode || r?.zip,
    distress_signals: cf(r, "distress_signals") || cf(r, "signals") || r?.relasReasons,
    signal_stack_count: cf(r, "signal_stack_count"), photo_notes: cf(r, "photo_notes"),
    owner_name_public: r?.ownerName, occupancy: r?.occupancy,
    owner_mailing_public: [r?.ownerMailingAddress, r?.ownerMailingCity, r?.ownerMailingState, r?.ownerMailingZip].filter(Boolean).join(", "),
    tax_status_public: cf(r, "tax_status_public"), foreclosure_status_public: cf(r, "foreclosure_status_public"),
    probate_status_public: cf(r, "probate_status_public"),
    arv_estimate: r?.arv, arv_source: cf(r, "arv_source"), repair_estimate: r?.repairCost,
    mao: r?.mao, score: r?.relasScore ?? r?.score, score_reason: cf(r, "score_reason") || r?.relasReasons,
    skiptrace_status: cf(r, "skiptrace_status"), comp_mao_status: cf(r, "comp_mao_status"),
    mail_status: cf(r, "mail_status"), sms_status: cf(r, "sms_status"),
    next_step: cf(r, "next_step") || r?.stage, next_step_owner: cf(r, "next_step_owner"),
    next_touch_date: dateOnly(r?.nextActionAt), notes: r?.notes,
  })));
}

const LANE_CSV_HOURS: Record<string, string> = {
  d4d: "hours_d4d", intake: "hours_intake", skiptrace: "hours_skiptrace",
  comp_mao: "hours_comp_mao", mail_sms: "hours_mail_sms_prep", handoff: "hours_handoff",
};
export function laneKeyOfEntry(entry: any): string | null {
  const task = String(entry?.task || "");
  const lane = SHIFT_LANES.find((l) => task.startsWith(`${AI_TASK_PREFIX} — ${l.label}`));
  return lane?.key || null;
}
export function entryNote(entry: any): string {
  const task = String(entry?.task || "");
  const i = task.indexOf(" | ");
  return i >= 0 ? task.slice(i + 3) : "";
}

export function timesheetCsv(entries: any[]): string {
  const groups = new Map<string, any[]>();
  (entries || []).filter(isAiShiftEntry).forEach((e) => {
    const k = `${dateOnly(e.date)}|${e.employee || ""}`;
    groups.set(k, [...(groups.get(k) || []), e]);
  });
  const records = [...groups.entries()].sort().map(([k, rows]) => {
    const [date, bot] = k.split("|");
    const rec: Record<string, unknown> = { date, bot };
    let total = 0;
    for (const r of rows) {
      const h = Number(r.hours) || laneHours({ start: r.startTime, end: r.endTime }) || 0;
      total += h;
      const col = LANE_CSV_HOURS[laneKeyOfEntry(r) || ""];
      if (col) rec[col] = (Number(rec[col]) || 0) + h;
    }
    rec.hours_total = total;
    rec.shift_start_et = rows.map((r) => r.startTime).filter(Boolean).sort()[0] || SHIFT_START_ET;
    rec.shift_end_et = rows.map((r) => r.endTime).filter(Boolean).sort().slice(-1)[0] || SHIFT_END_ET;
    const notes = rows.map(entryNote).filter(Boolean);
    if (notes.length) rec.blocked_notes = notes.join(" | ");
    return rec; // output counts unknown from booked rows stay blank, never invented
  });
  return toCsv(AI_TIMESHEET_HEADERS, records);
}

// ---- Booking idempotency: bot+date+lane dedupe key ----
export function laneBookingKey(bot: string, date: string, laneKey: string): string {
  return `${bot.trim().toLowerCase()}|${dateOnly(date)}|${laneKey}`;
}
export function bookedLaneKeys(entries: any[]): Set<string> {
  const set = new Set<string>();
  (entries || []).filter(isAiShiftEntry).forEach((e) => {
    const lane = laneKeyOfEntry(e);
    if (lane && e.employee) set.add(laneBookingKey(String(e.employee), String(e.date), lane));
  });
  return set;
}
/** Lanes still needing POST: chosen minus already-booked (server or this session). Retry only these. */
export function lanesToBook<T extends { key: string }>(chosen: T[], bot: string, date: string, booked: Set<string>): T[] {
  return chosen.filter((l) => !booked.has(laneBookingKey(bot, date, l.key)));
}
/** Outputs/blocked note rides the LAST chosen lane, so unchecking handoff never drops it. */
export function noteLaneKey<T extends { key: string }>(chosen: T[]): string | null {
  return chosen.length ? chosen[chosen.length - 1].key : null;
}

// ---- Pagination: never silently truncate at the page limit ----
export const OPPORTUNITY_PAGE_SIZE = 500;
export const OPPORTUNITY_MAX_ROWS = 5000;
export async function collectPages<T>(
  fetchPage: (limit: number, offset: number) => Promise<T[]>,
  pageSize = OPPORTUNITY_PAGE_SIZE, maxRows = OPPORTUNITY_MAX_ROWS,
): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  while (rows.length < maxRows) {
    const page = await fetchPage(pageSize, rows.length);
    rows.push(...page);
    if (page.length < pageSize) return { rows, truncated: false };
  }
  return { rows: rows.slice(0, maxRows), truncated: true };
}

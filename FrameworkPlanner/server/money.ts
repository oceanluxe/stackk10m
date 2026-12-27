// Money-truth rules (P0 slice 3, Dec 27 2026). Pure functions so the
// fake-close / fake-commission regressions are unit-testable without a DB.
//
// Rules encoded here:
// - Closed = paid. A deal/opportunity may only enter a closed stage/status
//   with a linked payment/payout record whose amount is > 0. Signing a
//   contract is not payment; a purchase price is not revenue.
// - Commissions are calculated once, on the payout/assignment fee actually
//   received — never on purchase price, never at signing AND closing.
// - Commission approval is a state machine and never self-approved:
//   draft -> approved -> paid; dispute from draft/approved only.
// - Paid ledger history is immutable: re-syncs and later contract edits
//   never rewrite approved/paid entries.

/** Stage keys that mean "this deal closed". Stage keys are preserved. */
export const CLOSED_STAGES = ["sold", "closed", "closed_paid"] as const;
export function isClosedStage(stage: unknown): boolean {
  return (CLOSED_STAGES as readonly string[]).includes(String(stage || "").trim().toLowerCase());
}
/** Status values that mean closed on legacy opportunity/lead/contract rows. */
export function isClosedStatus(status: unknown): boolean {
  const s = String(status || "").trim().toLowerCase();
  return s === "closed" || s === "closed_paid" || s === "sold";
}

export function parseMoneyAmount(input: unknown): number | null {
  if (input === null || input === undefined || input === "") return null;
  const n = Number.parseFloat(String(input).replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : null;
}
/** A payment/payout only counts when a positive amount actually arrived. */
export function isPositiveMoney(input: unknown): boolean {
  const n = parseMoneyAmount(input);
  return n !== null && n > 0;
}

export const CLOSED_REQUIRES_PAYMENT_CODE = "CLOSED_REQUIRES_PAYMENT";
export const CLOSED_REQUIRES_PAYMENT_MESSAGE =
  "Closed = paid: record a payment/payout greater than $0 before moving this deal to a closed stage.";

/** A deal_assignments ledger row is paid evidence only when the payout was
 *  received and the received amount is positive. An unpaid closed row is a
 *  receivable, never revenue. */
export function isPaidLedgerRow(row: any): boolean {
  return Boolean(row?.payoutReceived) && isPositiveMoney(row?.payoutAmount);
}
/** Any linked payment row with amount > 0 is paid evidence. */
export function hasPositivePayment(payments: any[] | null | undefined): boolean {
  return (payments || []).some((p) => isPositiveMoney(p?.amount));
}

/** Commission gross = payout actually received. Null = no commission event
 *  may be minted (unpaid, $0, or negative payout). */
export function commissionGrossForPayout(assignment: any): number | null {
  if (!isPaidLedgerRow(assignment)) return null;
  return parseMoneyAmount(assignment.payoutAmount);
}

export type CommissionAction = "approve" | "dispute" | "mark-paid";
const COMMISSION_TRANSITIONS: Record<CommissionAction, { from: string[]; to: string }> = {
  approve: { from: ["draft"], to: "approved" },
  dispute: { from: ["draft", "approved"], to: "disputed" },
  "mark-paid": { from: ["approved"], to: "paid" },
};

export type CommissionDecision =
  | { ok: true; to: string }
  | { ok: false; status: number; code: string; message: string };

/** Approve/dispute/mark-paid gate: manager/admin is checked by the caller;
 *  here: never your own entry, and only legal state transitions
 *  (draft cannot skip approval to paid; paid/disputed cannot resurrect). */
export function decideCommissionTransition(input: {
  actorId: number;
  entry: { userId?: number | null; status?: string | null } | null | undefined;
  action: CommissionAction;
}): CommissionDecision {
  const { actorId, entry, action } = input;
  if (!entry) return { ok: false, status: 404, code: "NOT_FOUND", message: "Commission ledger entry not found" };
  if (Number(entry.userId) === Number(actorId)) {
    return { ok: false, status: 403, code: "SELF_APPROVAL_FORBIDDEN", message: "You cannot approve, dispute, or pay your own commission" };
  }
  const rule = COMMISSION_TRANSITIONS[action];
  const from = String(entry.status || "draft").trim().toLowerCase();
  if (!rule.from.includes(from)) {
    return {
      ok: false, status: 409, code: "INVALID_COMMISSION_TRANSITION",
      message: `Cannot ${action} a commission in status "${from}"; allowed from: ${rule.from.join(", ")}`,
    };
  }
  return { ok: true, to: rule.to };
}

/** Split percentages: each 0–100 and the participants on one deal may not
 *  promise more than 100% of the payout in total. */
export function validateSplitPct(input: unknown): { ok: true; value: number | null } | { ok: false; message: string } {
  if (input === null || input === undefined || input === "") return { ok: true, value: null };
  const n = parseMoneyAmount(input);
  if (n === null || n < 0 || n > 100) return { ok: false, message: "splitPct must be between 0 and 100" };
  return { ok: true, value: n };
}
export function splitsWithinGross(pcts: Array<number | null | undefined>): boolean {
  const total = pcts.reduce<number>((sum, p) => sum + (typeof p === "number" && Number.isFinite(p) ? p : 0), 0);
  return total <= 100.0001;
}

/** Entries a re-sync may touch: drafts only. Approved/paid/disputed history
 *  is never rewritten by a later contract or ledger edit. */
export function commissionEntryIsResyncable(entry: any): boolean {
  return String(entry?.status || "draft").trim().toLowerCase() === "draft";
}

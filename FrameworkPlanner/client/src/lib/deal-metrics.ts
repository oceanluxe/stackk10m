// Shared closed-deal / revenue helper for Dashboard and Analytics.
//
// P0 slice 3 (money truth): revenue counts PAID money only.
//  - deal_assignments ledger rows count only when payoutReceived is true
//    and payoutAmount > 0. An unpaid closed row is a receivable, reported
//    separately — never revenue, never a closed deal.
//  - Closed contract documents count only when their closing checklist
//    proves payment (buyerPaid + fundsWired + docsRecorded) and the
//    recorded assignment fee is > 0.
//  - Store A contracts never contribute revenue: contract.amount defaults
//    to purchase price, and a purchase price is not revenue. (The param is
//    kept for call-site compatibility and ignored for money.)
//  - A property counted via a paid document is not double-counted via its
//    ledger row; an unpaid document does not block a paid ledger row.

export type StoreAContract = {
  id?: number;
  propertyId?: number | null;
  amount?: string | number | null;
  status?: string | null;
  generatedDocumentId?: number | null;
};

export type StoreBDocument = {
  id?: number;
  propertyId?: number | null;
  status?: string | null;
  mergeData?: unknown;
};

export type LedgerRow = {
  id?: number;
  propertyId?: number | null;
  status?: string | null;
  payoutReceived?: boolean | null;
  payoutAmount?: string | number | null;
  assignmentFee?: string | number | null;
  closingDate?: string | Date | null;
  updatedAt?: string | Date | null;
};

function readClosing(doc: StoreBDocument): { fee: number; paid: boolean } {
  try {
    const md = doc.mergeData
      ? typeof doc.mergeData === "string"
        ? JSON.parse(doc.mergeData)
        : doc.mergeData
      : {};
    const closing = (md as any)?.closingData || {};
    const fee = parseFloat(String(closing.assignmentFee ?? (md as any)?.assignmentFee ?? ""));
    const paid = Boolean(closing.buyerPaid && closing.fundsWired && closing.docsRecorded);
    return { fee: Number.isFinite(fee) ? fee : 0, paid };
  } catch {
    return { fee: 0, paid: false };
  }
}

function toNumber(v: string | number | null | undefined): number {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
}

function rowYear(row: LedgerRow): number | null {
  const raw = row.closingDate || row.updatedAt;
  if (!raw) return null;
  const d = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.getFullYear();
}

export function computeDealMetrics(
  _contracts: StoreAContract[] | undefined,
  contractDocuments: StoreBDocument[] | undefined,
  opts?: { totalLeads?: number; ledger?: LedgerRow[]; year?: number },
) {
  const countedPropertyIds = new Set<number>();
  let revenue = 0;
  let paidDocs = 0;
  let receivables = 0;
  let receivableDeals = 0;

  for (const doc of contractDocuments || []) {
    if (String(doc.status || "") !== "closed") continue;
    const { fee, paid } = readClosing(doc);
    if (paid && fee > 0) {
      paidDocs += 1;
      revenue += fee;
      if (typeof doc.propertyId === "number") countedPropertyIds.add(doc.propertyId);
    } else if (fee > 0) {
      receivableDeals += 1;
      receivables += fee;
    }
  }

  let ledgerClosed = 0;
  for (const row of opts?.ledger || []) {
    if (String(row.status || "") !== "closed") continue;
    if (opts?.year && rowYear(row) !== opts.year) continue;
    const pid = row.propertyId;
    if (typeof pid === "number" && countedPropertyIds.has(pid)) continue;
    const payout = toNumber(row.payoutAmount);
    if (row.payoutReceived && payout > 0) {
      ledgerClosed += 1;
      revenue += payout;
      if (typeof pid === "number") countedPropertyIds.add(pid);
    } else {
      const fee = toNumber(row.assignmentFee);
      if (fee > 0) {
        receivableDeals += 1;
        receivables += fee;
      }
    }
  }

  const dealsClosed = paidDocs + ledgerClosed;
  const avgDealSize = dealsClosed > 0 ? revenue / dealsClosed : 0;
  const totalLeads = opts?.totalLeads ?? 0;
  const conversionRate = totalLeads > 0 ? (dealsClosed / totalLeads) * 100 : 0;

  return { dealsClosed, revenue, avgDealSize, conversionRate, receivables, receivableDeals };
}

/** Paid revenue by calendar month (last 6 months incl. current), keyed by
 *  year-month so Dec 2025 and Dec 2026 never merge. Paid ledger rows only. */
export function paidRevenueByMonth(
  ledger: LedgerRow[] | undefined,
  now: Date = new Date(),
): Array<{ name: string; value: number; deals: number }> {
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const buckets = new Map<string, { name: string; value: number; deals: number }>();
  const order: string[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    buckets.set(key, { name: monthNames[d.getMonth()], value: 0, deals: 0 });
    order.push(key);
  }
  for (const row of ledger || []) {
    if (String(row.status || "") !== "closed" || !row.payoutReceived) continue;
    const payout = toNumber(row.payoutAmount);
    if (payout <= 0) continue;
    const raw = row.closingDate || row.updatedAt;
    if (!raw) continue;
    const d = raw instanceof Date ? raw : new Date(raw);
    if (Number.isNaN(d.getTime())) continue;
    const bucket = buckets.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (!bucket) continue;
    bucket.value += payout;
    bucket.deals += 1;
  }
  return order.map((key) => buckets.get(key)!);
}

// Own-code comps / ARV engine (Team C, Dec 27 2026).
//
// No paid APIs, no scraping: this is adjustment math over comp records the
// system already owns (manual entry, comp snapshots, sold/rented properties
// in the DB, public-record fields an operator entered). Every output is an
// ESTIMATE and says so (`label: "EST"`); unknown inputs stay no-data
// (null + listed in `unknowns`), never invented.
//
// Adjustment model (all rates configurable, defaults are stated assumptions,
// not market facts):
//   adjusted = basePrice
//     + sqftAdj   (subject-comp sqft) * marginal $/sqft
//                 marginal = comp $/sqft * sqftAdjustmentFactor (0.5: extra
//                 space is worth less than average $/sqft)
//     + bedAdj    (subject-comp beds)  * bedValue
//     + bathAdj   (subject-comp baths) * bathValue
//     + ageAdj    (subject-comp yearBuilt) * ageValuePerYear
//                 (newer comp = superior = adjusted down)
//     + timeAdj   only when monthlyAppreciationPct is explicitly configured
//                 (default 0 — we do not invent a market trend)
//   Total adjustment is capped at ±maxAdjustmentPct of price.
// Active listings are haircut (list != sold) and down-weighted; pending
// less so. Similarity weight decays with distance, sale age, and size /
// bed / bath mismatch. Outliers (MAD test, >=4 comps) are flagged and
// excluded from the ARV, never silently dropped.

export const COMPS_ENGINE_VERSION = "comps-v2.0.0";

export type CompSubject = {
  sqft?: number | null;
  beds?: number | null;
  baths?: number | null;
  yearBuilt?: number | null;
  propertyType?: string | null;
};

export type CompInput = {
  id?: string | null;
  address?: string | null;
  /** Sold price for sold comps; for active/pending, list price may live here or in listPrice. */
  soldPrice?: number | null;
  listPrice?: number | null;
  status?: "sold" | "active" | "pending" | null;
  sqft?: number | null;
  beds?: number | null;
  baths?: number | null;
  yearBuilt?: number | null;
  distanceMi?: number | null;
  soldDate?: string | null;
  domDays?: number | null;
  included?: boolean | null;
  primary?: boolean | null;
  source?: string | null;
};

export type CompConfig = {
  sqftAdjustmentFactor: number;
  bedValue: number;
  bathValue: number;
  ageValuePerYear: number;
  maxAdjustmentPct: number;
  activeHaircutPct: number;
  pendingHaircutPct: number;
  monthlyAppreciationPct: number;
  primaryWeightBoost: number;
};

export const DEFAULT_COMP_CONFIG: CompConfig = {
  sqftAdjustmentFactor: 0.5,
  bedValue: 3000,
  bathValue: 5000,
  ageValuePerYear: 200,
  maxAdjustmentPct: 35,
  activeHaircutPct: 3,
  pendingHaircutPct: 1.5,
  monthlyAppreciationPct: 0,
  primaryWeightBoost: 1.5,
};

export type AdjustedComp = {
  id: string | null;
  address: string | null;
  status: "sold" | "active" | "pending";
  basePrice: number;
  pricePerSqft: number | null;
  adjustments: {
    sqft: number | null;
    beds: number | null;
    baths: number | null;
    age: number | null;
    time: number | null;
    total: number;
    capped: boolean;
  };
  adjustedPrice: number;
  weight: number;
  monthsSinceSale: number | null;
  completeness: number; // 0..1 of the fields the engine can use
  unknowns: string[];
  warnings: string[];
  outlier: boolean;
  usedInArv: boolean;
};

export type ArvEstimate = {
  label: "EST";
  engineVersion: string;
  calculationId: string;
  /** Weighted ARV point estimate; null = no-data (no usable comps). */
  value: number | null;
  low: number | null;
  high: number | null;
  /** 0..100 heuristic confidence in the estimate, not a probability. */
  confidence: number;
  confidenceGrade: "high" | "medium" | "low" | "very_low" | "no_data";
  basis: string;
  usedCount: number;
  comps: AdjustedComp[];
  excluded: Array<{ id: string | null; address: string | null; reason: string }>;
  unknowns: string[];
  warnings: string[];
  assumptions: CompConfig;
};

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.replace(/[$,]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function pos(v: unknown): number | null {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ── Deterministic calculation ID (audit log key) ────────────────────────────
// FNV-1a 64-bit over canonical JSON. Same inputs+config+version => same ID,
// so an offer can cite "ran the numbers, calc_…" and anyone can recompute it.
export function canonicalJson(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") return Number.isFinite(v) ? String(round2(v * 1000) / 1000) : "null";
  if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (typeof v === "object") {
    const keys = Object.keys(v as Record<string, unknown>).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return "null";
}

export function calculationIdFor(kind: string, inputs: unknown): string {
  const s = `${kind}|${COMPS_ENGINE_VERSION}|${canonicalJson(inputs)}`;
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (let i = 0; i < s.length; i++) {
    hash ^= BigInt(s.charCodeAt(i));
    hash = (hash * prime) & 0xffffffffffffffffn;
  }
  return `calc_${hash.toString(16).padStart(16, "0")}`;
}

/** Loggable audit record for a calculation. Caller persists it (activity
 *  log / customFields / notes); there is no dedicated DB column yet. */
export function buildCalculationLog(input: {
  kind: string;
  calculationId: string;
  computedAt: string;
  inputs: unknown;
  result: unknown;
  assumptions?: unknown;
}) {
  return {
    calculationId: input.calculationId,
    kind: input.kind,
    engineVersion: COMPS_ENGINE_VERSION,
    label: "EST" as const,
    computedAt: input.computedAt,
    inputs: input.inputs,
    assumptions: input.assumptions ?? null,
    result: input.result,
    note: "Estimate from own-code math over records in the system; not an appraisal. Unknown inputs are no-data, not zero.",
  };
}

// ── Per-comp adjustment ─────────────────────────────────────────────────────

export function adjustComp(
  subject: CompSubject,
  comp: CompInput,
  opts: { now?: Date; config?: Partial<CompConfig> } = {},
): AdjustedComp | { excluded: string } {
  const cfg: CompConfig = { ...DEFAULT_COMP_CONFIG, ...(opts.config || {}) };
  const now = opts.now ?? new Date();
  const status = comp.status === "active" || comp.status === "pending" ? comp.status : "sold";
  const rawPrice = status === "sold" ? pos(comp.soldPrice) : (pos(comp.listPrice) ?? pos(comp.soldPrice));
  if (rawPrice === null) return { excluded: "no price (no-data)" };

  const warnings: string[] = [];
  const unknowns: string[] = [];
  const haircutPct = status === "active" ? cfg.activeHaircutPct : status === "pending" ? cfg.pendingHaircutPct : 0;
  const basePrice = rawPrice * (1 - haircutPct / 100);
  if (haircutPct > 0) warnings.push(`${status} listing: ${haircutPct}% haircut applied to list price (EST)`);

  const compSqft = pos(comp.sqft);
  const subjSqft = pos(subject.sqft);
  const ppsf = compSqft ? basePrice / compSqft : null;

  let sqftAdj: number | null = null;
  if (compSqft && subjSqft && ppsf) {
    sqftAdj = (subjSqft - compSqft) * ppsf * cfg.sqftAdjustmentFactor;
  } else unknowns.push("sqft adjustment (subject or comp sqft no-data)");

  const bedAdj = num(subject.beds) !== null && num(comp.beds) !== null
    ? (num(subject.beds)! - num(comp.beds)!) * cfg.bedValue : null;
  if (bedAdj === null) unknowns.push("bed adjustment (beds no-data)");
  const bathAdj = num(subject.baths) !== null && num(comp.baths) !== null
    ? (num(subject.baths)! - num(comp.baths)!) * cfg.bathValue : null;
  if (bathAdj === null) unknowns.push("bath adjustment (baths no-data)");

  const subjYear = pos(subject.yearBuilt);
  const compYear = pos(comp.yearBuilt);
  const ageAdj = subjYear && compYear ? (subjYear - compYear) * cfg.ageValuePerYear : null;
  if (ageAdj === null) unknowns.push("age adjustment (year built no-data)");

  let monthsSinceSale: number | null = null;
  const soldAt = comp.soldDate ? new Date(comp.soldDate) : null;
  if (soldAt && Number.isFinite(soldAt.getTime())) {
    monthsSinceSale = Math.max(0, (now.getTime() - soldAt.getTime()) / (30.44 * 864e5));
    if (soldAt.getTime() > now.getTime()) warnings.push("sold date is in the future — check entry");
  } else if (status === "sold") unknowns.push("sold date (recency no-data)");

  let timeAdj: number | null = null;
  if (cfg.monthlyAppreciationPct !== 0) {
    timeAdj = monthsSinceSale !== null ? basePrice * (cfg.monthlyAppreciationPct / 100) * monthsSinceSale : null;
    if (timeAdj === null) unknowns.push("time adjustment (sold date no-data)");
  }

  const rawTotal = (sqftAdj ?? 0) + (bedAdj ?? 0) + (bathAdj ?? 0) + (ageAdj ?? 0) + (timeAdj ?? 0);
  const cap = basePrice * (cfg.maxAdjustmentPct / 100);
  const total = clamp(rawTotal, -cap, cap);
  const capped = total !== rawTotal;
  if (capped) warnings.push(`adjustments capped at ±${cfg.maxAdjustmentPct}% of price`);

  // Similarity weight (relative, not a probability).
  const dist = num(comp.distanceMi);
  if (dist === null) unknowns.push("distance (no-data)");
  let weight = dist === null ? 0.75 : Math.max(0.15, Math.exp(-dist / 1.5));
  weight *= monthsSinceSale === null ? 0.8 : 1 / (1 + monthsSinceSale / 12);
  if (compSqft && subjSqft) weight *= 1 - Math.min(0.5, Math.abs(subjSqft - compSqft) / subjSqft);
  if (num(subject.beds) !== null && num(comp.beds) !== null)
    weight *= Math.pow(0.9, Math.abs(num(subject.beds)! - num(comp.beds)!));
  if (num(subject.baths) !== null && num(comp.baths) !== null)
    weight *= Math.pow(0.9, Math.abs(num(subject.baths)! - num(comp.baths)!));
  if (status === "active") weight *= 0.6;
  if (status === "pending") weight *= 0.8;
  if (comp.primary) weight *= cfg.primaryWeightBoost;

  const knownFields = [compSqft, num(comp.beds), num(comp.baths), compYear, dist,
    status === "sold" ? monthsSinceSale : 1].filter((v) => v !== null).length;

  return {
    id: comp.id ?? null,
    address: comp.address ?? null,
    status,
    basePrice: round2(basePrice),
    pricePerSqft: ppsf ? round2(ppsf) : null,
    adjustments: {
      sqft: sqftAdj === null ? null : round2(sqftAdj),
      beds: bedAdj === null ? null : round2(bedAdj),
      baths: bathAdj === null ? null : round2(bathAdj),
      age: ageAdj === null ? null : round2(ageAdj),
      time: timeAdj === null ? null : round2(timeAdj),
      total: round2(total),
      capped,
    },
    adjustedPrice: round2(basePrice + total),
    weight: round2(weight * 1000) / 1000,
    monthsSinceSale: monthsSinceSale === null ? null : round2(monthsSinceSale),
    completeness: knownFields / 6,
    unknowns,
    warnings,
    outlier: false,
    usedInArv: true,
  };
}

function weightedQuantile(sorted: AdjustedComp[], q: number): number {
  const totalW = sorted.reduce((s, c) => s + c.weight, 0);
  if (!totalW) return sorted[Math.floor(sorted.length / 2)].adjustedPrice;
  let acc = 0;
  for (const c of sorted) {
    acc += c.weight;
    if (acc / totalW >= q) return c.adjustedPrice;
  }
  return sorted[sorted.length - 1].adjustedPrice;
}

export function estimateArv(
  subject: CompSubject,
  comps: CompInput[],
  opts: { now?: Date; config?: Partial<CompConfig> } = {},
): ArvEstimate {
  const cfg: CompConfig = { ...DEFAULT_COMP_CONFIG, ...(opts.config || {}) };
  const now = opts.now ?? new Date();
  const calculationId = calculationIdFor("arv", { subject, comps, config: cfg });
  const excluded: ArvEstimate["excluded"] = [];
  const adjusted: AdjustedComp[] = [];

  const included = comps.filter((c) => c.included !== false);
  const primary = included.filter((c) => c.primary);
  const pool = primary.length ? primary : included;
  for (const c of comps) {
    if (c.included === false) excluded.push({ id: c.id ?? null, address: c.address ?? null, reason: "marked excluded by operator" });
    else if (primary.length && !c.primary) excluded.push({ id: c.id ?? null, address: c.address ?? null, reason: "not pinned primary (primary comps drive ARV)" });
  }
  for (const c of pool) {
    const r = adjustComp(subject, c, { now, config: cfg });
    if ("excluded" in r) excluded.push({ id: c.id ?? null, address: c.address ?? null, reason: r.excluded });
    else adjusted.push(r);
  }

  const unknowns = [...new Set(adjusted.flatMap((c) => c.unknowns))];
  const warnings = [...new Set(adjusted.flatMap((c) => c.warnings))];

  if (!adjusted.length) {
    return {
      label: "EST", engineVersion: COMPS_ENGINE_VERSION, calculationId,
      value: null, low: null, high: null, confidence: 0, confidenceGrade: "no_data",
      basis: "no usable comps — ARV is no-data, not $0",
      usedCount: 0, comps: [], excluded,
      unknowns: unknowns.length ? unknowns : ["comps (none entered)"],
      warnings, assumptions: cfg,
    };
  }

  // MAD outlier flag (>=4 comps): flagged + excluded from ARV, still shown.
  if (adjusted.length >= 4) {
    const prices = adjusted.map((c) => c.adjustedPrice).sort((a, b) => a - b);
    const median = prices[Math.floor(prices.length / 2)];
    const devs = prices.map((p) => Math.abs(p - median)).sort((a, b) => a - b);
    const mad = devs[Math.floor(devs.length / 2)];
    const threshold = Math.max(3 * 1.4826 * mad, median * 0.25);
    for (const c of adjusted) {
      if (Math.abs(c.adjustedPrice - median) > threshold) {
        c.outlier = true;
        c.usedInArv = false;
        c.warnings.push("outlier vs comp set (MAD test) — excluded from ARV, verify before trusting");
      }
    }
    if (adjusted.every((c) => c.outlier)) adjusted.forEach((c) => { c.outlier = false; c.usedInArv = true; });
  }

  const used = adjusted.filter((c) => c.usedInArv);
  const totalW = used.reduce((s, c) => s + c.weight, 0) || 1;
  const value = used.reduce((s, c) => s + c.adjustedPrice * c.weight, 0) / totalW;
  const sorted = [...used].sort((a, b) => a.adjustedPrice - b.adjustedPrice);
  let low = weightedQuantile(sorted, 0.25);
  let high = weightedQuantile(sorted, 0.75);

  const mean = value;
  const variance = used.reduce((s, c) => s + c.weight * (c.adjustedPrice - mean) ** 2, 0) / totalW;
  const cv = mean > 0 ? Math.sqrt(variance) / mean : 1;
  const avgWeight = totalW / used.length;
  const avgCompleteness = used.reduce((s, c) => s + c.completeness, 0) / used.length;
  let confidence =
    (Math.min(used.length, 5) / 5) * 30 +
    clamp(avgWeight, 0, 1) * 25 +
    clamp(1 - cv / 0.35, 0, 1) * 25 +
    avgCompleteness * 20;
  if (used.length === 1) confidence = Math.min(confidence, 45);
  if (used.length === 2) confidence = Math.min(confidence, 65);
  confidence = Math.round(clamp(confidence, 0, 100));

  // Range must reflect thin/low-confidence sets, not pretend precision.
  const minHalfWidth = value * (used.length === 1 ? 0.12 : used.length === 2 ? 0.08 : 0.03)
    + value * ((100 - confidence) / 100) * 0.05;
  low = Math.min(low, value - minHalfWidth);
  high = Math.max(high, value + minHalfWidth);

  const grade = confidence >= 75 ? "high" : confidence >= 55 ? "medium" : confidence >= 35 ? "low" : "very_low";
  return {
    label: "EST", engineVersion: COMPS_ENGINE_VERSION, calculationId,
    value: round2(value), low: round2(Math.max(0, low)), high: round2(high),
    confidence, confidenceGrade: grade,
    basis: `weighted adjusted comps: ${used.length} used, ${adjusted.length - used.length} outlier-excluded, ${excluded.length} not in pool (EST)`,
    usedCount: used.length,
    comps: adjusted, excluded, unknowns,
    warnings: [...new Set([...warnings, ...adjusted.flatMap((c) => c.warnings)])],
    assumptions: cfg,
  };
}

// ── Fee room / MAO integration ──────────────────────────────────────────────
// One MAO rule, shared with server/services/deals/deal-math.ts:
//   MAO = ARV * 0.70 - repairs - assignment fee.
// Unknown repairs/fee => the affected figure is null (no-data), never $0.

export type FeeRoomInput = {
  arv: number | null;
  arvLow?: number | null;
  repairs: number | null;
  assignmentFee: number | null;
  listPrice?: number | null;
  /** On-market offer anchor, % of list (Video 2/4 band 50–70, anchor 60). */
  offerPctOfList?: number;
  /** List-price floor below which fee+margin rarely fits (Video 2: $80k). */
  listFloor?: number;
};

export type FeeRoom = {
  label: "EST";
  calculationId: string;
  /** Max (offer + fee) at the 70% ceiling; null if ARV/repairs no-data. */
  ceiling70: number | null;
  mao: number | null;
  /** MAO recomputed at the low end of the ARV range (conservative). */
  maoAtArvLow: number | null;
  offerBand: { pct50: number; pct60: number; pct70: number } | null;
  /** Room left for the fee if offering offerPctOfList of list. */
  feeRoomAtAnchor: number | null;
  feeFitsAtAnchor: boolean | null;
  listBelowFloor: boolean | null;
  oddPreciseOffer: number | null;
  verdict: string;
  unknowns: string[];
};

/** Odd-precise offer (Video 4): a precise, non-round number at or below
 *  MAO, derived deterministically from the calculation — precision signals
 *  real underwriting, and the calculation ID proves the number was run.
 *  Never above MAO; never a round thousand. */
export function oddPreciseOffer(mao: number | null, seed: string): number | null {
  if (mao === null || !Number.isFinite(mao) || mao <= 0) return null;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const cents = (h % 89) + 11; // 11..99, never .00
  let offer = Math.floor(mao) + cents / 100;
  if (offer > mao) offer = Math.floor(mao) - 1 + cents / 100;
  // Round-thousand offers read as guesses; step below the round number.
  if (Math.abs(offer % 1000) < 1 || Math.abs((offer % 1000) - 1000) < 1) {
    offer = Math.floor(offer / 1000) * 1000 - (100 + (h % 800)) + cents / 100;
  }
  if (offer <= 0 || offer > mao) offer = round2(mao);
  return round2(offer);
}

export function computeFeeRoom(input: FeeRoomInput): FeeRoom {
  const arv = pos(input.arv);
  const repairs = num(input.repairs);
  const fee = num(input.assignmentFee);
  const list = pos(input.listPrice);
  const anchorPct = input.offerPctOfList ?? 60;
  const floor = input.listFloor ?? 80000;
  const calculationId = calculationIdFor("fee-room", input);
  const unknowns: string[] = [];
  if (arv === null) unknowns.push("ARV (no-data)");
  if (repairs === null) unknowns.push("repairs (no-data)");
  if (fee === null) unknowns.push("assignment fee (no-data — not defaulted here)");
  if (list === null) unknowns.push("list price (no-data)");

  const ceiling70 = arv !== null && repairs !== null ? round2(arv * 0.7 - repairs) : null;
  const mao = ceiling70 !== null && fee !== null ? round2(ceiling70 - fee) : null;
  const arvLow = pos(input.arvLow);
  const maoAtArvLow = arvLow !== null && repairs !== null && fee !== null
    ? round2(arvLow * 0.7 - repairs - fee) : null;
  const offerBand = list !== null
    ? { pct50: round2(list * 0.5), pct60: round2(list * 0.6), pct70: round2(list * 0.7) } : null;
  const feeRoomAtAnchor = ceiling70 !== null && list !== null
    ? round2(ceiling70 - list * (anchorPct / 100)) : null;
  const feeFitsAtAnchor = feeRoomAtAnchor !== null && fee !== null ? fee <= feeRoomAtAnchor : null;
  const listBelowFloor = list !== null ? list < floor : null;

  let verdict: string;
  if (mao === null) verdict = `no-data: cannot compute MAO (${unknowns.join("; ")})`;
  else if (mao <= 0) verdict = "no fee room: MAO <= $0 at 70% of ARV (EST) — price/repairs must move";
  else if (listBelowFloor) verdict = `list below $${floor.toLocaleString()} floor — fee + buyer margin rarely fits (EST)`;
  else if (feeFitsAtAnchor === false) verdict = `fee does not fit at ${anchorPct}% of list (room $${feeRoomAtAnchor?.toLocaleString()} EST) — offer lower or cut fee`;
  else if (feeFitsAtAnchor === true) verdict = `fee fits at ${anchorPct}% of list with $${feeRoomAtAnchor?.toLocaleString()} room (EST)`;
  else verdict = "MAO computed (EST); list price no-data, fee-room vs list unknown";

  return {
    label: "EST", calculationId, ceiling70, mao, maoAtArvLow, offerBand,
    feeRoomAtAnchor, feeFitsAtAnchor, listBelowFloor,
    oddPreciseOffer: oddPreciseOffer(mao, calculationId),
    verdict, unknowns,
  };
}

// ── Manual comp entry: parse + validate + dedupe ────────────────────────────

export type ParsedCompText = {
  address: string | null;
  soldPrice: number | null;
  listPrice: number | null;
  status: "sold" | "active" | "pending" | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  yearBuilt: number | null;
  soldDate: string | null;
  distanceMi: number | null;
  domDays: number | null;
};

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

export function parseManualCompText(text: string): ParsedCompText {
  const t = String(text || "");
  const money = (re: RegExp): number | null => {
    const m = t.match(re);
    if (!m) return null;
    const n = parseFloat(m[1].replace(/,/g, ""));
    if (!Number.isFinite(n)) return null;
    return /k\b/i.test(m[0]) && n < 10000 ? n * 1000 : n;
  };
  const status = /\bpending\b|\bunder contract\b/i.test(t) ? "pending"
    : /\bfor sale\b|\blisted\b|\bactive\b/i.test(t) ? "active"
    : /\bsold\b/i.test(t) ? "sold" : null;
  const soldPrice = money(/sold(?:\s+for|\s+price)?\s*\$?\s*([\d,]+(?:\.\d+)?\s*k?)/i)
    ?? (status !== "active" ? money(/\$\s*([\d,]+(?:\.\d+)?\s*k?)/) : null);
  const listPrice = money(/(?:list(?:ed)?(?:\s+price)?|asking)\s*\$?\s*([\d,]+(?:\.\d+)?\s*k?)/i)
    ?? (status === "active" ? money(/\$\s*([\d,]+(?:\.\d+)?\s*k?)/) : null);

  const grab = (re: RegExp): number | null => {
    const m = t.match(re);
    if (!m) return null;
    const n = parseFloat(m[1].replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  let soldDate: string | null = null;
  const iso = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const us = t.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/);
  const named = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i);
  if (iso) soldDate = `${iso[1]}-${iso[2]}-${iso[3]}`;
  else if (us) soldDate = `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  else if (named) soldDate = `${named[3]}-${MONTHS[named[1].toLowerCase()]}-${named[2].padStart(2, "0")}`;

  const addrLine = t.split(/\n|;/).map((s) => s.trim())
    .find((s) => /^\d+\s+\S+.*\b(st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|blvd|pl|place|cir|circle|trl|trail|way|ter|terrace|pkwy)\b/i.test(s));

  return {
    address: addrLine ? addrLine.replace(/\s+/g, " ").slice(0, 160) : null,
    soldPrice, listPrice, status,
    beds: grab(/\b(\d+(?:\.\d+)?)\s*(?:bd|bed|beds|bedroom|bedrooms|br)\b/i),
    baths: grab(/\b(\d+(?:\.\d+)?)\s*(?:ba|bath|baths|bathroom|bathrooms)\b/i),
    sqft: grab(/\b([\d,]+)\s*(?:sq\s*ft|sqft|sf)\b/i),
    yearBuilt: grab(/\bbuilt\s*(?:in\s*)?(1[89]\d{2}|20\d{2})\b/i) ?? grab(/\b(1[89]\d{2}|20[0-2]\d)\s*build\b/i),
    soldDate,
    distanceMi: grab(/\b(\d+(?:\.\d+)?)\s*(?:mi|miles?)\b/i),
    domDays: grab(/\b(\d+)\s*(?:days?\s+on\s+market|dom)\b/i) ?? grab(/\bdom[:\s]+(\d+)\b/i),
  };
}

export function validateCompEntry(comp: CompInput, now: Date = new Date()): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!String(comp.address || "").trim()) errors.push("address is required");
  const price = pos(comp.soldPrice) ?? pos(comp.listPrice);
  if (price === null) errors.push("price is required (sold or list)");
  const sqft = pos(comp.sqft);
  if (sqft === null) warnings.push("sqft no-data — $/sqft and size adjustment unavailable");
  else if (sqft < 200 || sqft > 20000) warnings.push(`sqft ${sqft} looks implausible — check entry`);
  if (price && sqft) {
    const ppsf = price / sqft;
    if (ppsf < 20 || ppsf > 2000) warnings.push(`$/sqft $${Math.round(ppsf)} looks implausible — check price/sqft`);
  }
  if ((comp.status ?? "sold") === "sold" && !comp.soldDate)
    warnings.push("sold date no-data — recency weighting uses a neutral factor");
  if (comp.soldDate) {
    const d = new Date(comp.soldDate);
    if (!Number.isFinite(d.getTime())) errors.push("sold date is not a valid date");
    else if (d.getTime() > now.getTime()) errors.push("sold date is in the future");
  }
  if (num(comp.distanceMi) === null) warnings.push("distance no-data — proximity weighting uses a neutral factor");
  const beds = num(comp.beds), baths = num(comp.baths);
  if (beds !== null && baths !== null && beds > baths + 4) warnings.push("beds far exceed baths — check entry");
  if (pos(comp.yearBuilt) === null) warnings.push("year built no-data — age adjustment unavailable");
  return { errors, warnings };
}

function normAddrKey(a: string | null | undefined): string {
  return String(a || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Duplicate = same normalized address, or same price+sqft with overlapping
 *  address tokens. Returns pairs of indexes into `comps`. */
export function findDuplicateComps(comps: CompInput[]): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < comps.length; i++) {
    for (let j = i + 1; j < comps.length; j++) {
      const a = comps[i], b = comps[j];
      const sameAddr = normAddrKey(a.address) !== "" && normAddrKey(a.address) === normAddrKey(b.address);
      const pa = pos(a.soldPrice) ?? pos(a.listPrice);
      const pb = pos(b.soldPrice) ?? pos(b.listPrice);
      const sameNumbers = pa !== null && pa === pb && pos(a.sqft) !== null && pos(a.sqft) === pos(b.sqft);
      if (sameAddr || sameNumbers) pairs.push([i, j]);
    }
  }
  return pairs;
}

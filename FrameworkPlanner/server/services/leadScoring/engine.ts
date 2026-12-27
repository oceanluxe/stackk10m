// RELAS (Real Estate Lead Assessment System) scoring engine.
// Slice 1 wiring, Dec 12, 2026. RELAS score = sum of the 10
// ownership/distress factors, capped at 100. Motivation feeds urgency
// only; phone/email are contactPoints, reported separately. This matches
// the tested prototype and stops feeding stored relasScore back in as
// "motivation". Unknown factors are null and contribute nothing.
// Confidence = known factors / 10.
// Dec 27 2026: DOM/equity/stacking signal points + contactability are
// reported beside the core score (shared/relas-signals.ts).
import {
  staleListingSignal, equitySignal, stackingSignal, contactabilitySignal,
  type Contactability, type EquitySignal, type StaleListingSignal,
} from "../../../shared/relas-signals.js";
export type { Contactability, EquitySignal, StaleListingSignal };


export type LeadScoringWeights = {
  motivationScale: number; absentee: number; outOfState: number;
  yearsOwned10Plus: number; yearsOwned5Plus: number; yearsOwned2Plus: number;
  probate: number; preForeclosure: number; taxDelinquent: number;
  vacancy: number; highEquity: number; codeViolations: number;
  distressedSale: number; hasPhone: number; hasEmail: number;
};

export const LEAD_SCORING_WEIGHTS: LeadScoringWeights = {
  motivationScale: 0.45, absentee: 30,
  outOfState: 10, // proposed extension, Dec 12 2026
  yearsOwned10Plus: 25, yearsOwned5Plus: 15, yearsOwned2Plus: 5,
  probate: 15, preForeclosure: 20, taxDelinquent: 15, vacancy: 10,
  highEquity: 15, codeViolations: 10, distressedSale: 10, // proposed
  hasPhone: 5, hasEmail: 5,
};

/** @deprecated Confidence is now known-factors/10. */
export type LeadScoringConfidenceWeights = {
  motivationScore: number; absentee: number; yearsOwned: number;
  distress: number; contact: number;
};
/** @deprecated See above. */
export const LEAD_SCORING_CONFIDENCE_WEIGHTS: LeadScoringConfidenceWeights = {
  motivationScore: 0.35, absentee: 0.2, yearsOwned: 0.2, distress: 0.15, contact: 0.1,
};

export type LeadScoringDistressSignals = {
  probate?: boolean | null; preForeclosure?: boolean | null;
  taxDelinquent?: boolean | null; vacancy?: boolean | null;
  highEquity?: boolean | null; codeViolations?: boolean | null;
  distressedSale?: boolean | null;
};

export type LeadScoringInput = {
  motivationScore?: number | null;
  isAbsentee?: boolean | null;
  isOutOfState?: boolean | null;
  yearsOwned?: number | null;
  distress?: LeadScoringDistressSignals | null;
  tags?: string[] | null;
  hasPhone?: boolean | null;
  hasEmail?: boolean | null;
  nextTouchAt?: Date | string | null;
  // Bonus-signal inputs (Dec 27 2026): reported beside the core score.
  domDays?: number | null;
  priceCutCount?: number | null;
  photoCount?: number | null;
  isFsbo?: boolean | null;
  relistedAfterFallThrough?: boolean | null;
  equityPercent?: number | null;
  ltvPercent?: number | null;
  estimatedValue?: number | null;
  mortgageBalance?: number | null;
  bestPhoneConfidence?: number | null;
  bestEmailConfidence?: number | null;
  suppressed?: boolean | null;
};

export type LeadScoringReason = { key: string; label: string; points: number };
export type LeadScoringFactor = {
  key: string; label: string; weight: number; value: unknown;
  points: number; confidenceWeight: number; urgencyPoints: number;
};
export type LeadScoringResult = {
  score: number; confidence: number; urgency: number;
  contactPoints: number; factorsKnown: number; factorsTotal: number;
  reasons: LeadScoringReason[]; factorsJson: LeadScoringFactor[];
  /** DOM/equity/stacking bonus points (cap 25), beside the core score. */
  signalPoints: number;
  /** clamp(core score + signalPoints) — ranking score; core stays comparable. */
  effectiveScore: number;
  signalReasons: LeadScoringReason[];
  staleListing: StaleListingSignal;
  equity: EquitySignal;
  contactability: Contactability;
};
export type ComputeLeadScoreOptions = {
  now?: Date; weights?: Partial<LeadScoringWeights>;
  /** @deprecated Ignored. */ confidenceWeights?: Partial<LeadScoringConfidenceWeights>;
};

export const RELAS_FACTORS_TOTAL = 10;
const RELAS_KEYS = new Set([
  "absentee_owner", "out_of_state_owner", "years_owned", "vacancy",
  "tax_delinquent", "pre_foreclosure", "high_equity", "code_violations",
  "probate", "distressed_sale",
]);

function clamp(n: number, min: number, max: number) {
  return n < min ? min : n > max ? max : n;
}
function boolOrNull(v: boolean | null | undefined): boolean | null {
  return v === null || v === undefined ? null : !!v;
}
function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean);
}
// Tags only prove a factor TRUE; absence is "no data", never false.
function distressFromTags(tags: string[]): Record<keyof LeadScoringDistressSignals, boolean | null> {
  const has = (...phrases: string[]) =>
    tags.some((t) => phrases.some((p) => t === p || t.includes(p))) ? true : null;
  return {
    probate: has("probate"),
    preForeclosure: has("pre-foreclosure", "preforeclosure", "foreclosure", "lis pendens", "notice of default"),
    taxDelinquent: has("tax delinquent", "tax-delinquent", "tax lien", "delinquent tax"),
    vacancy: has("vacant", "vacancy", "abandoned"),
    highEquity: has("high equity", "high-equity", "free and clear", "free-and-clear"),
    codeViolations: has("code violation", "code-violation", "condemned"),
    distressedSale: has("distressed sale", "distressed-sale", "short sale", "bank owned", "bank-owned"),
  };
}

export function computeLeadScore(input: LeadScoringInput, options: ComputeLeadScoreOptions = {}): LeadScoringResult {
  const now = options.now ?? new Date();
  const weights = { ...LEAD_SCORING_WEIGHTS, ...(options.weights || {}) };
  const fromTags = distressFromTags(normalizeTags(input.tags));
  const distress: Record<keyof LeadScoringDistressSignals, boolean | null> = {
    probate: boolOrNull(input.distress?.probate) ?? fromTags.probate,
    preForeclosure: boolOrNull(input.distress?.preForeclosure) ?? fromTags.preForeclosure,
    taxDelinquent: boolOrNull(input.distress?.taxDelinquent) ?? fromTags.taxDelinquent,
    vacancy: boolOrNull(input.distress?.vacancy) ?? fromTags.vacancy,
    highEquity: boolOrNull(input.distress?.highEquity) ?? fromTags.highEquity,
    codeViolations: boolOrNull(input.distress?.codeViolations) ?? fromTags.codeViolations,
    distressedSale: boolOrNull(input.distress?.distressedSale) ?? fromTags.distressedSale,
  };
  const motivationScore = typeof input.motivationScore === "number" && Number.isFinite(input.motivationScore)
    ? clamp(input.motivationScore, 0, 100) : null;
  const yearsOwned = typeof input.yearsOwned === "number" && Number.isFinite(input.yearsOwned)
    ? clamp(input.yearsOwned, 0, 1000) : null;
  const hasPhone = boolOrNull(input.hasPhone);
  const hasEmail = boolOrNull(input.hasEmail);
  const nextTouchAt = input.nextTouchAt instanceof Date
    ? (Number.isFinite(input.nextTouchAt.getTime()) ? input.nextTouchAt : null)
    : typeof input.nextTouchAt === "string" && Number.isFinite(new Date(input.nextTouchAt).getTime())
      ? new Date(input.nextTouchAt) : null;

  const factors: LeadScoringFactor[] = [];
  let score = 0, urgency = 0, factorsKnown = 0;

  if (motivationScore !== null) {
    const urgencyPoints = motivationScore >= 80 ? 40 : motivationScore >= 60 ? 25 : motivationScore >= 40 ? 10 : 0;
    urgency += urgencyPoints;
    factors.push({ key: "motivation_score", label: "Motivation score", weight: weights.motivationScale, value: motivationScore, points: 0, confidenceWeight: 0, urgencyPoints });
  }

  const addFactor = (key: string, label: string, value: boolean | null, weight: number, urg: number) => {
    if (value === null) return;
    factorsKnown += 1;
    const points = value ? weight : 0;
    score += points;
    if (value) urgency += urg;
    factors.push({ key, label, weight, value, points, confidenceWeight: 1 / RELAS_FACTORS_TOTAL, urgencyPoints: value ? urg : 0 });
  };

  addFactor("absentee_owner", "Absentee owner", boolOrNull(input.isAbsentee), weights.absentee, 10);
  addFactor("out_of_state_owner", "Out-of-state owner", boolOrNull(input.isOutOfState), weights.outOfState, 5);

  if (yearsOwned !== null) {
    factorsKnown += 1;
    const points = yearsOwned >= 10 ? weights.yearsOwned10Plus
      : yearsOwned >= 5 ? weights.yearsOwned5Plus
      : yearsOwned >= 2 ? weights.yearsOwned2Plus : 0;
    score += points;
    const urgencyPoints = yearsOwned >= 10 ? 10 : 0;
    urgency += urgencyPoints;
    factors.push({
      key: "years_owned",
      label: points > 0 ? `Long ownership (${Math.floor(yearsOwned)} yrs)` : "Years owned",
      weight: points, value: yearsOwned, points,
      confidenceWeight: 1 / RELAS_FACTORS_TOTAL, urgencyPoints,
    });
  }

  addFactor("vacancy", "Vacant", distress.vacancy, weights.vacancy, 15);
  addFactor("tax_delinquent", "Tax delinquent", distress.taxDelinquent, weights.taxDelinquent, 15);
  addFactor("pre_foreclosure", "Pre-foreclosure", distress.preForeclosure, weights.preForeclosure, 30);
  addFactor("high_equity", "High equity", distress.highEquity, weights.highEquity, 5);
  addFactor("code_violations", "Code violations", distress.codeViolations, weights.codeViolations, 10);
  addFactor("probate", "Probate", distress.probate, weights.probate, 20);
  addFactor("distressed_sale", "Distressed sale", distress.distressedSale, weights.distressedSale, 15);

  let contactPoints = 0;
  if (hasPhone !== null) {
    const points = hasPhone ? weights.hasPhone : 0;
    contactPoints += points;
    factors.push({ key: "has_phone", label: "Has phone", weight: weights.hasPhone, value: hasPhone, points, confidenceWeight: 0, urgencyPoints: 0 });
  }
  if (hasEmail !== null) {
    const points = hasEmail ? weights.hasEmail : 0;
    contactPoints += points;
    factors.push({ key: "has_email", label: "Has email", weight: weights.hasEmail, value: hasEmail, points, confidenceWeight: 0, urgencyPoints: 0 });
  }

  if (nextTouchAt) {
    const deltaHours = (nextTouchAt.getTime() - now.getTime()) / 36e5;
    const urgencyPoints = deltaHours <= 0 ? 40 : deltaHours <= 24 ? 25 : deltaHours <= 72 ? 15 : 0;
    urgency += urgencyPoints;
    factors.push({ key: "next_touch_at", label: "Next touch time", weight: 0, value: nextTouchAt.toISOString(), points: 0, confidenceWeight: 0, urgencyPoints });
  }

  // Bonus signals: stale DOM tiers + equity room + stacking. Core score and
  // confidence (known/10) are unchanged so historical scores stay comparable.
  const stale = staleListingSignal({
    domDays: input.domDays, priceCutCount: input.priceCutCount,
    photoCount: input.photoCount, isFsbo: input.isFsbo,
    relistedAfterFallThrough: input.relistedAfterFallThrough,
  });
  const equity = equitySignal({
    equityPercent: input.equityPercent, ltvPercent: input.ltvPercent,
    estimatedValue: input.estimatedValue, mortgageBalance: input.mortgageBalance,
  });
  const stacking = stackingSignal({
    absentee: boolOrNull(input.isAbsentee),
    vacant: distress.vacancy, probate: distress.probate,
    pre_foreclosure: distress.preForeclosure, tax_delinquent: distress.taxDelinquent,
    code_violations: distress.codeViolations, distressed_sale: distress.distressedSale,
    stale_listing: stale.tier !== null && stale.tier.startsWith("stale") ? true : null,
    equity_room: equity.canAcceptLowCash,
  });
  const signalReasons: LeadScoringReason[] = [...stale.reasons, ...equity.reasons, ...stacking.reasons];
  const signalPoints = Math.min(25, stale.points + equity.points + stacking.points);
  urgency += stale.urgencyPoints;
  // Signal reasons stay out of factorsJson (core-factor audit list);
  // callers that persist snapshots append signalReasons explicitly.
  const contactability = contactabilitySignal({
    hasPhone, hasEmail,
    bestPhoneConfidence: input.bestPhoneConfidence,
    bestEmailConfidence: input.bestEmailConfidence,
    suppressed: input.suppressed,
  });

  const reasons = factors
    .filter((f) => f.points > 0 && RELAS_KEYS.has(f.key))
    .map((f) => ({ key: f.key, label: f.label, points: f.points }))
    .sort((a, b) => (b.points - a.points) || a.key.localeCompare(b.key));

  const coreScore = Math.round(clamp(score, 0, 100));
  return {
    score: coreScore,
    confidence: Math.round((factorsKnown / RELAS_FACTORS_TOTAL) * 100) / 100,
    urgency: Math.round(clamp(urgency, 0, 100)),
    contactPoints, factorsKnown, factorsTotal: RELAS_FACTORS_TOTAL,
    reasons, factorsJson: factors,
    signalPoints,
    effectiveScore: Math.round(clamp(coreScore + signalPoints, 0, 100)),
    signalReasons, staleListing: stale, equity, contactability,
  };
}

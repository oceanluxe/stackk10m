// RELAS bonus signals (Team C/D, Dec 27 2026): stale-listing DOM tiers,
// equity tiers, distress stacking, and contactability.
//
// These sit BESIDE the core 10-factor RELAS score (engine.ts) so existing
// scores/confidence stay comparable: signal points are reported separately
// and `effectiveScore = clamp(core + signals)`. Unknown = no-data: a signal
// with no input contributes 0 points and says so, never a guessed tier.
//
// Sources for the tiers (hypotheses to test, not proven lifts):
//  - DOM 60/90/100/180, price cuts, 0–1 photos, FSBO 100+ (Video 2)
//  - Equity >=30–40% = seller can accept low cash; stacking vacant /
//    inherited / pre-foreclosure flags on a listing (Video 4)

export type SignalReason = { key: string; label: string; points: number };

export type StaleListingSignal = {
  /** Null = DOM no-data (signal unknown, not "fresh"). */
  tier: "fresh" | "aging" | "stale_60" | "stale_90" | "stale_100" | "stale_180" | null;
  points: number;
  urgencyPoints: number;
  reasons: SignalReason[];
  /** Next DOM milestone worth a follow-up task; null if past the last one. */
  nextMilestoneDays: number | null;
  unknowns: string[];
};

export const DOM_MILESTONES = [60, 90, 100, 180] as const;

export function staleListingSignal(input: {
  domDays?: number | null;
  priceCutCount?: number | null;
  photoCount?: number | null;
  isFsbo?: boolean | null;
  relistedAfterFallThrough?: boolean | null;
}): StaleListingSignal {
  const dom = typeof input.domDays === "number" && Number.isFinite(input.domDays) && input.domDays >= 0
    ? input.domDays : null;
  if (dom === null) {
    return { tier: null, points: 0, urgencyPoints: 0, reasons: [], nextMilestoneDays: null, unknowns: ["days on market (no-data)"] };
  }
  const reasons: SignalReason[] = [];
  let tier: StaleListingSignal["tier"];
  let points: number;
  let urgency = 0;
  if (dom >= 180) { tier = "stale_180"; points = 14; urgency = 20; }
  else if (dom >= 100) { tier = "stale_100"; points = 11; urgency = 15; }
  else if (dom >= 90) { tier = "stale_90"; points = 9; urgency = 12; }
  else if (dom >= 60) { tier = "stale_60"; points = 6; urgency = 8; }
  else if (dom >= 30) { tier = "aging"; points = 2; }
  else { tier = "fresh"; points = 0; }
  if (points > 0) reasons.push({ key: "stale_listing", label: `Stale listing (${Math.floor(dom)} DOM)`, points });

  const cuts = typeof input.priceCutCount === "number" && Number.isFinite(input.priceCutCount)
    ? Math.max(0, Math.floor(input.priceCutCount)) : null;
  if (cuts !== null && cuts > 0) {
    const p = Math.min(6, cuts * 2);
    points += p;
    urgency += Math.min(10, cuts * 3);
    reasons.push({ key: "price_cuts", label: `${cuts} price cut${cuts === 1 ? "" : "s"}`, points: p });
  }
  const photos = typeof input.photoCount === "number" && Number.isFinite(input.photoCount)
    ? input.photoCount : null;
  if (photos !== null && photos <= 1 && dom >= 30) {
    points += 3;
    reasons.push({ key: "no_photos", label: "Listing has 0–1 photos", points: 3 });
  }
  if (input.isFsbo === true && dom >= 100) {
    points += 3;
    reasons.push({ key: "fsbo_stale", label: "FSBO 100+ DOM", points: 3 });
  }
  if (input.relistedAfterFallThrough === true) {
    points += 3;
    urgency += 10;
    reasons.push({ key: "relisted", label: "Relisted after fall-through", points: 3 });
  }
  const capped = Math.min(18, points);
  const nextMilestoneDays = DOM_MILESTONES.find((m) => dom < m) ?? null;
  return { tier, points: capped, urgencyPoints: urgency, reasons, nextMilestoneDays, unknowns: [] };
}

export type EquitySignal = {
  equityPct: number | null;
  /** EST dollars of equity when value+equity% are both known. */
  equityDollarsEst: number | null;
  tier: "free_and_clear" | "high" | "can_accept_low_cash" | "thin" | "too_thin" | null;
  /** Signal points only where the core high-equity factor does not already
   *  pay (>=50%): avoids double-counting the same fact. */
  points: number;
  canAcceptLowCash: boolean | null;
  reasons: SignalReason[];
  warnings: string[];
  unknowns: string[];
};

export function equitySignal(input: {
  equityPercent?: number | null;
  ltvPercent?: number | null;
  estimatedValue?: number | null;
  mortgageBalance?: number | null;
}): EquitySignal {
  let equityPct: number | null = null;
  if (typeof input.equityPercent === "number" && Number.isFinite(input.equityPercent)) equityPct = input.equityPercent;
  else if (typeof input.ltvPercent === "number" && Number.isFinite(input.ltvPercent)) equityPct = 100 - input.ltvPercent;
  else if (typeof input.estimatedValue === "number" && input.estimatedValue > 0
    && typeof input.mortgageBalance === "number" && Number.isFinite(input.mortgageBalance)) {
    equityPct = ((input.estimatedValue - input.mortgageBalance) / input.estimatedValue) * 100;
  }
  if (equityPct === null) {
    return {
      equityPct: null, equityDollarsEst: null, tier: null, points: 0,
      canAcceptLowCash: null, reasons: [], warnings: [],
      unknowns: ["equity % (no-data — no mortgage/equity field in system)"],
    };
  }
  equityPct = Math.round(equityPct * 10) / 10;
  const value = typeof input.estimatedValue === "number" && input.estimatedValue > 0 ? input.estimatedValue : null;
  const equityDollarsEst = value !== null ? Math.round(value * (equityPct / 100)) : null;
  const reasons: SignalReason[] = [];
  const warnings: string[] = [];
  let tier: EquitySignal["tier"];
  let points = 0;
  if (equityPct >= 95) tier = "free_and_clear";
  else if (equityPct >= 50) tier = "high";
  else if (equityPct >= 30) {
    tier = "can_accept_low_cash";
    points = equityPct >= 40 ? 6 : 4;
    reasons.push({ key: "equity_room", label: `Equity ${equityPct}% — can accept low cash (EST)`, points });
  } else if (equityPct >= 20) {
    tier = "thin";
    points = 1;
    reasons.push({ key: "equity_room", label: `Equity ${equityPct}% — thin (EST)`, points });
    warnings.push("equity 20–30%: low-cash offer may not clear the mortgage (EST)");
  } else {
    tier = "too_thin";
    warnings.push(`equity ${equityPct}%: seller likely cannot accept a deep-discount cash offer (EST)`);
  }
  return {
    equityPct, equityDollarsEst, tier, points,
    canAcceptLowCash: equityPct >= 30, reasons, warnings, unknowns: [],
  };
}

export type StackingSignal = {
  stackCount: number;
  stackedFlags: string[];
  points: number;
  reasons: SignalReason[];
};

/** List stacking (Video 4): multiple distress flags on one record. Points
 *  are for the COMBINATION only — each flag already scores on its own. */
export function stackingSignal(flags: Record<string, boolean | null | undefined>): StackingSignal {
  const stackedFlags = Object.entries(flags).filter(([, v]) => v === true).map(([k]) => k);
  const n = stackedFlags.length;
  const points = n >= 4 ? 6 : n === 3 ? 4 : n === 2 ? 2 : 0;
  return {
    stackCount: n, stackedFlags, points,
    reasons: points ? [{ key: "stacked_distress", label: `${n} stacked signals (${stackedFlags.join(", ")})`, points }] : [],
  };
}

export type Contactability = {
  /** 0..100 heuristic; null = no contact data at all (no-data). */
  score: number | null;
  tier: "blocked" | "strong" | "reachable" | "weak" | "none" | "no_data";
  reasons: string[];
};

/** RELAS contactability: presence alone is weak evidence — a scored,
 *  corroborated, unsuppressed contact is what makes a lead workable.
 *  Suppression always wins: blocked regardless of score. */
export function contactabilitySignal(input: {
  hasPhone?: boolean | null;
  hasEmail?: boolean | null;
  bestPhoneConfidence?: number | null; // 0..100 from skip-trace scoring
  bestEmailConfidence?: number | null;
  suppressed?: boolean | null;
}): Contactability {
  if (input.suppressed === true) {
    return { score: 0, tier: "blocked", reasons: ["suppressed / do-not-contact — do not outreach"] };
  }
  const hasPhone = input.hasPhone ?? null;
  const hasEmail = input.hasEmail ?? null;
  if (hasPhone === null && hasEmail === null
    && input.bestPhoneConfidence == null && input.bestEmailConfidence == null) {
    return { score: null, tier: "no_data", reasons: ["contact data no-data"] };
  }
  const reasons: string[] = [];
  let score = 0;
  if (hasPhone) {
    const conf = typeof input.bestPhoneConfidence === "number" ? input.bestPhoneConfidence : null;
    score += conf !== null ? Math.round(conf * 0.7) : 35;
    reasons.push(conf !== null ? `phone confidence ${conf}/100 (EST)` : "phone present, unscored");
  }
  if (hasEmail) {
    const conf = typeof input.bestEmailConfidence === "number" ? input.bestEmailConfidence : null;
    score += conf !== null ? Math.round(conf * 0.3) : 15;
    reasons.push(conf !== null ? `email confidence ${conf}/100 (EST)` : "email present, unscored");
  }
  score = Math.min(100, score);
  const tier = score >= 70 ? "strong" : score >= 40 ? "reachable" : score > 0 ? "weak" : "none";
  if (tier === "none") reasons.push("no phone or email on record");
  return { score, tier, reasons };
}

// RELAS input derivation — Slice 1, Dec 12, 2026.
//
// Derives scoring inputs from a lead/opportunity record. Unknown = null
// ("no data"), never invented. The current schema has no mailing-address,
// last-sale-date, or owner-type columns, so those inputs only populate
// when a record actually carries them (import payload, future OCPA
// lookup fields, or explicit structured fields). Existing fields used:
// ownerOccupied, occupancy, tags, ownerPhone/ownerEmail, ownerName
// (municipal detection). properties.soldDate is deliberately NOT used
// as last-sale/acquisition date — in this CRM it records the subject
// property's sale, so treating it as owner acquisition would invent
// years-owned.

import { computeLeadScore, type LeadScoringInput, type LeadScoringResult } from "./engine.js";

export type RelasRecord = Record<string, unknown>;

export type RelasDerivation = {
  input: LeadScoringInput;
  excluded: string | null;
};

export type RelasScoreResult = {
  /** Null when excluded or when zero factors are known. */
  score: number | null;
  /** Core + DOM/equity/stacking signals; null under the same conditions. */
  effectiveScore: number | null;
  signalPoints: number;
  signalReasons: LeadScoringResult["signalReasons"];
  contactability: LeadScoringResult["contactability"];
  staleListing: LeadScoringResult["staleListing"];
  equity: LeadScoringResult["equity"];
  confidence: number;
  urgency: number;
  contactPoints: number;
  factorsKnown: number;
  factorsTotal: number;
  reasons: LeadScoringResult["reasons"];
  factorsJson: LeadScoringResult["factorsJson"];
  excluded: string | null;
};

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}
function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}
function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() && Number.isFinite(Number(v))) return Number(v);
  return null;
}
function firstStr(r: RelasRecord, keys: string[]): string | null {
  for (const k of keys) { const v = str(r[k]); if (v) return v; }
  return null;
}
// Compare street lines only, so "1022 S Lee Ave" vs
// "1022 S Lee Ave, Orlando, FL 32805" is the same address.
function normStreet(a: string): string {
  return a.split(",")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
}
function stateFromAddress(a: string | null): string | null {
  if (!a) return null;
  const m = a.match(/,\s*([A-Za-z]{2})\s+\d{5}(?:-\d{4})?\s*$/);
  return m ? m[1].toUpperCase() : null;
}

const MUNICIPAL_OWNER_RE =
  /^(city|county|town|village|state) of\b|^united states\b|\bhousing authority\b|\bschool district\b|\bboard of education\b/i;

export function deriveRelasInput(record: RelasRecord, now: Date = new Date()): RelasDerivation {
  const raw = record || {};
  // Signal fields (DOM, equity, photo count…) have no dedicated columns yet;
  // imports/enrichment carry them in customFields. Top-level fields win.
  const cf = raw.customFields && typeof raw.customFields === "object" && !Array.isArray(raw.customFields)
    ? (raw.customFields as RelasRecord) : {};
  const r: RelasRecord = { ...cf, ...raw };

  const ownerType = firstStr(r, ["ownerType", "owner_type"])?.toLowerCase() ?? null;
  const ownerName = firstStr(r, ["ownerName", "owner_name", "owner"]);
  const excluded =
    ownerType === "municipal" || ownerType === "government" ||
    (ownerName !== null && MUNICIPAL_OWNER_RE.test(ownerName))
      ? "municipal owner — dead deal, do not score for outreach"
      : null;

  const propertyAddress = firstStr(r, ["propertyAddress", "address"]);
  const mailingAddress = firstStr(r, ["mailingAddress", "ownerMailingAddress", "mailing_address", "ownerAddress"]);
  const propertyState = (firstStr(r, ["propertyState", "state"]) ?? stateFromAddress(propertyAddress))?.toUpperCase() ?? null;
  const mailingState = (firstStr(r, ["mailingState", "ownerMailingState", "ownerState", "mailing_state"]) ?? stateFromAddress(mailingAddress))?.toUpperCase() ?? null;

  const occupancy = firstStr(r, ["occupancy"])?.toLowerCase() ?? null;
  const ownerOccupied = bool(r.ownerOccupied) ?? bool(r.owner_occupied);

  let isAbsentee: boolean | null = null;
  if (mailingAddress && propertyAddress) {
    isAbsentee = normStreet(mailingAddress) !== normStreet(propertyAddress);
  } else if (ownerOccupied !== null) {
    isAbsentee = !ownerOccupied;
  } else if (occupancy && occupancy.includes("absentee")) {
    isAbsentee = true;
  } else if (occupancy && occupancy.includes("owner")) {
    isAbsentee = false;
  }

  const isOutOfState = mailingState && propertyState ? mailingState !== propertyState : null;

  let yearsOwned = num(r.yearsOwned) ?? num(r.years_owned);
  if (yearsOwned === null) {
    const saleRaw = r.lastSaleDate ?? r.last_sale_date ?? r.acquisitionDate ?? r.purchaseDate ?? r.ownerSince;
    const sale = saleRaw instanceof Date ? saleRaw
      : typeof saleRaw === "string" && saleRaw.trim() ? new Date(saleRaw) : null;
    if (sale && Number.isFinite(sale.getTime()) && sale.getTime() <= now.getTime()) {
      yearsOwned = Math.floor((now.getTime() - sale.getTime()) / (365.25 * 864e5));
    }
  }

  const vacancy = bool(r.vacancy) ?? bool(r.isVacant) ?? bool(r.vacant)
    ?? (occupancy && (occupancy.includes("vacant") || occupancy.includes("vacancy")) ? true : null);

  // High equity only from an explicit flag or an explicit equity/LTV
  // number. Threshold: >=50% equity (or <=50% LTV). No mortgage data in
  // schema today, so this is normally null.
  let highEquity = bool(r.highEquity) ?? bool(r.high_equity);
  if (highEquity === null) {
    const equityPct = num(r.equityPercent) ?? num(r.equity_percent) ?? num(r.equityPct);
    const ltv = num(r.ltv) ?? num(r.loanToValue);
    if (equityPct !== null) highEquity = equityPct >= 50;
    else if (ltv !== null) highEquity = ltv <= 50;
  }

  const hasContact = (keys: string[]): boolean | null => {
    for (const k of keys) {
      if (k in r) return Boolean(str(r[k]));
    }
    return null;
  };

  const tags = Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === "string") : null;
  // Tags prove a distress factor true; absence is no-data (engine also
  // applies this, derive does it so the derived input is complete).
  const tagHas = (...phrases: string[]) =>
    tags?.some((t) => phrases.some((ph) => t.toLowerCase().includes(ph))) ? true : null;

  return {
    excluded,
    input: {
      // Never feed stored relasScore back in as motivation.
      motivationScore: num(r.motivationScore),
      isAbsentee,
      isOutOfState,
      yearsOwned,
      distress: {
        probate: bool(r.probate) ?? tagHas("probate"),
        preForeclosure: bool(r.preForeclosure) ?? bool(r.pre_foreclosure) ?? bool(r.foreclosure) ?? tagHas("foreclosure", "lis pendens"),
        taxDelinquent: bool(r.taxDelinquent) ?? bool(r.tax_delinquent) ?? tagHas("tax delinquent", "tax lien"),
        vacancy,
        highEquity,
        codeViolations: bool(r.codeViolations) ?? bool(r.code_violations) ?? tagHas("code violation", "condemned"),
        distressedSale: bool(r.distressedSale) ?? bool(r.distressed_sale) ?? tagHas("distressed sale", "short sale", "bank owned"),
      },
      tags,
      hasPhone: hasContact(["ownerPhone", "phone", "owner_phone"]),
      hasEmail: hasContact(["ownerEmail", "email", "owner_email"]),
      nextTouchAt: (r.nextTouchAt as any) ?? (r.nextFollowUpAt as any) ?? (r.nextActionAt as any) ?? null,
      domDays: num(r.domDays) ?? num(r.daysOnMarket) ?? num(r.dom) ?? num(r.listingDomDays),
      priceCutCount: num(r.priceCutCount) ?? num(r.priceCuts),
      photoCount: num(r.photoCount) ?? num(r.photos),
      isFsbo: bool(r.isFsbo) ?? bool(r.fsbo)
        ?? (firstStr(r, ["leadType", "source"])?.toLowerCase().includes("fsbo") ? true : null),
      relistedAfterFallThrough: bool(r.relistedAfterFallThrough) ?? bool(r.relisted),
      equityPercent: num(r.equityPercent) ?? num(r.equity_percent) ?? num(r.equityPct),
      ltvPercent: num(r.ltv) ?? num(r.loanToValue),
      estimatedValue: num(r.estimatedValue) ?? num(r.arv) ?? num(r.askingPrice) ?? num(r.price),
      mortgageBalance: num(r.mortgageBalance) ?? num(r.loanBalance),
      bestPhoneConfidence: num(r.bestPhoneConfidence) ?? num(r.phoneConfidence),
      bestEmailConfidence: num(r.bestEmailConfidence) ?? num(r.emailConfidence),
      suppressed: (bool(r.doNotCall) || bool(r.doNotText) || bool(r.doNotEmail)
        || bool(r.suppressed)) ? true : null,
    },
  };
}

export function computeRelas(record: RelasRecord, now: Date = new Date()): RelasScoreResult {
  const { input, excluded } = deriveRelasInput(record, now);
  const r = computeLeadScore(input, { now });
  return {
    score: excluded || (r.factorsKnown === 0 && r.signalPoints === 0) ? null : r.score,
    effectiveScore: excluded || (r.factorsKnown === 0 && r.signalPoints === 0) ? null : r.effectiveScore,
    signalPoints: r.signalPoints,
    signalReasons: r.signalReasons,
    contactability: r.contactability,
    staleListing: r.staleListing,
    equity: r.equity,
    confidence: r.confidence,
    urgency: r.urgency,
    contactPoints: r.contactPoints,
    factorsKnown: r.factorsKnown,
    factorsTotal: r.factorsTotal,
    reasons: excluded ? [] : r.reasons,
    factorsJson: r.factorsJson,
    excluded,
  };
}

/**
 * DB patch for a record, or {} when nothing is known (preserve any
 * existing/imported score rather than overwriting it with a guess).
 * Excluded (municipal) records get score null with the reason stored.
 */
export function relasPatch(record: RelasRecord, now: Date = new Date()): Record<string, unknown> {
  const r = computeRelas(record, now);
  if (r.excluded) {
    return {
      relasScore: null,
      relasConfidence: "0.00",
      relasReasons: [{ key: "excluded", label: r.excluded, points: 0 }],
      relasScoredAt: now,
    };
  }
  if (r.factorsKnown === 0 && r.signalPoints === 0) return {};
  return {
    relasScore: r.score,
    relasConfidence: r.confidence.toFixed(2),
    // Core reasons + DOM/equity/stacking signal reasons (additive; the
    // persisted score stays the core 10-factor score for comparability).
    relasReasons: [...r.reasons, ...r.signalReasons],
    relasScoredAt: now,
  };
}

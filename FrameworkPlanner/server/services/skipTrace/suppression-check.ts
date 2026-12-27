// Suppression integration for skip-trace candidates (Team D, Dec 27 2026).
//
// Every candidate is checked against the internal suppression registry +
// legacy do-not-contact flags via outreach-safety (destination-keyed,
// fail-closed). A checker error marks the candidate suppressed-with-error:
// unknown contactability is treated as NOT contactable, never as clear.
// This is the internal registry only — the national DNC registry is a paid
// subscription and is not bundled; that limit is stated in the accuracy
// report (matching.ts).

import {
  checkPhoneContactable, checkEmailContactable,
  normalizePhoneKey, normalizeEmailKey, type QueryFn,
} from "../../outreach-safety.js";
import type { ContactCandidate } from "./matching.js";

export type SuppressionChecker = (
  candidate: ContactCandidate,
) => Promise<{ suppressed: boolean; error?: string }>;

/** Default checker backed by outreach-safety. `queryFn` is the test seam
 *  outreach-safety already exposes. */
export function outreachSuppressionChecker(queryFn?: QueryFn): SuppressionChecker {
  return async (candidate) => {
    const decision = candidate.kind === "phone"
      ? await checkPhoneContactable(candidate.value, "sms", queryFn)
      : await checkEmailContactable(candidate.value, queryFn);
    if (decision.allowed) return { suppressed: false };
    // Invalid destination is not suppression — scoring will flag it invalid.
    if (decision.code === "INVALID_DESTINATION") return { suppressed: false };
    return {
      suppressed: true,
      error: decision.code === "SUPPRESSION_CHECK_FAILED"
        ? "suppression check failed — treated as not contactable (fail closed)"
        : decision.message,
    };
  };
}

/** Mark candidates suppressed in place (returns the same array). */
export async function applySuppressionChecks(
  candidates: ContactCandidate[],
  checker: SuppressionChecker = outreachSuppressionChecker(),
): Promise<{ candidates: ContactCandidate[]; suppressedCount: number; checkErrors: string[] }> {
  let suppressedCount = 0;
  const checkErrors: string[] = [];
  for (const c of candidates) {
    try {
      const r = await checker(c);
      if (r.suppressed) {
        c.suppressed = true;
        suppressedCount += 1;
        if (r.error) checkErrors.push(`${c.kind} ${c.value}: ${r.error}`);
      } else if (c.suppressed !== true) {
        c.suppressed = false;
      }
    } catch (e: any) {
      // Fail closed even if the checker itself throws.
      c.suppressed = true;
      suppressedCount += 1;
      checkErrors.push(`${c.kind} ${c.value}: suppression check threw (${String(e?.message || e)}) — fail closed, treated as not contactable`);
    }
  }
  return { candidates, suppressedCount, checkErrors };
}

/** Synchronous batch scrub against already-loaded suppression key sets
 *  (e.g. an imported DNC/suppression list the operator owns). Keys are
 *  normalized the same way outreach-safety normalizes destinations. */
export function scrubAgainstSuppressionSets(
  candidates: ContactCandidate[],
  sets: { phoneKeys: Set<string>; emailKeys: Set<string> },
): ContactCandidate[] {
  for (const c of candidates) {
    const key = c.kind === "phone" ? normalizePhoneKey(c.value) : normalizeEmailKey(c.value);
    if (key && (c.kind === "phone" ? sets.phoneKeys.has(key) : sets.emailKeys.has(key))) {
      c.suppressed = true;
    }
  }
  return candidates;
}

export function suppressionKeySets(input: { phones?: string[]; emails?: string[] }) {
  return {
    phoneKeys: new Set((input.phones ?? []).map((p) => normalizePhoneKey(p)).filter((k): k is string => !!k)),
    emailKeys: new Set((input.emails ?? []).map((e) => normalizeEmailKey(e)).filter((k): k is string => !!k)),
  };
}

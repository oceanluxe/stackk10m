import { describe, it, expect } from "vitest";
import {
  parseName, nameVariants, nameMatchScore, addressMatchScore,
  normalizePhone, scorePhoneCandidate, scoreEmailCandidate,
  rankContactCandidates, candidatesFromOwnedData,
} from "../server/services/skipTrace/matching";
import {
  applySuppressionChecks, outreachSuppressionChecker,
  scrubAgainstSuppressionSets, suppressionKeySets,
} from "../server/services/skipTrace/suppression-check";
import { buildSearchQueries } from "../server/services/skipTrace/freeWeb";
import { mergeSkipTraceResult } from "../server/services/skipTrace/merge";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const CTX = { ownerName: "Eddie L Banks", address: "901 Columbia St", state: "FL", now: NOW };

describe("name parsing / variants / matching", () => {
  it("parses county order, comma order, and normal order to the same person", () => {
    expect(parseName("BANKS EDDIE L")).toMatchObject({ surname: "banks", given: "eddie", middleInitial: "l" });
    expect(parseName("Banks, Eddie L")).toMatchObject({ surname: "banks", given: "eddie" });
    expect(parseName("Eddie L Banks")).toMatchObject({ surname: "banks", given: "eddie" });
    expect(nameMatchScore("BANKS EDDIE L", "Eddie Banks").score).toBeGreaterThanOrEqual(0.9);
  });

  it("nickname + typo variants match; same surname different person scores low", () => {
    expect(nameMatchScore("Robert Smith", "Bob Smith").score).toBeGreaterThanOrEqual(0.85);
    expect(nameMatchScore("Eddie Banks", "Eddie Bankz").score).toBeGreaterThan(0.7);
    expect(nameMatchScore("Eddie Banks", "Mary Banks").score).toBeLessThan(0.5);
    expect(nameVariants("Robert Smith").join(" ")).toContain("Bob Smith");
    expect(nameVariants("BANKS EDDIE L").join(" ")).toContain("Eddie Banks");
  });

  it("entities match on distinctive tokens, not on LLC/Trust filler", () => {
    expect(parseName("Sunset Holdings LLC").isEntity).toBe(true);
    expect(nameMatchScore("Sunset Holdings LLC", "Sunset Properties LLC").score).toBe(1);
    expect(nameMatchScore("Sunset Holdings LLC", "Ocean Holdings LLC").score).toBe(0);
  });
});

describe("address matching", () => {
  it("abbreviation/direction variants match; different house number caps low", () => {
    expect(addressMatchScore("1022 South Lee Avenue, Orlando, FL 32805", "1022 S Lee Ave").score).toBeGreaterThanOrEqual(0.8);
    expect(addressMatchScore("1022 S Lee Ave", "1018 S Lee Ave").score).toBeLessThanOrEqual(0.1);
    expect(addressMatchScore("1022 S Lee Ave", "1022 S Lee Ave, Orlando, FL 32805").score).toBeGreaterThan(0.8);
  });
});

describe("phone/email confidence scoring", () => {
  it("anchored + corroborated + in-state phone scores high", () => {
    const s = scorePhoneCandidate({
      kind: "phone", value: "(407) 555-0142",
      sources: [
        { sourceType: "web_research", sourceUrl: "https://a.example/banks", nameOnSource: "Eddie Banks", addressOnSource: "901 Columbia St", seenAt: NOW.toISOString() },
        { sourceType: "public_record", sourceUrl: "https://b.example/banks", nameOnSource: "BANKS EDDIE L", seenAt: NOW.toISOString() },
      ],
    }, CTX);
    // 555-0142 is in the fictional range: penalty must show, anchor still ranks it.
    expect(s.warnings.join(" ")).toContain("fictional");
    const real = scorePhoneCandidate({
      kind: "phone", value: "(407) 867-5309",
      sources: [
        { sourceType: "web_research", sourceUrl: "https://a.example/banks", nameOnSource: "Eddie Banks", addressOnSource: "901 Columbia St", seenAt: NOW.toISOString() },
        { sourceType: "public_record", sourceUrl: "https://b.example/banks", nameOnSource: "BANKS EDDIE L", seenAt: NOW.toISOString() },
      ],
    }, CTX);
    expect(real.confidence).toBeGreaterThanOrEqual(70);
    expect(real.grade).toBe("high");
    expect(real.value).toBe("+14078675309");
  });

  it("unanchored toll-free and invalid numbers score low/invalid", () => {
    const tf = scorePhoneCandidate({ kind: "phone", value: "800-867-5309", sources: [{ sourceType: "web_research" }] }, CTX);
    expect(tf.confidence).toBeLessThan(45);
    expect(tf.warnings.join(" ")).toContain("toll-free");
    expect(normalizePhone("911")).toBeNull();
    expect(normalizePhone("407-911-0142")).toBeNull();
  });

  it("email name pattern beats role mailbox", () => {
    const named = scoreEmailCandidate({
      kind: "email", value: "eddie.banks@gmail.com",
      sources: [{ sourceType: "web_research", nameOnSource: "Eddie Banks" }],
    }, CTX);
    const role = scoreEmailCandidate({
      kind: "email", value: "info@somebusiness.com",
      sources: [{ sourceType: "web_research" }],
    }, CTX);
    expect(named.confidence).toBeGreaterThan(role.confidence);
    expect(role.warnings.join(" ")).toContain("role mailbox");
  });
});

describe("ranking + honest accuracy report", () => {
  it("dedupes format variants, merges sources, picks best above threshold", () => {
    const ranked = rankContactCandidates([
      { kind: "phone", value: "(407) 867-5309", sources: [{ sourceType: "web_research", sourceUrl: "https://a.example", nameOnSource: "Eddie Banks" }] },
      { kind: "phone", value: "+1 407-867-5309", sources: [{ sourceType: "public_record", sourceUrl: "https://b.example", nameOnSource: "BANKS EDDIE L" }] },
      { kind: "phone", value: "800-867-5309", sources: [{ sourceType: "web_research" }] },
      { kind: "email", value: "eddie.banks@gmail.com", sources: [{ sourceType: "lead_record" }] },
    ], CTX);
    expect(ranked.phones).toHaveLength(2);
    expect(ranked.bestPhone?.value).toBe("+14078675309");
    expect(ranked.bestPhone?.sourceCount).toBe(2);
    expect(ranked.bestEmail?.value).toBe("eddie.banks@gmail.com");
    expect(ranked.report.verifiedAccuracy).toBeNull();
    expect(ranked.report.accuracyNote).toContain("not measured accuracy");
    expect(ranked.report.corroborated).toBe(1);
  });

  it("suppressed best candidate never wins; below-threshold = no-data best", () => {
    const ranked = rankContactCandidates([
      { kind: "phone", value: "407-867-5309", suppressed: true, sources: [{ sourceType: "lead_record" }] },
      { kind: "phone", value: "800-867-5309", sources: [{ sourceType: "web_research" }] },
    ], CTX);
    expect(ranked.bestPhone).toBeNull();
    expect(ranked.report.suppressed).toBe(1);
  });

  it("candidatesFromOwnedData builds from lead + evidence", () => {
    const c = candidatesFromOwnedData({
      leadPhone: "407-867-5309",
      evidence: [{ sourceType: "web_research", sourceUrl: "https://a.example", extracted: { phones: ["321-867-5309"], emails: ["eddie.banks@gmail.com"], ownerName: "Eddie Banks" } }],
    });
    expect(c).toHaveLength(3);
    expect(c[1].sources[0].nameOnSource).toBe("Eddie Banks");
  });
});

describe("suppression integration (fail closed)", () => {
  it("checker error marks candidate suppressed, never clear", async () => {
    const candidates = [{ kind: "phone" as const, value: "407-867-5309", sources: [] }];
    const { suppressedCount, checkErrors } = await applySuppressionChecks(candidates, async () => {
      throw new Error("db down");
    });
    expect(suppressedCount).toBe(1);
    expect(candidates[0].suppressed).toBe(true);
    expect(checkErrors.join(" ")).toContain("fail");
  });

  it("outreach-safety checker: registry hit suppresses, clean passes, DB error blocks", async () => {
    const hit = outreachSuppressionChecker(async () => ({ rows: [{ src: "registry" }] }));
    expect((await hit({ kind: "phone", value: "407-867-5309", sources: [] })).suppressed).toBe(true);
    const clean = outreachSuppressionChecker(async () => ({ rows: [] }));
    expect((await clean({ kind: "phone", value: "407-867-5309", sources: [] })).suppressed).toBe(false);
    const down = outreachSuppressionChecker(async () => { throw new Error("db down"); });
    const r = await down({ kind: "email", value: "eddie.banks@gmail.com", sources: [] });
    expect(r.suppressed).toBe(true);
    expect(r.error).toContain("fail closed");
  });

  it("batch scrub against owned suppression sets normalizes formats", () => {
    const sets = suppressionKeySets({ phones: ["(407) 867-5309"], emails: ["Eddie.Banks@Gmail.com"] });
    const candidates = scrubAgainstSuppressionSets([
      { kind: "phone", value: "+14078675309", sources: [] },
      { kind: "phone", value: "321-867-5309", sources: [] },
      { kind: "email", value: "eddie.banks@gmail.com", sources: [] },
    ], sets);
    expect(candidates.map((c) => c.suppressed)).toEqual([true, undefined, true]);
  });
});

describe("free-web queries + merge", () => {
  it("queries include name variants and mailing address for absentee owners", () => {
    const q = buildSearchQueries({
      ownerName: "BANKS EDDIE L", address: "901 Columbia St", city: "Orlando", state: "FL", zipCode: "32805",
      mailingAddress: "221 College Park Dr", mailingCity: "Daytona Beach", mailingState: "FL", mailingZip: "32114",
    });
    expect(q.join(" ")).toContain("Eddie Banks");
    expect(q.join(" ")).toContain("221 College Park Dr");
    expect(q.length).toBeLessThanOrEqual(8);
  });

  it("merge dedupes phone format variants and surfaces contact scores", () => {
    const merged = mergeSkipTraceResult({
      entityType: "lead", entityId: 1,
      lead: { ownerName: "Eddie Banks", address: "901 Columbia St", city: "Orlando", state: "FL", zipCode: "32805", ownerPhone: "(407) 867-5309", ownerEmail: "Eddie.Banks@Gmail.com" } as any,
      property: null,
      providerResult: {
        providerName: "free-web", status: "success",
        phonesJson: JSON.stringify(["+14078675309", "321-867-5309"]),
        emailsJson: JSON.stringify(["eddie.banks@gmail.com"]),
        rawResponseJson: JSON.stringify({ contactScores: { bestPhone: "+14078675309" } }),
      } as any,
      evidence: [], scoreSnapshot: null,
    });
    expect(merged.contacts.phones).toEqual(["+14078675309", "+13218675309"]);
    expect(merged.contacts.emails).toEqual(["eddie.banks@gmail.com"]);
    expect((merged.contactScores as any).bestPhone).toBe("+14078675309");
  });
});

// Own-code skip-trace matching + confidence scoring (Team D, Dec 27 2026).
//
// No external calls, no paid data: this scores contact candidates the
// system already owns (lead fields, free-web evidence, public-record fields
// an operator entered) so the best candidate wins instead of "first phone
// found". Confidence is a heuristic RANK (0..100), explicitly NOT a
// verified probability that the number reaches the owner — see
// SkipTraceAccuracyReport. We cannot verify line type (mobile vs landline),
// carrier, or current assignment without a paid lookup, and the national
// DNC registry is not bundled: suppression here means the internal
// registry/flags (outreach-safety), checked fail-closed.

export const SKIP_MATCHING_VERSION = "skip-match-v1.0.0";

// ── Name parsing / variants ─────────────────────────────────────────────────

const ENTITY_TOKENS = new Set([
  "llc", "inc", "ltd", "lp", "llp", "plc", "corp", "company", "co", "trust",
  "trustee", "estate", "holdings", "properties", "property", "group",
  "partners", "partnership", "ventures", "capital", "management", "homes",
  "realty", "investments", "revocable", "living", "family",
]);
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v", "md", "esq", "phd"]);
const NICKNAMES: Record<string, string[]> = {
  robert: ["bob", "rob", "bobby", "bert"], william: ["bill", "will", "willie", "billy", "liam"],
  richard: ["rick", "dick", "rich", "ricky"], james: ["jim", "jimmy", "jamie"],
  john: ["jack", "johnny", "jon"], michael: ["mike", "mick", "mickey"],
  charles: ["chuck", "charlie", "chas"], joseph: ["joe", "joey"],
  thomas: ["tom", "tommy"], edward: ["ed", "eddie", "ted", "ned"],
  margaret: ["peggy", "maggie", "meg"], elizabeth: ["liz", "beth", "betty", "eliza"],
  katherine: ["kate", "kathy", "kat", "katie", "catherine", "cathy"],
  jennifer: ["jen", "jenny"], patricia: ["pat", "patty", "tricia"],
  susan: ["sue", "suzy"], deborah: ["deb", "debbie"], kimberly: ["kim"],
  nicholas: ["nick", "nicky"], anthony: ["tony"], christopher: ["chris", "topher"],
  daniel: ["dan", "danny"], matthew: ["matt"], andrew: ["andy", "drew"],
  joshua: ["josh"], jonathan: ["jon", "nathan"], samuel: ["sam"],
  benjamin: ["ben", "benny", "benji"], alexander: ["alex", "al"],
  frederick: ["fred", "freddie"], gerald: ["jerry", "gerry"], larry: ["lawrence"],
  walter: ["walt"], arthur: ["art"], albert: ["al", "bert"], eugene: ["gene"],
  russell: ["russ"], francis: ["frank"], stephen: ["steve", "steven"],
  raymond: ["ray"], patrick: ["pat"], henry: ["hank", "harry"],
  donald: ["don", "donnie"], ronald: ["ron", "ronnie"], kenneth: ["ken", "kenny"],
  dorothy: ["dot", "dottie"], barbara: ["barb", "barbie"], helen: ["nell"],
};
const NICK_TO_CANON = new Map<string, string>();
for (const [canon, nicks] of Object.entries(NICKNAMES)) {
  NICK_TO_CANON.set(canon, canon);
  for (const n of nicks) if (!NICK_TO_CANON.has(n)) NICK_TO_CANON.set(n, canon);
}

export type ParsedName = {
  raw: string;
  isEntity: boolean;
  given: string | null;
  middleInitial: string | null;
  surname: string | null;
  suffix: string | null;
  tokens: string[];
};

function cleanTokens(name: string): string[] {
  return String(name || "").toLowerCase().replace(/[^a-z\s'-]/g, " ")
    .split(/[\s-]+/).map((t) => t.replace(/'/g, "")).filter(Boolean);
}

/** Parse "BANKS EDDIE L" (county-record order), "Banks, Eddie L",
 *  "Eddie L Banks Jr", and entity names ("Koi Kim N" stays a person;
 *  "Sunset Holdings LLC" is an entity). County records are usually
 *  SURNAME GIVEN [MIDDLE]; a comma makes that explicit. Without a comma we
 *  cannot know the order, so both readings are kept via nameVariants(). */
export function parseName(name: string): ParsedName {
  const raw = String(name || "").trim();
  const hasComma = raw.includes(",");
  let tokens = cleanTokens(raw);
  let suffix: string | null = null;
  if (tokens.length > 1 && SUFFIXES.has(tokens[tokens.length - 1])) {
    suffix = tokens[tokens.length - 1];
    tokens = tokens.slice(0, -1);
  }
  const isEntity = tokens.some((t) => ENTITY_TOKENS.has(t));
  if (isEntity || tokens.length === 0) {
    return { raw, isEntity, given: null, middleInitial: null, surname: null, suffix, tokens };
  }
  if (tokens.length === 1) {
    return { raw, isEntity, given: null, middleInitial: null, surname: tokens[0], suffix, tokens };
  }
  // "Banks, Eddie L" or ALL-CAPS county style with trailing initial:
  // surname first. Otherwise assume Given [Middle] Surname.
  const surnameFirst = hasComma || (tokens.length >= 3 && tokens[tokens.length - 1].length === 1 && raw === raw.toUpperCase());
  if (surnameFirst) {
    return {
      raw, isEntity, surname: tokens[0], given: tokens[1] ?? null,
      middleInitial: tokens[2]?.[0] ?? null, suffix, tokens,
    };
  }
  return {
    raw, isEntity, given: tokens[0],
    middleInitial: tokens.length >= 3 ? tokens[1][0] : null,
    surname: tokens[tokens.length - 1], suffix, tokens,
  };
}

/** Search/match variants: both orders, nickname forms, initial forms. */
export function nameVariants(name: string): string[] {
  const p = parseName(name);
  const out = new Set<string>();
  const cap = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
  if (p.isEntity || !p.surname) {
    if (p.raw) out.add(p.raw);
    return [...out];
  }
  if (p.given) {
    out.add(cap(`${p.given} ${p.surname}`));
    out.add(cap(`${p.surname}, ${p.given}`));
    out.add(cap(`${p.surname} ${p.given}`));
    if (p.middleInitial) {
      out.add(cap(`${p.given} ${p.middleInitial} ${p.surname}`));
      out.add(cap(`${p.surname} ${p.given} ${p.middleInitial}`));
    }
    const canon = NICK_TO_CANON.get(p.given);
    if (canon && canon !== p.given) out.add(cap(`${canon} ${p.surname}`));
    for (const nick of NICKNAMES[canon ?? p.given] ?? []) out.add(cap(`${nick} ${p.surname}`));
    out.add(cap(`${p.given[0]} ${p.surname}`));
  } else {
    out.add(cap(p.surname));
  }
  return [...out];
}

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 1 || b.length === 1) return a[0] === b[0] ? 0.6 : 0;
  const canonA = NICK_TO_CANON.get(a), canonB = NICK_TO_CANON.get(b);
  if (canonA && canonA === canonB) return 0.9;
  const d = levenshtein(a, b);
  const sim = 1 - d / Math.max(a.length, b.length);
  return sim >= 0.8 ? sim * 0.85 : 0;
}

export type MatchScore = { score: number; reasons: string[] }; // score 0..1

/** Name match 0..1. Surname is the anchor; given name confirms; a
 *  conflicting given name (different person, same surname) scores low. */
export function nameMatchScore(a: string, b: string): MatchScore {
  const pa = parseName(a), pb = parseName(b);
  const reasons: string[] = [];
  if (!pa.tokens.length || !pb.tokens.length) return { score: 0, reasons: ["name no-data"] };
  if (pa.isEntity || pb.isEntity) {
    const setA = new Set(pa.tokens.filter((t) => !ENTITY_TOKENS.has(t)));
    const setB = new Set(pb.tokens.filter((t) => !ENTITY_TOKENS.has(t)));
    if (!setA.size || !setB.size) return { score: 0, reasons: ["entity name has no distinctive tokens"] };
    const inter = [...setA].filter((t) => setB.has(t)).length;
    const score = inter / Math.max(setA.size, setB.size);
    if (score > 0) reasons.push(`entity token overlap ${inter}/${Math.max(setA.size, setB.size)}`);
    return { score: Math.round(score * 100) / 100, reasons };
  }
  // Try both surname assignments (order ambiguity in county records).
  const readings = (p: ParsedName) => [
    { surname: p.surname, given: p.given },
    ...(p.given && p.surname ? [{ surname: p.given, given: p.surname }] : []),
  ];
  let best = 0;
  let bestReasons: string[] = [];
  for (const ra of readings(pa)) {
    for (const rb of readings(pb)) {
      if (!ra.surname || !rb.surname) continue;
      const surnameSim = tokenSimilarity(ra.surname, rb.surname);
      if (surnameSim === 0) continue;
      const r: string[] = [`surname ${ra.surname}~${rb.surname} (${surnameSim.toFixed(2)})`];
      let score: number;
      if (ra.given && rb.given) {
        const givenSim = tokenSimilarity(ra.given, rb.given);
        if (givenSim === 0) {
          score = surnameSim * 0.35; // same surname, different person likely
          r.push(`given names conflict (${ra.given} vs ${rb.given})`);
        } else {
          score = surnameSim * 0.55 + givenSim * 0.45;
          r.push(`given ${ra.given}~${rb.given} (${givenSim.toFixed(2)})`);
        }
      } else {
        score = surnameSim * 0.6;
        r.push("given name no-data on one side");
      }
      if (pa.middleInitial && pb.middleInitial) {
        if (pa.middleInitial === pb.middleInitial) { score = Math.min(1, score + 0.03); r.push("middle initial matches"); }
        else { score *= 0.92; r.push("middle initial differs"); }
      }
      if (score > best) { best = score; bestReasons = r; }
    }
  }
  return { score: Math.round(best * 100) / 100, reasons: bestReasons.length ? bestReasons : ["no surname match"] };
}

// ── Address variants / matching ─────────────────────────────────────────────

const STREET_SUFFIX: Record<string, string> = {
  street: "st", st: "st", road: "rd", rd: "rd", avenue: "ave", ave: "ave",
  drive: "dr", dr: "dr", lane: "ln", ln: "ln", court: "ct", ct: "ct",
  boulevard: "blvd", blvd: "blvd", place: "pl", pl: "pl", circle: "cir",
  cir: "cir", terrace: "ter", ter: "ter", parkway: "pkwy", pkwy: "pkwy",
  highway: "hwy", hwy: "hwy", trail: "trl", trl: "trl", way: "way",
  north: "n", south: "s", east: "e", west: "w",
  northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw",
};

export type ParsedAddress = {
  houseNumber: string | null;
  streetTokens: string[];
  unit: string | null;
  zip: string | null;
  normalized: string;
};

export function parseAddress(address: string): ParsedAddress {
  const raw = String(address || "").toLowerCase();
  // Street line is the first comma segment; city/state/ZIP tail would
  // otherwise dilute street-token similarity.
  const streetRaw = raw.split(",")[0];
  const s = streetRaw.replace(/[#,.]/g, " ").replace(/\s+/g, " ").trim();
  const zipSource = raw.replace(/[#,.]/g, " ");
  const zip = zipSource.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] ?? null;
  const unit = s.match(/\b(?:apt|unit|ste|suite|lot|trlr)\s*([a-z0-9]+)\b/)?.[1] ?? null;
  const streetPart = s.split(/\b(?:apt|unit|ste|suite)\b/)[0];
  const tokens = streetPart.split(" ").filter(Boolean)
    .map((w) => STREET_SUFFIX[w] ?? w)
    .filter((w) => !/^\d{5}$/.test(w));
  const houseNumber = tokens[0] && /^\d+[a-z]?$/.test(tokens[0]) ? tokens[0] : null;
  const streetTokens = (houseNumber ? tokens.slice(1) : tokens)
    .filter((t) => t.length >= 2 && !/^[a-z]{2}$/.test(t) || ["st", "rd", "ave", "dr", "ln", "ct", "n", "s", "e", "w"].includes(t));
  return { houseNumber, streetTokens, unit, zip, normalized: tokens.join(" ") };
}

/** Address match 0..1. House number mismatch caps the score hard — same
 *  street, different house is a different property. */
export function addressMatchScore(a: string, b: string): MatchScore {
  const pa = parseAddress(a), pb = parseAddress(b);
  const reasons: string[] = [];
  if (!pa.normalized || !pb.normalized) return { score: 0, reasons: ["address no-data"] };
  if (pa.normalized === pb.normalized) return { score: 1, reasons: ["normalized addresses identical"] };
  let score = 0;
  if (pa.houseNumber && pb.houseNumber) {
    if (pa.houseNumber === pb.houseNumber) { score += 0.45; reasons.push("house number matches"); }
    else { reasons.push(`house number differs (${pa.houseNumber} vs ${pb.houseNumber})`); return { score: 0.1, reasons }; }
  } else reasons.push("house number no-data on one side");
  const setA = new Set(pa.streetTokens), setB = new Set(pb.streetTokens);
  const inter = [...setA].filter((t) => setB.has(t)).length;
  const streetSim = setA.size && setB.size ? inter / Math.max(setA.size, setB.size) : 0;
  score += streetSim * 0.4;
  if (streetSim > 0) reasons.push(`street tokens ${inter}/${Math.max(setA.size, setB.size)}`);
  if (pa.zip && pb.zip) {
    if (pa.zip === pb.zip) { score += 0.15; reasons.push("ZIP matches"); }
    else { score *= 0.8; reasons.push("ZIP differs"); }
  }
  if (pa.unit && pb.unit && pa.unit !== pb.unit) { score *= 0.7; reasons.push("unit differs"); }
  return { score: Math.round(Math.min(1, score) * 100) / 100, reasons };
}

// ── Phone / email candidate scoring ─────────────────────────────────────────

export type ContactSource = {
  sourceType: string; // e.g. lead_record, web_research, public_record, import
  sourceUrl?: string | null;
  /** Name as it appeared on the source page/record, if known. */
  nameOnSource?: string | null;
  addressOnSource?: string | null;
  seenAt?: string | null;
};

export type ContactCandidate = {
  kind: "phone" | "email";
  value: string;
  sources: ContactSource[];
  /** Set by suppression check; suppressed candidates never win. */
  suppressed?: boolean | null;
};

export type ScoredContact = {
  kind: "phone" | "email";
  value: string; // normalized (+1… phone, lowercase email)
  confidence: number; // 0..100 heuristic rank, NOT verified accuracy
  grade: "high" | "medium" | "low" | "invalid";
  valid: boolean;
  suppressed: boolean | null;
  sourceCount: number;
  reasons: string[];
  warnings: string[];
};

const TOLL_FREE = new Set(["800", "833", "844", "855", "866", "877", "888"]);
/** Partial area-code→state map for a same-state bonus only. Absence from
 *  this table is no-data, never a penalty. */
const AREA_CODE_STATE: Record<string, string> = {
  "305": "FL", "321": "FL", "352": "FL", "386": "FL", "407": "FL", "561": "FL",
  "727": "FL", "754": "FL", "772": "FL", "786": "FL", "813": "FL", "850": "FL",
  "863": "FL", "904": "FL", "941": "FL", "954": "FL",
  "404": "GA", "470": "GA", "678": "GA", "770": "GA", "912": "GA",
  "704": "NC", "919": "NC", "980": "NC", "803": "SC", "843": "SC",
  "713": "TX", "214": "TX", "512": "TX", "210": "TX", "817": "TX",
  "212": "NY", "347": "NY", "516": "NY", "631": "NY", "718": "NY", "917": "NY",
  "401": "RI", "617": "MA", "508": "MA", "978": "MA", "203": "CT", "860": "CT",
  "603": "NH", "207": "ME", "802": "VT",
};

export function normalizePhone(value: string): string | null {
  const digits = String(value || "").replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (national.length !== 10) return null;
  if (/^(\d)\1{9}$/.test(national)) return null;
  const npa = Number(national[0]), nxx = Number(national[3]);
  if (npa < 2 || nxx < 2) return null;
  if (national.slice(1, 3) === "11" || national.slice(4, 6) === "11") return null;
  return `+1${national}`;
}

const ROLE_LOCAL = new Set(["info", "sales", "contact", "admin", "office", "support", "hello", "team", "noreply", "no-reply", "webmaster", "postmaster"]);
const DISPOSABLE = /(mailinator|guerrillamail|tempmail|10minutemail|yopmail|throwaway|fakeinbox)\./;
const FREE_MAIL = /(gmail|yahoo|hotmail|outlook|icloud|aol|protonmail|proton|msn|live)\./;

export function normalizeEmail(value: string): string | null {
  const e = String(value || "").trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e) ? e : null;
}

function sourceAnchorScore(candidate: ContactCandidate, ownerName: string, address: string): { best: number; reasons: string[] } {
  let best = 0;
  const reasons: string[] = [];
  for (const src of candidate.sources) {
    let anchor = 0;
    if (src.nameOnSource) {
      const m = nameMatchScore(ownerName, src.nameOnSource);
      anchor = Math.max(anchor, m.score);
      if (m.score >= 0.8) reasons.push(`name on ${src.sourceType} matches owner (${m.score})`);
    }
    if (src.addressOnSource && address) {
      const m = addressMatchScore(address, src.addressOnSource);
      anchor = Math.max(anchor, m.score * 0.9);
      if (m.score >= 0.8) reasons.push(`address on ${src.sourceType} matches property (${m.score})`);
    }
    if (src.sourceType === "lead_record" || src.sourceType === "owner_provided") {
      anchor = Math.max(anchor, 0.85);
      reasons.push(`already on the ${src.sourceType === "owner_provided" ? "owner-provided" : "lead"} record`);
    }
    best = Math.max(best, anchor);
  }
  return { best, reasons: [...new Set(reasons)] };
}

export function scorePhoneCandidate(
  candidate: ContactCandidate,
  ctx: { ownerName: string; address: string; state?: string | null; now?: Date },
): ScoredContact {
  const normalized = normalizePhone(candidate.value);
  const warnings: string[] = [];
  if (!normalized) {
    return { kind: "phone", value: candidate.value, confidence: 0, grade: "invalid", valid: false, suppressed: candidate.suppressed ?? null, sourceCount: candidate.sources.length, reasons: [], warnings: ["not a valid NANP number"] };
  }
  const national = normalized.slice(2);
  const reasons: string[] = ["valid NANP format"];
  let score = 25;
  if (national.slice(3, 6) === "555" && /^01\d\d$/.test(national.slice(6))) {
    warnings.push("555-01xx fictional range — almost certainly not a real contact");
    score -= 40;
  }
  if (TOLL_FREE.has(national.slice(0, 3))) { warnings.push("toll-free number — likely a business line, not the owner"); score -= 15; }
  const acState = AREA_CODE_STATE[national.slice(0, 3)];
  if (acState && ctx.state) {
    if (acState === ctx.state.toUpperCase()) { score += 8; reasons.push(`area code ${national.slice(0, 3)} is in-state (${acState})`); }
    else reasons.push(`area code ${national.slice(0, 3)} maps to ${acState}, property in ${ctx.state.toUpperCase()} (weak signal — people keep numbers)`);
  }
  const anchor = sourceAnchorScore(candidate, ctx.ownerName, ctx.address);
  score += Math.round(anchor.best * 40);
  reasons.push(...anchor.reasons);
  if (anchor.best === 0) warnings.push("no source anchors this number to the owner/address");
  const distinctSources = new Set(candidate.sources.map((s) => s.sourceUrl || s.sourceType)).size;
  if (distinctSources >= 2) { score += Math.min(15, (distinctSources - 1) * 8); reasons.push(`corroborated by ${distinctSources} sources`); }
  const now = ctx.now ?? new Date();
  const seen = candidate.sources.map((s) => s.seenAt ? new Date(s.seenAt).getTime() : NaN).filter(Number.isFinite);
  if (seen.length) {
    const ageDays = (now.getTime() - Math.max(...seen)) / 864e5;
    if (ageDays <= 90) { score += 5; reasons.push("seen within 90 days"); }
    else if (ageDays > 730) { score -= 8; warnings.push("last seen over 2 years ago — may be reassigned"); }
  }
  if (candidate.suppressed === true) warnings.push("suppressed / do-not-contact");
  const confidence = Math.max(0, Math.min(100, Math.round(score)));
  return {
    kind: "phone", value: normalized, confidence,
    grade: confidence >= 70 ? "high" : confidence >= 45 ? "medium" : "low",
    valid: true, suppressed: candidate.suppressed ?? null,
    sourceCount: candidate.sources.length, reasons, warnings,
  };
}

export function scoreEmailCandidate(
  candidate: ContactCandidate,
  ctx: { ownerName: string; address: string; now?: Date },
): ScoredContact {
  const normalized = normalizeEmail(candidate.value);
  const warnings: string[] = [];
  if (!normalized) {
    return { kind: "email", value: candidate.value, confidence: 0, grade: "invalid", valid: false, suppressed: candidate.suppressed ?? null, sourceCount: candidate.sources.length, reasons: [], warnings: ["not a valid email address"] };
  }
  const [local, domain] = normalized.split("@");
  const reasons: string[] = ["valid email format"];
  let score = 25;
  if (DISPOSABLE.test(domain)) { warnings.push("disposable email domain"); score -= 35; }
  if (ROLE_LOCAL.has(local)) { warnings.push(`role mailbox (${local}@) — likely a business, not the owner`); score -= 12; }
  const p = parseName(ctx.ownerName);
  const localClean = local.replace(/[^a-z]/g, "");
  if (p.given && p.surname) {
    const patterns = [`${p.given}${p.surname}`, `${p.surname}${p.given}`, `${p.given[0]}${p.surname}`, `${p.given}${p.surname[0]}`];
    if (patterns.some((pat) => localClean.includes(pat))) { score += 22; reasons.push("local part contains owner name pattern"); }
    else if (localClean.includes(p.surname)) { score += 12; reasons.push("local part contains owner surname"); }
    else if (localClean.includes(p.given)) { score += 6; reasons.push("local part contains owner given name"); }
  }
  if (FREE_MAIL.test(domain)) reasons.push("consumer mail domain");
  const anchor = sourceAnchorScore(candidate, ctx.ownerName, ctx.address);
  score += Math.round(anchor.best * 30);
  reasons.push(...anchor.reasons);
  if (anchor.best === 0) warnings.push("no source anchors this email to the owner/address");
  const distinctSources = new Set(candidate.sources.map((s) => s.sourceUrl || s.sourceType)).size;
  if (distinctSources >= 2) { score += Math.min(12, (distinctSources - 1) * 6); reasons.push(`corroborated by ${distinctSources} sources`); }
  if (candidate.suppressed === true) warnings.push("suppressed / do-not-email");
  const confidence = Math.max(0, Math.min(100, Math.round(score)));
  return {
    kind: "email", value: normalized, confidence,
    grade: confidence >= 70 ? "high" : confidence >= 45 ? "medium" : "low",
    valid: true, suppressed: candidate.suppressed ?? null,
    sourceCount: candidate.sources.length, reasons, warnings,
  };
}

// ── Ranking + honest accuracy reporting ─────────────────────────────────────

export type SkipTraceAccuracyReport = {
  version: string;
  candidatesFound: number;
  phonesFound: number;
  emailsFound: number;
  aboveThreshold: number;
  corroborated: number;
  suppressed: number;
  invalid: number;
  /** Always null until outcomes are recorded against real contact attempts.
   *  Confidence here is a heuristic rank, not measured accuracy. */
  verifiedAccuracy: null;
  accuracyNote: string;
};

export type RankedContacts = {
  phones: ScoredContact[];
  emails: ScoredContact[];
  /** Best unsuppressed candidate at/above threshold; null = no-data. */
  bestPhone: ScoredContact | null;
  bestEmail: ScoredContact | null;
  report: SkipTraceAccuracyReport;
};

export const CONTACT_CONFIDENCE_THRESHOLD = 45;

/** Dedupe by normalized value (merging sources = corroboration), score,
 *  rank. Suppressed/invalid candidates are kept in the list for audit but
 *  can never be "best". */
export function rankContactCandidates(
  candidates: ContactCandidate[],
  ctx: { ownerName: string; address: string; state?: string | null; now?: Date; threshold?: number },
): RankedContacts {
  const threshold = ctx.threshold ?? CONTACT_CONFIDENCE_THRESHOLD;
  const merged = new Map<string, ContactCandidate>();
  for (const c of candidates) {
    const key = c.kind === "phone"
      ? `phone:${normalizePhone(c.value) ?? c.value}`
      : `email:${normalizeEmail(c.value) ?? c.value.toLowerCase()}`;
    const existing = merged.get(key);
    if (existing) {
      existing.sources.push(...c.sources);
      if (c.suppressed === true) existing.suppressed = true;
    } else {
      merged.set(key, { ...c, sources: [...c.sources] });
    }
  }
  const scored = [...merged.values()].map((c) =>
    c.kind === "phone" ? scorePhoneCandidate(c, ctx) : scoreEmailCandidate(c, ctx));
  const byRank = (a: ScoredContact, b: ScoredContact) =>
    Number(b.valid && b.suppressed !== true) - Number(a.valid && a.suppressed !== true)
    || b.confidence - a.confidence;
  const phones = scored.filter((s) => s.kind === "phone").sort(byRank);
  const emails = scored.filter((s) => s.kind === "email").sort(byRank);
  const best = (list: ScoredContact[]) =>
    list.find((s) => s.valid && s.suppressed !== true && s.confidence >= threshold) ?? null;
  const all = [...phones, ...emails];
  return {
    phones, emails,
    bestPhone: best(phones),
    bestEmail: best(emails),
    report: {
      version: SKIP_MATCHING_VERSION,
      candidatesFound: all.length,
      phonesFound: phones.length,
      emailsFound: emails.length,
      aboveThreshold: all.filter((s) => s.valid && s.suppressed !== true && s.confidence >= threshold).length,
      corroborated: all.filter((s) => s.sourceCount >= 2).length,
      suppressed: all.filter((s) => s.suppressed === true).length,
      invalid: all.filter((s) => !s.valid).length,
      verifiedAccuracy: null,
      accuracyNote:
        "Confidence is a heuristic rank from name/address anchoring, corroboration, and format checks — not measured accuracy. " +
        "Line type (mobile/landline), carrier, and current assignment are NOT verified (paid lookup). " +
        "Suppression = internal registry/flags only; national DNC registry is not bundled. " +
        "Record contact outcomes to measure real hit rate before quoting one.",
    },
  };
}

/** Build candidates from data already owned: lead record + evidence rows. */
export function candidatesFromOwnedData(input: {
  leadPhone?: string | null;
  leadEmail?: string | null;
  evidence?: Array<{
    sourceType?: string | null;
    sourceUrl?: string | null;
    extracted?: Record<string, unknown> | null;
    createdAt?: string | null;
  }>;
}): ContactCandidate[] {
  const out: ContactCandidate[] = [];
  if (input.leadPhone) out.push({ kind: "phone", value: input.leadPhone, sources: [{ sourceType: "lead_record" }] });
  if (input.leadEmail) out.push({ kind: "email", value: input.leadEmail, sources: [{ sourceType: "lead_record" }] });
  for (const ev of input.evidence ?? []) {
    const extracted = ev.extracted ?? {};
    const phones = Array.isArray(extracted.phones) ? extracted.phones.map(String) : [];
    const emails = Array.isArray(extracted.emails) ? extracted.emails.map(String) : [];
    const src: ContactSource = {
      sourceType: String(ev.sourceType || "evidence"),
      sourceUrl: ev.sourceUrl ?? null,
      nameOnSource: typeof extracted.ownerName === "string" ? extracted.ownerName : null,
      addressOnSource: typeof extracted.address === "string" ? extracted.address : null,
      seenAt: ev.createdAt ?? null,
    };
    for (const p of phones) out.push({ kind: "phone", value: p, sources: [src] });
    for (const e of emails) out.push({ kind: "email", value: e, sources: [src] });
  }
  return out;
}

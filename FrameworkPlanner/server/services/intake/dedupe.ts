// Teams B+E (Dec 27, 2026): canonical lead/opportunity identity + dedupe.
//
// One property = one record per program. Identity is property-centric:
//   hard match  — normalized street address (+unit) + city + state + ZIP5,
//                 or normalized parcel/APN within the same state;
//   soft match  — same owner phone/email AND same house number + ZIP5
//                 (catches street-name typos without merging an owner's
//                 different houses: phone/email alone is NEVER identity).
// The stored dedupe_key is the v2 address key; legacy/null keys are still
// found by candidate lookup (ZIP5 + house number / APN) and compared with
// the same normalizers in JS, then stamped v2 on merge/update (self-heal).
import { sql } from "drizzle-orm";
import { db } from "../../db.js";

export type IdentityInput = {
  address?: string | null; city?: string | null; state?: string | null;
  zipCode?: string | null; apn?: string | null; parcelId?: string | null;
  county?: string | null; ownerName?: string | null;
  ownerPhone?: string | null; ownerEmail?: string | null;
  phone?: string | null; email?: string | null;
  programSlug?: string | null;
};
export type MatchType = "address" | "parcel" | "soft";

const STREET_SUFFIX: Record<string, string> = {
  st: "street", str: "street", street: "street", ave: "avenue", av: "avenue", avenue: "avenue",
  blvd: "boulevard", boulevard: "boulevard", rd: "road", road: "road", dr: "drive", drive: "drive",
  ln: "lane", lane: "lane", ct: "court", court: "court", pl: "place", place: "place",
  hwy: "highway", highway: "highway", pkwy: "parkway", parkway: "parkway", cir: "circle", circle: "circle",
  ter: "terrace", terrace: "terrace", trl: "trail", trail: "trail", sq: "square", square: "square",
  way: "way", xing: "crossing", crossing: "crossing", fwy: "freeway", freeway: "freeway",
  pt: "point", point: "point", cv: "cove", cove: "cove", ext: "extension", extension: "extension",
};
const DIRECTIONAL: Record<string, string> = {
  n: "north", north: "north", s: "south", south: "south", e: "east", east: "east",
  w: "west", west: "west", ne: "northeast", northeast: "northeast", nw: "northwest", northwest: "northwest",
  se: "southeast", southeast: "southeast", sw: "southwest", southwest: "southwest",
};
const UNIT_WORDS = new Set(["apt", "apartment", "suite", "ste", "unit", "rm", "room", "fl", "floor", "dept", "trlr", "lot", "spc", "space"]);
const STATE_NAMES: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca", colorado: "co",
  connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga", hawaii: "hi", idaho: "id",
  illinois: "il", indiana: "in", iowa: "ia", kansas: "ks", kentucky: "ky", louisiana: "la",
  maine: "me", maryland: "md", massachusetts: "ma", michigan: "mi", minnesota: "mn",
  mississippi: "ms", missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
  "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
  "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok", oregon: "or",
  pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc", "south dakota": "sd",
  tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt", virginia: "va", washington: "wa",
  "west virginia": "wv", wisconsin: "wi", wyoming: "wy", "district of columbia": "dc",
};

const clean = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Normalized street incl. unit: "123 N. Main St., Apt 4B" -> "123 north main street unit 4b". */
export function normalizeStreet(raw: unknown): string {
  let s = clean(raw).replace(/[.,]/g, " ").replace(/#/g, " unit ").replace(/\s+/g, " ").trim();
  if (!s) return "";
  s = s.replace(/\bp\.?\s*o\.?\s*box\b/g, "po box");
  const tokens = s.split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (UNIT_WORDS.has(t)) { out.push("unit"); continue; }
    // Directionals expand anywhere except a lone trailing unit letter.
    if (DIRECTIONAL[t] && i < tokens.length - 1) { out.push(DIRECTIONAL[t]); continue; }
    // Street suffix expands only as the last street token (before unit):
    // "123 St John St" keeps the saint, expands the suffix.
    const nextIsUnit = tokens[i + 1] === "unit" || UNIT_WORDS.has(tokens[i + 1] || "");
    if (STREET_SUFFIX[t] && (i === tokens.length - 1 || nextIsUnit) && i > 0) { out.push(STREET_SUFFIX[t]); continue; }
    out.push(t);
  }
  return out.join(" ");
}
export function normalizeCity(raw: unknown): string {
  return clean(raw).replace(/[.,]/g, "").replace(/^st\s+/, "saint ").replace(/^ft\s+/, "fort ").replace(/^mt\s+/, "mount ");
}
export function normalizeState(raw: unknown): string {
  const s = clean(raw).replace(/\./g, "");
  return STATE_NAMES[s] || s.slice(0, 2);
}
export function normalizeZip5(raw: unknown): string {
  const m = String(raw ?? "").match(/(\d{5})/);
  return m ? m[1] : "";
}
export function houseNumber(raw: unknown): string {
  const m = normalizeStreet(raw).match(/^(\d+[a-z]?)\b/);
  return m ? m[1] : "";
}
/** US phone identity: last 10 digits; extensions ignored. "" when unusable. */
export function normalizePhoneKey(raw: unknown): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 10) return "";
  const tail = digits.slice(-10);
  return /^[2-9]/.test(tail) ? tail : "";
}
export function normalizeEmailKey(raw: unknown): string {
  const s = clean(raw);
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : "";
}
/** Parcel/APN identity: alphanumeric only, needs enough signal. */
export function normalizeParcelKey(raw: unknown): string {
  const s = String(raw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return s.length >= 5 && /\d/.test(s) ? s : "";
}
export function normalizePersonName(raw: unknown): string {
  let s = clean(raw).replace(/[.,']/g, " ").replace(/\s+/g, " ").trim();
  if (s.includes(",")) { /* handled below via token sort */ }
  const drop = new Set(["jr", "sr", "ii", "iii", "iv", "md", "esq", "llc", "inc", "corp", "co", "trust", "estate", "the"]);
  const tokens = s.split(" ").filter((t) => t && !drop.has(t));
  return tokens.sort().join(" ");
}
export const programOf = (r: IdentityInput) => clean(r?.programSlug) || "wholesaling";

/** Canonical stored dedupe_key. Null when address identity is incomplete. */
export function propertyIdentityKey(input: IdentityInput): string | null {
  const street = normalizeStreet(input?.address);
  const city = normalizeCity(input?.city);
  const state = normalizeState(input?.state);
  const zip = normalizeZip5(input?.zipCode);
  if (!street || !houseNumber(input?.address) || !city || state.length !== 2 || !zip) return null;
  return `v2:${programOf(input)}:addr:${street}|${city}|${state}|${zip}`;
}
export function parcelIdentityKey(input: IdentityInput): string | null {
  const parcel = normalizeParcelKey(input?.apn ?? input?.parcelId);
  const state = normalizeState(input?.state);
  if (!parcel || state.length !== 2) return null;
  const county = clean(input?.county).replace(/[^a-z0-9 ]/g, "");
  return `v2:${programOf(input)}:parcel:${state}|${county}|${parcel}`;
}
export function identityKeys(input: IdentityInput) {
  const phone = normalizePhoneKey(input?.ownerPhone ?? input?.phone);
  const email = normalizeEmailKey(input?.ownerEmail ?? input?.email);
  const house = houseNumber(input?.address);
  const zip = normalizeZip5(input?.zipCode);
  return {
    address: propertyIdentityKey(input),
    parcel: parcelIdentityKey(input),
    phone: phone ? `phone:${phone}` : null,
    email: email ? `email:${email}` : null,
    // Soft: contact + house number + ZIP — street-name typo tolerant.
    soft: house && zip && (phone || email)
      ? `v2:${programOf(input)}:soft:${house}|${zip}|${phone || email}` : null,
  };
}

/** Compare two records. Same program only; phone/email alone never matches. */
export function matchIdentity(a: IdentityInput, b: IdentityInput): MatchType | null {
  if (programOf(a) !== programOf(b)) return null;
  const ka = identityKeys(a), kb = identityKeys(b);
  if (ka.address && ka.address === kb.address) return "address";
  // Parcel: county may be present on one side only — compare state+parcel.
  const pa = normalizeParcelKey(a?.apn ?? a?.parcelId), pb = normalizeParcelKey(b?.apn ?? b?.parcelId);
  if (pa && pa === pb && normalizeState(a?.state) === normalizeState(b?.state)
    && (!clean(a?.county) || !clean(b?.county) || clean(a?.county) === clean(b?.county))) return "parcel";
  if (ka.soft && kb.soft) {
    const [ha, za] = ka.soft.split(":").slice(3).join(":").split("|");
    const [hb, zb] = kb.soft.split(":").slice(3).join(":").split("|");
    const contactShared = (ka.phone && ka.phone === kb.phone) || (ka.email && ka.email === kb.email);
    if (contactShared && ha === hb && za === zb) return "soft";
  }
  return null;
}

/** Contact identity: email, else phone, else normalized name. */
export function contactIdentityKey(input: { name?: string | null; email?: string | null; phone?: string | null }): string {
  const email = normalizeEmailKey(input?.email || "");
  if (email) return `v2:contact:email:${email}`;
  const phone = normalizePhoneKey(input?.phone || "");
  if (phone) return `v2:contact:phone:${phone}`;
  return `v2:contact:name:${normalizePersonName(input?.name || "")}`;
}
export function buyerIdentityKey(input: { name?: string | null; company?: string | null; email?: string | null; phone?: string | null }): string {
  const email = normalizeEmailKey(input?.email || "");
  if (email) return `v2:buyer:email:${email}`;
  const phone = normalizePhoneKey(input?.phone || "");
  if (phone) return `v2:buyer:phone:${phone}`;
  return `v2:buyer:name:${normalizePersonName(input?.name || "")}|${clean(input?.company)}`;
}
export function isUniqueViolation(e: any): boolean {
  return e?.code === "23505" || /duplicate key|unique constraint/i.test(String(e?.message || ""));
}

type Executor = { execute: (q: any) => Promise<any> };
const rowsOf = (r: any) => (Array.isArray(r) ? r : r?.rows || []);

/**
 * Find an existing duplicate in leads/properties, including legacy rows
 * whose dedupe_key is null or in the old format. Candidate narrowing is
 * ZIP5+house-number (or APN); the decision is always matchIdentity in JS.
 */
export async function findDuplicate(
  exec: Executor, table: "leads" | "properties", input: IdentityInput,
  opts: { excludeId?: number | null } = {},
): Promise<{ row: any; matchType: MatchType; key: string | null } | null> {
  const key = propertyIdentityKey(input);
  const zip = normalizeZip5(input?.zipCode);
  const house = houseNumber(input?.address);
  const parcel = normalizeParcelKey(input?.apn ?? input?.parcelId);
  const program = programOf(input);
  if (!key && !parcel) return null;
  const tbl = table === "leads" ? sql`leads` : sql`properties`;
  const apnClause = table === "properties" && parcel
    ? sql`OR regexp_replace(lower(COALESCE(apn,'')), '[^a-z0-9]', '', 'g') = ${parcel}` : sql``;
  const res = await exec.execute(sql`
    SELECT * FROM ${tbl}
    WHERE COALESCE(program_slug, 'wholesaling') = ${program}
      AND (${key ? sql`dedupe_key = ${key}` : sql`false`}
        OR (zip_code LIKE ${zip + "%"} AND address ~ ${"^\\s*" + house.replace(/[^0-9]/g, "") + "\\b"})
        ${apnClause})
    ORDER BY id ASC LIMIT 50`);
  const rank: Record<MatchType, number> = { address: 0, parcel: 1, soft: 2 };
  let best: { row: any; matchType: MatchType; key: string | null } | null = null;
  for (const raw of rowsOf(res)) {
    const row = camelRow(raw);
    if (opts.excludeId && Number(row.id) === Number(opts.excludeId)) continue;
    const matchType = matchIdentity(input, row);
    if (!matchType) continue;
    if (!best || rank[matchType] < rank[best.matchType]) best = { row, matchType, key };
    if (best.matchType === "address") break;
  }
  return best;
}

/** snake_case DB row -> camelCase fields the identity/merge code reads. */
export function camelRow(raw: any): any {
  if (!raw || typeof raw !== "object") return raw;
  const out: any = { ...raw };
  const map: Record<string, string> = {
    zip_code: "zipCode", owner_name: "ownerName", owner_phone: "ownerPhone",
    owner_email: "ownerEmail", program_slug: "programSlug", dedupe_key: "dedupeKey",
    assigned_to: "assignedTo", archived_at: "archivedAt", source_lead_id: "sourceLeadId",
    estimated_value: "estimatedValue", do_not_call: "doNotCall", do_not_text: "doNotText",
    do_not_email: "doNotEmail", lead_source: "leadSource", custom_fields: "customFields",
    created_at: "createdAt", updated_at: "updatedAt", repair_cost: "repairCost",
    asking_price: "askingPrice", offer_price: "offerPrice", assignment_fee: "assignmentFee",
  };
  for (const [snake, camel] of Object.entries(map)) {
    if (out[camel] === undefined && raw[snake] !== undefined) out[camel] = raw[snake];
  }
  return out;
}

// ── Merge semantics (shared by create-merge, import merge, merge tool) ──
const LEAD_STATUS_RANK: Record<string, number> = {
  new: 0, contacted: 1, qualified: 2, negotiation: 3, negotiating: 3,
  under_contract: 4, closed: 5, dead: -1, voided: -1,
};
const STAGE_RANK: Record<string, number> = {
  lead: 0, new: 0, contacted: 1, qualified: 2, negotiating: 3, negotiation: 3,
  under_contract: 4, disposition: 5, in_disposition: 5, reserved: 6,
  sold: 7, closed: 7, closed_paid: 7, dead: -1, voided: -1,
};
const blank = (v: any) => v === null || v === undefined || (typeof v === "string" && !v.trim());
const blankMoney = (v: any) => blank(v) || Number(String(v).replace(/[$,]/g, "")) === 0;
const MERGE_SKIP = new Set([
  "id", "createdAt", "updatedAt", "dedupeKey", "programSlug", "relasScore",
  "relasConfidence", "relasReasons", "relasScoredAt", "enrichmentProvenance",
  "fullAddress", "statusChangedAt", "stageChangedAt", "lastActivityAt",
]);
const MONEY_FIELDS = new Set(["estimatedValue", "price", "arv", "repairCost", "askingPrice", "offerPrice", "assignmentFee", "mao", "earnestMoney", "targetDispositionPrice"]);

/**
 * Patch that folds `incoming` into `existing` without losing data:
 * fill blanks, union tags, append new notes once, OR the do-not-contact
 * flags (a merge can never resurrect contactability), keep the more
 * advanced status/stage, revive archived/dead on fresh intake.
 */
export function mergeRecordFields(existing: any, incoming: any, kind: "lead" | "opportunity"): Record<string, any> {
  const patch: Record<string, any> = {};
  for (const [k, v] of Object.entries(incoming || {})) {
    if (MERGE_SKIP.has(k) || blank(v)) continue;
    if (k === "notes") {
      const cur = String(existing?.notes || "").trim();
      const add = String(v).trim();
      if (add && !cur.includes(add)) patch.notes = cur ? `${cur}\n\n${add}` : add;
      continue;
    }
    if (k === "tags" && Array.isArray(v)) {
      const union = [...new Set([...(existing?.tags || []), ...v].map(String))];
      if (union.length !== (existing?.tags || []).length) patch.tags = union;
      continue;
    }
    if (k === "customFields" && v && typeof v === "object") {
      const merged = { ...(v as any), ...(existing?.customFields || {}) };
      if (JSON.stringify(merged) !== JSON.stringify(existing?.customFields || {})) patch.customFields = merged;
      continue;
    }
    if (["doNotCall", "doNotText", "doNotEmail"].includes(k)) {
      if (v === true && existing?.[k] !== true) patch[k] = true;
      continue;
    }
    if (k === "status" || k === "stage" || k === "opportunityStatus") continue; // ranked below
    if (MONEY_FIELDS.has(k) ? blankMoney(existing?.[k]) : blank(existing?.[k])) patch[k] = v;
  }
  // Status/stage: keep the more advanced; dead/archived revives on intake.
  const rank = kind === "lead" ? LEAD_STATUS_RANK : STAGE_RANK;
  const field = kind === "lead" ? "status" : "stage";
  const cur = clean(existing?.[field]) || (kind === "lead" ? "new" : "lead");
  const next = clean(incoming?.[field]);
  if (next && (rank[next] ?? 0) > (rank[cur] ?? 0)) patch[field] = next;
  if ((existing?.archivedAt || (rank[cur] ?? 0) < 0) && next && (rank[next] ?? 0) >= 0) {
    if (existing?.archivedAt) patch.archivedAt = null;
    if ((rank[cur] ?? 0) < 0) patch[field] = next === "closed" || next === "sold" || next === "closed_paid" ? "negotiating" : next;
  }
  const key = propertyIdentityKey({ ...existing, ...patch });
  if (key && existing?.dedupeKey !== key) patch.dedupeKey = key;
  return patch;
}

/** Group rows that are duplicates of each other (scrub / merge tooling). */
export function findDuplicateGroups<T extends IdentityInput & { id: number }>(rows: T[]) {
  const byKey = new Map<string, T[]>();
  for (const row of rows || []) {
    const keys = identityKeys(row);
    const groupKey = keys.address || keys.parcel || keys.soft;
    if (!groupKey) continue;
    byKey.set(groupKey, [...(byKey.get(groupKey) || []), row]);
  }
  // Second pass: parcel/soft links can join address groups; verify pairs.
  const groups = [...byKey.entries()]
    .map(([key, members]) => ({ key, members: [...members].sort((a, b) => a.id - b.id) }))
    .filter((g) => g.members.length > 1)
    .map((g) => ({
      key: g.key,
      keepId: g.members[0].id,
      duplicateIds: g.members.slice(1).map((m) => m.id),
      count: g.members.length,
      address: [g.members[0].address, g.members[0].city, g.members[0].state, g.members[0].zipCode].filter(Boolean).join(", "),
      programSlug: programOf(g.members[0]),
    }));
  return {
    groups,
    groupCount: groups.length,
    duplicateCount: groups.reduce((s, g) => s + g.duplicateIds.length, 0),
  };
}

/** Before/after scrub counts for an import file against existing rows. */
export function scrubReport(incoming: IdentityInput[], existing: IdentityInput[] = []) {
  const seen = new Map<string, number>();
  const existingKeys = new Set<string>();
  for (const e of existing) {
    const k = identityKeys(e);
    if (k.address) existingKeys.add(k.address);
    if (k.parcel) existingKeys.add(k.parcel);
  }
  let valid = 0, invalidIdentity = 0, duplicateWithinFile = 0, duplicateExisting = 0, netNew = 0;
  for (const row of incoming || []) {
    const k = identityKeys(row);
    const key = k.address || k.parcel;
    if (!key) { invalidIdentity++; continue; }
    valid++;
    if (seen.has(key)) { duplicateWithinFile++; continue; }
    seen.set(key, 1);
    if (existingKeys.has(key) || (k.parcel && existingKeys.has(k.parcel))) duplicateExisting++;
    else netNew++;
  }
  return {
    totalRows: (incoming || []).length, valid, invalidIdentity,
    duplicateWithinFile, duplicateExisting, netNew,
    uniqueIdentities: seen.size,
  };
}

// ── Merge tooling execution ──────────────────────────────────────────────
const LEAD_CHILDREN: Array<[string, string]> = [
  ["lead_notes", "lead_id"], ["properties", "source_lead_id"],
  ["campaign_enrollments", "lead_id"], ["campaign_deliveries", "lead_id"],
  ["field_media_assets", "lead_id"], ["call_logs", "lead_id"],
  ["playground_property_sessions", "lead_id"], ["payments", "lead_id"],
  ["contracts", "lead_id"], ["offers", "lead_id"],
];
const OPP_CHILDREN: Array<[string, string]> = [
  ["contracts", "property_id"], ["deal_assignments", "property_id"],
  ["payments", "opportunity_id"], ["opportunity_events", "opportunity_id"],
  ["opportunity_parties", "opportunity_id"], ["public_listings", "opportunity_id"],
  ["property_units", "opportunity_id"], ["deal_buyer_matches", "property_id"],
  ["comp_snapshots", "property_id"], ["campaign_enrollments", "opportunity_id"],
  ["campaign_deliveries", "opportunity_id"], ["commission_snapshots", "opportunity_id"],
  ["buyer_offers", "opportunity_id"], ["playground_property_sessions", "property_id"],
  ["opportunities", "legacy_property_id"], ["assets", "legacy_property_id"],
];

async function existingColumns(exec: Executor, pairs: Array<[string, string]>) {
  const res = await exec.execute(sql`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public'`);
  const have = new Set(rowsOf(res).map((r: any) => `${r.table_name}.${r.column_name}`));
  return pairs.filter(([t, c]) => have.has(`${t}.${c}`));
}

/**
 * Merge mergeId into keepId: fold fields, repoint children, delete the
 * duplicate. One transaction; returns repointed counts per table.
 */
export async function mergeRecords(kind: "lead" | "opportunity", keepId: number, mergeId: number) {
  keepId = Number(keepId); mergeId = Number(mergeId);
  if (!Number.isInteger(keepId) || !Number.isInteger(mergeId) || keepId <= 0 || mergeId <= 0 || keepId === mergeId)
    throw new Error("keepId and mergeId must be different records");
  const table = kind === "lead" ? "leads" : "properties";
  return db.transaction(async (tx: any) => {
    const tbl = kind === "lead" ? sql`leads` : sql`properties`;
    const keepRows = rowsOf(await tx.execute(sql`SELECT * FROM ${tbl} WHERE id = ${keepId} FOR UPDATE`));
    const mergeRows = rowsOf(await tx.execute(sql`SELECT * FROM ${tbl} WHERE id = ${mergeId} FOR UPDATE`));
    if (!keepRows.length) throw new Error(`${kind} ${keepId} not found`);
    if (!mergeRows.length) throw new Error(`${kind} ${mergeId} not found`);
    const keep = camelRow(keepRows[0]);
    const dup = camelRow(mergeRows[0]);
    if (programOf(keep) !== programOf(dup)) throw new Error("Cannot merge records from different programs");
    const patch = mergeRecordFields(keep, dup, kind);
    // Apply field patch via drizzle table update in caller-agnostic SQL:
    // only whitelisted scalar columns, snake_cased.
    const colMap: Record<string, string> = {
      ownerName: "owner_name", ownerPhone: "owner_phone", ownerEmail: "owner_email",
      assignedTo: "assigned_to", dedupeKey: "dedupe_key", archivedAt: "archived_at",
      doNotCall: "do_not_call", doNotText: "do_not_text", doNotEmail: "do_not_email",
      estimatedValue: "estimated_value", leadSource: "lead_source",
      askingPrice: "asking_price", offerPrice: "offer_price", assignmentFee: "assignment_fee",
      repairCost: "repair_cost", customFields: "custom_fields",
    };
    for (const [k, v] of Object.entries(patch)) {
      const col = colMap[k] || k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
      if (!/^[a-z_]+$/.test(col)) continue;
      if (k === "tags" && Array.isArray(v)) {
        await tx.execute(sql`UPDATE ${tbl} SET tags = ARRAY[${sql.join(v.map((t: any) => sql`${String(t)}`), sql`, `)}]::text[] WHERE id = ${keepId}`);
      } else if (k === "customFields") {
        await tx.execute(sql`UPDATE ${tbl} SET custom_fields = ${JSON.stringify(v)}::jsonb WHERE id = ${keepId}`);
      } else {
        await tx.execute(sql`UPDATE ${tbl} SET ${sql.raw(col)} = ${v} WHERE id = ${keepId}`);
      }
    }
    const children = await existingColumns(tx, kind === "lead" ? LEAD_CHILDREN : OPP_CHILDREN);
    const repointed: Record<string, number> = {};
    for (const [childTable, column] of children) {
      // Unique-constrained children (enrollments, buyer matches): drop the
      // duplicate's rows that would collide with the keeper's first.
      if (childTable === "campaign_enrollments") {
        await tx.execute(sql.raw(
          `DELETE FROM campaign_enrollments d WHERE d.${column} = ${mergeId}
           AND EXISTS (SELECT 1 FROM campaign_enrollments k WHERE k.campaign_id = d.campaign_id AND k.${column} = ${keepId})`));
      }
      if (childTable === "deal_buyer_matches") {
        await tx.execute(sql.raw(
          `DELETE FROM deal_buyer_matches d WHERE d.property_id = ${mergeId}
           AND EXISTS (SELECT 1 FROM deal_buyer_matches k WHERE k.property_id = ${keepId} AND k.buyer_id = d.buyer_id)`));
      }
      const res: any = await tx.execute(sql.raw(
        `UPDATE ${childTable} SET ${column} = ${keepId} WHERE ${column} = ${mergeId}`));
      const n = Number(res?.rowCount ?? res?.rows?.length ?? 0);
      if (n) repointed[childTable] = n;
    }
    // Polymorphic children: tasks + score snapshots.
    const entityTypes = kind === "lead" ? ["lead"] : ["opportunity", "property"];
    for (const et of entityTypes) {
      const t: any = await tx.execute(sql`
        UPDATE tasks SET related_entity_id = ${keepId}
        WHERE related_entity_type = ${et} AND related_entity_id = ${mergeId}`);
      if (t && Number(t.rowCount)) repointed.tasks = (repointed.tasks || 0) + Number(t.rowCount);
      const s: any = await tx.execute(sql`
        UPDATE lead_score_snapshots SET entity_id = ${keepId}
        WHERE entity_type = ${et} AND entity_id = ${mergeId}`);
      if (s && Number(s.rowCount)) repointed.lead_score_snapshots = (repointed.lead_score_snapshots || 0) + Number(s.rowCount);
    }
    await tx.execute(sql`DELETE FROM ${tbl} WHERE id = ${mergeId}`);
    const after = rowsOf(await tx.execute(sql`SELECT * FROM ${tbl} WHERE id = ${keepId}`));
    return { keepId, mergedId: mergeId, table, repointed, record: camelRow(after[0]) };
  });
}

// Per-program intake matching (Dec 29, 2026): the runtime half of
// shared/program-depth.ts. Depth config declares each program's required
// intake fields and pipeline stages; this module is how create paths
// (manual Add Lead, radar intake API, field sync, dialer quick-add)
// collect, validate and persist those fields honestly.
//
// Persistence note: prod still lacks the parked program_slug/custom_fields
// columns (migrations 0110-0118, see server/parked-columns-hotfix.ts), so
// program tagging + program fields are ALSO stored in a JSON envelope in
// the existing `notes` column (same prod-safe pattern as Working Pros)
// and hydrated back onto rows on read. When the columns land, the column
// values win and the envelope is redundant history — never a conflict.
import {
  boardStages, depthForProgram, mainPipeline, mapLegacyStage,
  type ProgramDepth, type StageDef,
} from "./program-depth.js";

/** Canonical intake field -> accepted aliases (body top-level,
 *  body.programFields, or customFields keys). */
export const INTAKE_FIELD_ALIASES: Record<string, string[]> = {
  address: ["address"], city: ["city"], state: ["state"],
  zipCode: ["zipCode", "zip", "zip_code"],
  ownerName: ["ownerName", "name", "title"],
  source: ["source"],
  trade: ["trade"], serviceArea: ["serviceArea", "service_area", "area"],
  permalink: ["permalink", "url"],
  homeownerName: ["homeownerName", "ownerName", "name", "title"],
  utility: ["utility"], monthlyBill: ["monthlyBill", "monthly_bill", "utility_bill", "utilityBill"],
  friendName: ["friendName", "ownerName", "name", "title"],
  directRelationshipBasis: ["directRelationshipBasis", "direct_relationship_basis", "relationship", "relationshipBasis"],
  productFit: ["productFit", "product_interest", "productInterest", "product"],
  disclosureGiven: ["disclosureGiven", "disclosure_given", "disclosure"],
  existingSofiProductCheck: ["existingSofiProductCheck", "existing_sofi_product_check", "existingProductCheck"],
  deviceModel: ["deviceModel", "device_model"],
  issue: ["issue"],
  contact: ["contact", "ownerPhone", "phone", "ownerEmail", "email"],
  merchantIdentity: ["merchantIdentity", "merchant_identity", "ownerName", "name", "title", "merchantName"],
  category: ["category"],
  inventoryPhotos: ["inventoryPhotos", "photos", "inventory_photos"],
  pricing: ["pricing", "price"],
  fulfilmentMethod: ["fulfilmentMethod", "fulfillmentMethod", "fulfilment_method"],
  photos: ["photos", "inventoryPhotos"],
  size: ["size"], grade: ["grade"],
  price: ["price", "pricing"],
  authenticityEvidence: ["authenticityEvidence", "authenticity_evidence"],
  scope: ["scope"], area: ["area", "serviceArea", "service_area"],
  timeline: ["timeline"], budget: ["budget", "budgetSignal"],
  businessName: ["businessName", "business_name", "ownerName", "name", "title"],
  decisionMaker: ["decisionMaker", "decision_maker"],
  currentWebPresence: ["currentWebPresence", "current_site", "currentSite", "current_web_presence"],
  need: ["need"],
  budgetSignal: ["budgetSignal", "budget_signal", "budget"],
};

/** Human labels + input kind for intake fields (Add Lead form). */
export const INTAKE_FIELD_META: Record<string, { label: string; kind: "text" | "number" | "boolean" | "textarea" }> = {
  address: { label: "Address", kind: "text" }, city: { label: "City", kind: "text" },
  state: { label: "State", kind: "text" }, zipCode: { label: "Zip Code", kind: "text" },
  ownerName: { label: "Owner", kind: "text" }, source: { label: "Source", kind: "text" },
  trade: { label: "Trade", kind: "text" }, serviceArea: { label: "Service Area", kind: "text" },
  permalink: { label: "Permalink (source post URL)", kind: "text" },
  homeownerName: { label: "Homeowner Name", kind: "text" },
  utility: { label: "Utility Provider", kind: "text" },
  monthlyBill: { label: "Monthly Utility Bill ($)", kind: "number" },
  friendName: { label: "Friend Name", kind: "text" },
  directRelationshipBasis: { label: "Direct Relationship Basis", kind: "text" },
  productFit: { label: "Product Fit", kind: "text" },
  disclosureGiven: { label: "Disclosure Given (before link shared)", kind: "boolean" },
  existingSofiProductCheck: { label: "Existing SoFi Product Checked", kind: "boolean" },
  deviceModel: { label: "Device Model", kind: "text" }, issue: { label: "Issue", kind: "text" },
  contact: { label: "Contact (phone/email)", kind: "text" },
  merchantIdentity: { label: "Merchant Identity", kind: "text" },
  category: { label: "Category", kind: "text" },
  inventoryPhotos: { label: "Inventory Photos (links/notes)", kind: "textarea" },
  pricing: { label: "Pricing", kind: "text" },
  fulfilmentMethod: { label: "Fulfilment Method", kind: "text" },
  photos: { label: "Photos (links/notes)", kind: "textarea" },
  size: { label: "Size", kind: "text" }, grade: { label: "Condition Grade", kind: "text" },
  price: { label: "Price ($)", kind: "number" },
  authenticityEvidence: { label: "Authenticity Evidence", kind: "textarea" },
  scope: { label: "Scope", kind: "textarea" }, area: { label: "Area", kind: "text" },
  timeline: { label: "Timeline", kind: "text" }, budget: { label: "Budget", kind: "text" },
  businessName: { label: "Business Name", kind: "text" },
  decisionMaker: { label: "Decision Maker", kind: "text" },
  currentWebPresence: { label: "Current Web Presence", kind: "text" },
  need: { label: "Need", kind: "textarea" },
  budgetSignal: { label: "Budget Signal", kind: "text" },
};

const present = (v: unknown): boolean =>
  v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

/** Disclosure is a hard gate: only an affirmative value satisfies it.
 *  Other boolean checks (e.g. existing-product check) are satisfied by
 *  an explicit true OR false — the check was performed either way. */
function fieldSatisfied(field: string, v: unknown): boolean {
  if (!present(v)) return false;
  if (field === "disclosureGiven")
    return v === true || ["true", "yes", "1"].includes(String(v).trim().toLowerCase());
  return true;
}

/** Collect canonical program intake fields from a create payload:
 *  top-level body, body.programFields, and customFields (via aliases).
 *  Only depth-required fields plus explicit programFields keys are kept —
 *  arbitrary body keys never leak into the record. */
export function collectProgramFields(
  slug: string,
  body: Record<string, any> | null | undefined,
  customFields?: Record<string, any> | null,
): Record<string, unknown> {
  const b = body || {};
  const programFields = (b.programFields && typeof b.programFields === "object" && !Array.isArray(b.programFields))
    ? b.programFields : {};
  const cf = customFields ?? (b.customFields && typeof b.customFields === "object" ? b.customFields : {});
  const depth = depthForProgram(slug);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(programFields)) if (present(v)) out[k] = v;
  for (const field of depth?.intake.requiredFields || []) {
    if (fieldSatisfied(field, out[field])) continue;
    for (const alias of INTAKE_FIELD_ALIASES[field] || [field]) {
      const v = present(programFields[alias]) ? programFields[alias]
        : present(b[alias]) ? b[alias]
        : present(cf?.[alias]) ? cf[alias] : undefined;
      if (fieldSatisfied(field, v)) { out[field] = v; break; }
      if (present(v) && out[field] === undefined) out[field] = v; // keep explicit false for the record
    }
  }
  return out;
}

/** Fill custom-field values from the same fact entered once as a program
 *  intake field. Required custom fields (shared/programs.ts) mirror the
 *  intake required fields under snake_case keys (service_area,
 *  merchant_identity, disclosure_given, …); a caller who supplied the
 *  canonical intake field (serviceArea, merchantIdentity,
 *  disclosureGiven) must not be rejected for omitting the duplicate
 *  snake_case copy. Explicit customFields always win; only defs for the
 *  entity are filled, so unknown keys are never invented. */
export function fillCustomFieldsFromProgramFields(
  defs: Array<{ entity: string; key: string; type?: string }> | null | undefined,
  entity: string,
  values: Record<string, any> | null | undefined,
  body: Record<string, any> | null | undefined,
  programFields: Record<string, unknown> | null | undefined,
): Record<string, any> {
  const out: Record<string, any> = { ...(values || {}) };
  const b = body || {};
  const pf = programFields || {};
  for (const def of defs || []) {
    if (def.entity !== entity || present(out[def.key])) continue;
    // Canonical intake fields whose alias list contains this def key,
    // plus the def key itself as a top-level/programFields key.
    const candidates = [def.key];
    for (const [canonical, aliases] of Object.entries(INTAKE_FIELD_ALIASES))
      if (aliases.includes(def.key) || canonical === def.key) candidates.push(canonical, ...aliases);
    for (const c of candidates) {
      const v = present(pf[c]) ? pf[c] : present(b[c]) ? b[c]
        : present((b.programFields || {})[c]) ? b.programFields[c] : undefined;
      // A free-text intake value ("$250 ok") must not poison a numeric
      // custom field; explicit customFields are still validated strictly.
      if (present(v) && (def.type === "number" || def.type === "money")
        && !Number.isFinite(Number(String(v).replace(/[$,]/g, "")))) continue;
      if (present(v)) { out[def.key] = v; break; }
    }
  }
  return out;
}

export function missingRequiredIntakeFields(
  slug: string,
  body: Record<string, any> | null | undefined,
  customFields?: Record<string, any> | null,
): string[] {
  const depth = depthForProgram(slug);
  if (!depth) return [];
  const fields = collectProgramFields(slug, body, customFields);
  return depth.intake.requiredFields.filter(f => !fieldSatisfied(f, fields[f]));
}

export function firstStageForProgram(slug: string): string {
  const depth = depthForProgram(slug);
  if (!depth) return "new";
  return mainPipeline(depth).stages[0]?.key || "new";
}

/** Board stages for a program (see boardStages in program-depth). */
export function boardStagesForProgram(slug: string): StageDef[] {
  const depth = depthForProgram(slug);
  return depth ? boardStages(depth) : [];
}

export function allProgramStageKeys(slug: string): string[] {
  const depth = depthForProgram(slug);
  if (!depth) return [];
  return [...new Set(depth.pipelines.flatMap(p => p.stages.map(st => st.key)))];
}

/** Validate/normalize a create-stage for a program. Absent -> first stage
 *  of the main (or first lane) pipeline. A legacy key maps onto the
 *  program vocabulary. Anything else is rejected, never silently stored. */
export function resolveProgramStage(
  slug: string,
  rawStage: unknown,
): { ok: true; stage: string } | { ok: false; error: string } {
  const depth = depthForProgram(slug);
  const raw = String(rawStage || "").trim().toLowerCase();
  if (!depth) return { ok: true, stage: raw || "lead" };
  if (!raw) return { ok: true, stage: firstStageForProgram(slug) };
  if (allProgramStageKeys(slug).includes(raw)) return { ok: true, stage: raw };
  const mapped = mapLegacyStage(depth, raw);
  if (mapped) return { ok: true, stage: mapped };
  return { ok: false, error: `Stage "${raw}" is not a ${slug} pipeline stage (${allProgramStageKeys(slug).join(", ")})` };
}

const PROGRAM_SHORT_LABEL: Record<string, string> = {
  "wholesaling": "Wholesaling", "working-pros": "Working Pros", "solar": "Solar",
  "sofi-referrals": "SoFi Referral", "tech-devices": "Tech & Devices",
  "merchant-world": "Merchant World", "wear-goods": "Wear & Goods",
  "home-build": "Home & Build", "digital-services": "Digital Services",
};

/** Honest NOT-NULL identity for the property-shaped leads table.
 *  A real address is kept as-is. Without one, the address column carries
 *  a labelled intake title ("[Solar intake] Jane Doe") and city/state/zip
 *  carry explicit not-provided markers — never a fabricated place
 *  (no Unknown/FL/00000 persisted as if real). */
export function leadIdentityForProgram(
  slug: string,
  body: Record<string, any> | null | undefined,
  fields: Record<string, unknown> = {},
): { address: string; city: string; state: string; zipCode: string; ownerName: string; hasRealAddress: boolean; title: string } {
  const b = body || {};
  const label = PROGRAM_SHORT_LABEL[slug] || slug;
  const name = String(
    b.ownerName || fields.homeownerName || fields.friendName || fields.merchantIdentity
    || fields.businessName || b.name || b.title || fields.ownerName || "",
  ).trim();
  const descriptor = name
    || String(fields.deviceModel || "").trim()
    || [fields.grade, fields.size].filter(Boolean).join(" ")
    || String(fields.trade || fields.category || fields.scope || "").trim()
    || String(b.ownerPhone || b.phone || fields.contact || "").trim();
  const title = descriptor || "name not provided";
  const rawAddress = String(b.address || fields.address || "").trim();
  const hasRealAddress = rawAddress.length > 0 && !rawAddress.startsWith("[");
  const stateRaw = String(b.state || fields.state || "").trim().toUpperCase();
  return {
    address: (hasRealAddress ? rawAddress : `[${label} intake] ${title}`).slice(0, 255),
    city: (String(b.city || fields.city || "").trim() || "Not provided").slice(0, 100),
    state: /^[A-Z]{2}$/.test(stateRaw) ? stateRaw : "--",
    zipCode: (String(b.zipCode || b.zip || fields.zipCode || "").trim() || "n/a").slice(0, 10),
    ownerName: (name || `[${label} intake — name not provided]`).slice(0, 255),
    hasRealAddress,
    title,
  };
}

// ── Notes-envelope persistence (parked-columns prod-safe) ────────────────
export type ProgramEnvelope = {
  programSlug: string;
  fields?: Record<string, unknown>;
  customFields?: Record<string, unknown>;
  source?: string;
  externalId?: string | null;
  permalink?: string | null;
  score?: unknown;
  missingRequired?: string[];
  /** Identity fields that are labelled not-provided markers, not real data. */
  placeholders?: string[];
  quickAdd?: boolean;
  intake?: boolean;
};

function parseNotesJson(notes: unknown): Record<string, any> | null {
  if (typeof notes !== "string") return null;
  const t = notes.trim();
  if (!t.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(t);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch { return null; }
}

/** Merge a program envelope into a notes value without destroying user
 *  text: plain-text notes are preserved under userNotes. */
export function withProgramEnvelope(notes: unknown, envelope: ProgramEnvelope): string {
  const existing = parseNotesJson(notes);
  if (existing) return JSON.stringify({ ...existing, programIntake: envelope });
  const text = typeof notes === "string" ? notes.trim() : "";
  return JSON.stringify(text ? { programIntake: envelope, userNotes: text } : { programIntake: envelope });
}

export function readProgramEnvelope(row: any): ProgramEnvelope | null {
  const parsed = parseNotesJson(row?.notes);
  const env = parsed?.programIntake;
  if (env && typeof env === "object" && typeof env.programSlug === "string") return env as ProgramEnvelope;
  // Legacy intake rows (pre-envelope) stored a flat JSON notes object.
  if (parsed && typeof parsed.programSlug === "string")
    return { programSlug: parsed.programSlug, intake: Boolean(parsed.intake),
      externalId: parsed.externalId ?? null, permalink: parsed.permalink ?? null, score: parsed.score ?? null };
  // Tag fallback: program:<slug> (leads.tags exists in prod).
  const tag = Array.isArray(row?.tags) ? row.tags.find((t: any) => String(t).startsWith("program:")) : null;
  if (tag) return { programSlug: String(tag).slice("program:".length) };
  return null;
}

/** Hydrate programSlug/customFields/programFields from the envelope when
 *  the parked columns are absent (fillParkedFields defaults every prod
 *  row to wholesaling/{}). Real column values always win. */
export function hydrateProgramRow<T>(row: T): T {
  if (!row || typeof row !== "object") return row;
  const env = readProgramEnvelope(row);
  if (!env) return row;
  const out: any = { ...(row as any) };
  if (!out.programSlug || out.programSlug === "wholesaling") out.programSlug = env.programSlug;
  const columnCf = out.customFields && typeof out.customFields === "object" ? out.customFields : {};
  out.customFields = { ...(env.customFields || {}), ...columnCf };
  if (env.fields && Object.keys(env.fields).length) out.programFields = env.fields;
  if (env.missingRequired?.length) out.intakeMissingRequired = env.missingRequired;
  return out;
}

export function hydrateProgramRows<T>(rows: T[]): T[] {
  return (rows || []).map(r => hydrateProgramRow(r));
}

/** Program tag stored on leads.tags so prod list filtering works without
 *  the parked program_slug column. */
export function programTag(slug: string): string { return `program:${slug}`; }

export function withProgramTag(tags: unknown, slug: string): string[] {
  const list = Array.isArray(tags) ? tags.map(String) : [];
  const cleaned = list.filter(t => !t.startsWith("program:"));
  return slug && slug !== "wholesaling" ? [...cleaned, programTag(slug)] : cleaned;
}

export type { ProgramDepth };

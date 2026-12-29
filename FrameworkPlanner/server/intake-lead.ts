// Radar/API intake lead construction (POST /api/intake/leads).
//
// Fixes the validate-then-discard bug: per-program required fields were
// checked at the door, then dropped unless the caller duplicated them into
// customFields, and the row was written as a fabricated wholesaling
// property (city "Unknown", state "FL", zip "00000", status "new" for
// every program).
//
// Now:
//  - Validated program fields persist under their canonical names in
//    customFields (merged over caller-validated custom fields) AND in the
//    notes JSON envelope (notes.programFields). The envelope matters while
//    custom_fields is a parked column in prod (parked-columns-hotfix.ts
//    strips it on insert) — the envelope is the prod-safe copy until
//    migrations 0110-0118 apply, after which both hold the same fields.
//  - No fabricated identity. leads.address/city/state/zip_code/owner_name
//    are NOT NULL, but empty strings satisfy NOT NULL honestly: unknown
//    city/state/zip stay "" (never "Unknown"/"FL"/"00000"), which also
//    keeps propertyIdentityKey null so the intake dedupe key survives.
//    address/owner_name fall back to an explicit intake title
//    ("[<slug> intake <externalId> — no address supplied]" /
//    "<slug> intake <externalId>") — a label, not an invented person or
//    property — and notes.placeholders names every fallback used.
//  - status is the program's main-pipeline entry stage (solar door_lead,
//    tech inquiry, merchant placed, …), not "new" for every program.
//    Wholesaling keeps its legacy lead status "new" (maps to entry stage
//    "lead" in counts); Working Pros' entry stage is "new" by definition.
import { depthForProgram, mainPipeline } from "../shared/program-depth.js";

/** Canonical intake field -> accepted caller aliases (first present wins). */
export const INTAKE_FIELD_ALIASES: Record<string, string[]> = {
  address: ["address"], city: ["city"], state: ["state"], zipCode: ["zipCode", "zip"],
  ownerName: ["ownerName", "name", "title"],
  trade: ["trade"], serviceArea: ["serviceArea", "area"], permalink: ["permalink", "url"],
  homeownerName: ["homeownerName", "name", "title"],
  utility: ["utility"], monthlyBill: ["monthlyBill"],
  friendName: ["friendName", "name", "title"],
  directRelationshipBasis: ["directRelationshipBasis"],
  productFit: ["productFit", "product_interest"],
  disclosureGiven: ["disclosureGiven"],
  existingSofiProductCheck: ["existingSofiProductCheck"],
  deviceModel: ["deviceModel", "device_model"], issue: ["issue"],
  contact: ["contact", "ownerPhone", "phone", "ownerEmail", "email"],
  merchantIdentity: ["merchantIdentity", "name", "title"], category: ["category"],
  inventoryPhotos: ["inventoryPhotos", "photos"],
  pricing: ["pricing", "price"], fulfilmentMethod: ["fulfilmentMethod"],
  photos: ["photos", "inventoryPhotos"],
  size: ["size"], grade: ["grade"], price: ["price", "pricing"],
  authenticityEvidence: ["authenticityEvidence"],
  scope: ["scope"], area: ["area", "serviceArea"], timeline: ["timeline"], budget: ["budget"],
  businessName: ["businessName", "name", "title"], decisionMaker: ["decisionMaker"],
  currentWebPresence: ["currentWebPresence", "current_site"],
  need: ["need"], budgetSignal: ["budgetSignal", "budget"],
};

function present(v: unknown): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true; // numbers/booleans (incl. false disclosure flags) count
}

function fieldValue(
  body: Record<string, any>,
  customFields: Record<string, any>,
  canonical: string,
): unknown {
  for (const alias of INTAKE_FIELD_ALIASES[canonical] || [canonical]) {
    if (present(body[alias])) return body[alias];
    if (present(customFields[alias])) return customFields[alias];
  }
  return undefined;
}

/** Required fields still missing after alias resolution (422 list). */
export function missingIntakeFields(
  programSlug: string,
  body: Record<string, any>,
  customFields: Record<string, any> = {},
): string[] {
  const depth = depthForProgram(programSlug);
  if (!depth) return [];
  // "source" is a required field for working-pros and is validated
  // separately by the route; it resolves through the same alias path.
  return depth.intake.requiredFields.filter(
    (f) => !present(fieldValue(body, customFields, f) ?? body[f]),
  );
}

/** JSON-safe copy of a program field value; long strings capped. */
function persistable(v: unknown): unknown {
  if (typeof v === "string") return v.slice(0, 2000);
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.slice(0, 50).map(persistable);
  return undefined; // objects/functions are not persisted as program fields
}

/**
 * Every known program field the caller supplied, under canonical names.
 * Required fields are guaranteed present by missingIntakeFields; optional
 * known fields (city/state/zip, budget, …) ride along when supplied.
 * Arbitrary caller keys are never copied.
 */
export function collectProgramFields(
  body: Record<string, any>,
  customFields: Record<string, any> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const canonical of Object.keys(INTAKE_FIELD_ALIASES)) {
    const v = persistable(fieldValue(body, customFields, canonical));
    if (v !== undefined) out[canonical] = v;
  }
  return out;
}

/** Main-pipeline entry stage; wholesaling keeps legacy lead status "new". */
export function intakeEntryStatus(programSlug: string): string {
  if (programSlug === "wholesaling") return "new";
  const depth = depthForProgram(programSlug);
  return depth ? mainPipeline(depth).stages[0].key : "new";
}

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export function buildIntakeLead(input: {
  programSlug: string;
  source: string;
  externalId: string;
  dedupeKey: string;
  body: Record<string, any>;
  /** Caller custom fields already validated against program defs. */
  customFields?: Record<string, any>;
}) {
  const { programSlug, source, externalId, dedupeKey, body } = input;
  const cf = input.customFields || {};
  const programFields = collectProgramFields(body, cf);
  const placeholders: string[] = [];

  // Identity/title: the program's own identity field first, never invented.
  const identity =
    str(body.ownerName, 255) || str(body.homeownerName, 255) ||
    str(body.friendName, 255) || str(body.merchantIdentity, 255) ||
    str(body.businessName, 255) || str(body.decisionMaker, 255) ||
    str(body.name, 255) || str(body.title, 255);
  const ownerName = identity || `${programSlug} intake ${externalId}`.slice(0, 255);
  if (!identity) placeholders.push("ownerName");

  const serviceArea = str(body.serviceArea || body.area, 255);
  const address =
    str(body.address, 255) || serviceArea || str(body.title, 255) || str(body.name, 255) ||
    `[${programSlug} intake ${externalId} — no address supplied]`.slice(0, 255);
  if (!str(body.address, 255)) placeholders.push("address");

  const city = str(body.city, 100); // "" = unknown, honestly
  if (!city) placeholders.push("city");
  const rawState = str(body.state, 2).toUpperCase();
  const state = /^[A-Z]{2}$/.test(rawState) ? rawState : "";
  if (!state) placeholders.push("state");
  const zipCode = str(body.zipCode || body.zip, 10);
  if (!zipCode) placeholders.push("zipCode");

  const status = intakeEntryStatus(programSlug);
  return {
    address,
    city,
    state,
    zipCode,
    ownerName,
    ownerPhone: body.ownerPhone || body.phone || null,
    ownerEmail: body.ownerEmail || body.email || null,
    source,
    programSlug,
    dedupeKey,
    status,
    // Canonical program fields win over same-named caller custom fields:
    // they are the validated values.
    customFields: { ...cf, ...programFields },
    notes: JSON.stringify({
      intake: true,
      externalId,
      permalink: body.permalink || body.url || null,
      score: body.score ?? null,
      programSlug,
      source,
      entryStage: status,
      programFields,
      ...(placeholders.length ? { placeholders } : {}),
    }),
  };
}

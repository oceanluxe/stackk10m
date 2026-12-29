import {
  estimateArv, computeFeeRoom,
  type ArvEstimate, type CompInput, type CompSubject, type FeeRoom,
} from "../../../shared/comps-engine.js";
export type { ArvEstimate, CompInput, CompSubject, FeeRoom };

export type CompRecord = {
  price: number;
  beds: number;
  baths: number;
  sqft: number;
  soldDate: string;
  distance: number;
  status: "sold" | "active";
};

export interface CompProvider {
  name: string;
  getComps(input: { address: string; city: string; state: string; zipCode: string }): Promise<{ comps: CompRecord[]; raw: unknown }>;
}



// Comps come from the app's own properties table (real sold/rented records
// via /api/opportunities/:id/comps/pull); no external fabricator exists.
// The former MockCompProvider (hash-seeded fake prices) has been deleted.
export function getCompProvider(): CompProvider {
  throw new Error(
    "No external comps provider is configured. Comps are computed from real sold/rented properties in the database via POST /api/opportunities/:id/comps/pull.",
  );
}


// ── Own-code ARV over records already in the system ─────────────────────────
// Adapter for DB property rows / comp-snapshot rows (snake_case or camelCase)
// into the comps engine. Coordinator wiring for comps/pull:
//   const { estimate, feeRoom } = estimateArvFromPropertyRows(subject, saleRows, {...});
//   res.json({ avgArv, arvEst: estimate, feeRoom, ... })  // keep avgArv legacy
function rowNum(r: Record<string, any>, keys: string[]): number | null {
  for (const k of keys) {
    const v = r[k];
    if (v === null || v === undefined || v === "") continue;
    const n = typeof v === "number" ? v : Number(String(v).replace(/[$,]/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function propertyRowsToCompInputs(rows: Array<Record<string, any>>): CompInput[] {
  return rows.map((r) => ({
    id: r.id != null ? String(r.id) : r.compPropertyId != null ? String(r.compPropertyId) : null,
    address: r.address ?? null,
    soldPrice: rowNum(r, ["soldPrice", "sold_price"]),
    listPrice: rowNum(r, ["askingPrice", "asking_price", "listPrice", "price"]),
    status: r.isRentalComp ? "sold" : (["sold", "active", "pending"].includes(String(r.status || "").toLowerCase())
      ? String(r.status).toLowerCase() as CompInput["status"] : "sold"),
    sqft: rowNum(r, ["sqft"]),
    beds: rowNum(r, ["beds"]),
    baths: rowNum(r, ["baths"]),
    yearBuilt: rowNum(r, ["yearBuilt", "year_built"]),
    distanceMi: rowNum(r, ["distanceMiles", "distanceMi", "distance_miles"]),
    soldDate: r.soldDate ?? r.sold_date ?? null,
    source: "properties_table",
  }));
}

export function subjectFromPropertyRow(r: Record<string, any>): CompSubject {
  return {
    sqft: rowNum(r, ["sqft"]),
    beds: rowNum(r, ["beds"]),
    baths: rowNum(r, ["baths"]),
    yearBuilt: rowNum(r, ["yearBuilt", "year_built"]),
    propertyType: r.propertyType ?? r.property_type ?? null,
  };
}

export function estimateArvFromPropertyRows(
  subject: CompSubject,
  rows: Array<Record<string, any>>,
  opts: { now?: Date; repairs?: number | null; assignmentFee?: number | null; listPrice?: number | null } = {},
): { estimate: ArvEstimate; feeRoom: FeeRoom } {
  const estimate = estimateArv(subject, propertyRowsToCompInputs(rows), { now: opts.now });
  const feeRoom = computeFeeRoom({
    arv: estimate.value,
    arvLow: estimate.low,
    repairs: opts.repairs ?? null,
    assignmentFee: opts.assignmentFee ?? null,
    listPrice: opts.listPrice ?? null,
  });
  return { estimate, feeRoom };
}

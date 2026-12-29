// Tech & Devices inventory (Dec 16, 2026). Supplier: Logical Wireless,
// dropship, no inventory held. Seed prices are PUBLIC listed prices checked
// 2026-12-15 (corroborated 2026-12-16) — account/wholesale cost is
// UNVERIFIED, and bare screen-part cost is login/quote-walled (screen rows
// are replacement-SERVICE prices, comp only). No invented prices: rows
// without a verified public price are flagged, not seeded. Retail markup
// is owner-set (null until the owner sets it).
import { INVENTORY_SEED as seed } from "./inventory-seed.js";

export type InventoryCategory = "device" | "part" | "screen";
export type InventoryItem = {
  sku: string; name: string; category: InventoryCategory; model: string;
  supplier: string; programSlug: string;
  costLowUsd: number; costHighUsd: number;
  priceType: "public_listed_price" | "screen_replacement_service_comp";
  accountCostVerified: boolean; partCostVerified: boolean | null;
  sourceUrl: string; dateChecked: string;
  stockState: "dropship_supplier"; quantityHeld: number;
  retailMarkupPercent: number | null; notes: string;
};
export type FlaggedPrice = {
  item: string; category: string; model: string; reason: string;
  sourceUrl: string; dateChecked: string;
};

export const INVENTORY_SUPPLIER = "Logical Wireless";
export const REPAIR_LABOR_RATE_USD_PER_HOUR = 45;
export const INVENTORY_HONESTY: string = (seed as any).honesty;
export const INVENTORY_ITEMS: InventoryItem[] = (seed as any).items as InventoryItem[];
export const INVENTORY_FLAGGED_UNVERIFIED: FlaggedPrice[] = (seed as any).flaggedUnverified as FlaggedPrice[];

/** Exact owner-supplied list needed to unlock real margins. */
export const OWNER_SUPPLIED_PRICE_LIST = [
  "Logical Wireless account/wholesale cost per device/part (is public list the cost, or is there an account discount?) — login/quote required",
  "Bare screen/display part cost by model (login/quote-walled; public rows are replacement-service comp only)",
  "Retail markup rule (flat %, flat $, or per-category/per-model) — retail prices are not set until owner sets markup",
  "Shipping pass-through: who pays supplier shipping (USPS, 1–2d processing + 3–5d transit, calculated at checkout), and is it in the customer price?",
  "Catalog scope: Tech & Devices core only, or also MacBook/laptops/printers the supplier sells?",
  "Prices for flagged UNVERIFIED rows: iPhone SE 3, iPad Air 5, Samsung Galaxy Tab A8, iPhone Premium Quality Glass (10PK)",
];

export function inventoryBySku(sku: string): InventoryItem | null {
  return INVENTORY_ITEMS.find(i => i.sku === sku) || null;
}
export function searchInventory(input: { q?: string; category?: string; limit?: number; offset?: number } = {}) {
  const q = String(input.q || "").trim().toLowerCase();
  const category = String(input.category || "").trim().toLowerCase();
  const filtered = INVENTORY_ITEMS.filter(i =>
    (!category || i.category === category) &&
    (!q || `${i.sku} ${i.name} ${i.model} ${i.category}`.toLowerCase().includes(q)));
  const offset = Math.max(0, input.offset || 0);
  const limit = Math.min(500, Math.max(1, input.limit || 100));
  return { total: filtered.length, items: filtered.slice(offset, offset + limit) };
}

/** Retail price exists only after the owner sets a markup. Never invented. */
export function retailPrice(item: InventoryItem, markupPercent: number | null | undefined) {
  const markup = markupPercent ?? item.retailMarkupPercent;
  if (markup === null || markup === undefined || !Number.isFinite(markup)) return null;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    markupPercent: markup,
    retailLowUsd: round(item.costLowUsd * (1 + markup / 100)),
    retailHighUsd: round(item.costHighUsd * (1 + markup / 100)),
    basis: item.priceType === "screen_replacement_service_comp"
      ? "Markup on replacement-service comp — NOT a part-cost retail price"
      : "Markup on public listed price — account cost UNVERIFIED",
  };
}

/**
 * Repair quote: labor $45/hr + screen part by model. If the bare part cost
 * is not owner-supplied, the quote is explicitly incomplete — the public
 * replacement-service price is shown as comp only, never as part cost.
 */
export function repairQuote(input: { model: string; laborHours: number; partCostUsd?: number | null }) {
  const laborHours = Number(input.laborHours);
  if (!Number.isFinite(laborHours) || laborHours < 0)
    return { ok: false as const, error: "laborHours must be a non-negative number" };
  const laborUsd = Math.round(laborHours * REPAIR_LABOR_RATE_USD_PER_HOUR * 100) / 100;
  const screenComp = INVENTORY_ITEMS.find(i =>
    i.category === "screen" && i.model.toLowerCase() === String(input.model || "").trim().toLowerCase()) || null;
  const partCost = input.partCostUsd === null || input.partCostUsd === undefined ? null : Number(input.partCostUsd);
  if (partCost !== null && (!Number.isFinite(partCost) || partCost < 0))
    return { ok: false as const, error: "partCostUsd must be a non-negative number" };
  return {
    ok: true as const,
    model: input.model,
    laborRateUsdPerHour: REPAIR_LABOR_RATE_USD_PER_HOUR,
    laborHours, laborUsd,
    partCostUsd: partCost,
    partCostVerified: partCost !== null,
    totalUsd: partCost === null ? null : Math.round((laborUsd + partCost) * 100) / 100,
    complete: partCost !== null,
    screenServiceComp: screenComp
      ? { sku: screenComp.sku, servicePriceUsd: screenComp.costLowUsd, sourceUrl: screenComp.sourceUrl, dateChecked: screenComp.dateChecked,
          note: "Logical Wireless replacement-service price (comp only) — bare part cost is login/quote-walled and UNVERIFIED" }
      : null,
    warning: partCost === null
      ? "Quote incomplete: bare screen-part cost by model is owner-supplied (login/quote-walled). Do not quote a total until part cost is confirmed."
      : null,
  };
}

export function inventorySummary(markups: Record<string, number> = {}) {
  const byCategory: Record<string, number> = {};
  for (const i of INVENTORY_ITEMS) byCategory[i.category] = (byCategory[i.category] || 0) + 1;
  return {
    supplier: INVENTORY_SUPPLIER,
    programSlug: "tech-devices",
    stockState: "dropship_supplier" as const,
    quantityHeld: 0,
    laborRateUsdPerHour: REPAIR_LABOR_RATE_USD_PER_HOUR,
    totalSeeded: INVENTORY_ITEMS.length,
    byCategory,
    publicListedPrices: INVENTORY_ITEMS.filter(i => i.priceType === "public_listed_price").length,
    screenServiceCompPrices: INVENTORY_ITEMS.filter(i => i.priceType === "screen_replacement_service_comp").length,
    accountCostVerified: false,
    partCostVerified: false,
    flaggedUnverified: INVENTORY_FLAGGED_UNVERIFIED,
    ownerSuppliedNeeded: OWNER_SUPPLIED_PRICE_LIST,
    markupsSet: Object.keys(markups).length,
    honesty: INVENTORY_HONESTY,
  };
}

import { describe, it, expect } from "vitest";
import { drizzle } from "drizzle-orm/neon-serverless";
import { eq, getTableColumns, getTableName } from "drizzle-orm";
import {
  PARKED_FIELDS,
  leadsProd,
  propertiesProd,
  campaignsProd,
  campaignEnrollmentsProd,
  campaignDeliveriesProd,
  contractsProd,
  tasksProd,
  buyersProd,
  stripParkedFields,
  fillParkedFields,
  fillParkedRows,
  parkedProgramSlugWhere,
} from "../server/parked-columns-hotfix";
import {
  leads,
  properties,
  campaigns,
  campaignEnrollments,
  campaignDeliveries,
  contracts,
  tasks,
  buyers,
} from "../server/shared-schema";

/**
 * PARKED-COLUMNS-HOTFIX: migrations 0110-0118 are parked, so prod lacks
 * those columns while the schema declares them. The *Prod table clones
 * must generate SQL naming only prod-existing columns; if a future
 * drizzle upgrade breaks the clone mechanism, these tests fail loudly
 * instead of prod failing silently.
 */

// DB column names that only exist in parked migrations.
const PARKED_DB_COLUMNS = [
  "owner_mailing_address",
  "owner_mailing_city",
  "owner_mailing_state",
  "owner_mailing_zip",
  "last_sale_date",
  "last_sale_price",
  "owner_type",
  "enrichment_provenance",
  "relas_confidence",
  "relas_reasons",
  "relas_scored_at",
  "program_slug",
  "custom_fields",
  "assignment_fee",
  "offer_price",
  "mailing_address",
  "property_address",
  "pdf_document_id",
  "pdf_storage_key",
  "pdf_sha256",
  "pdf_base64",
  "marked_at",
  "mark_note",
  "scheduled_for",
  "returned_reason",
  "replied_at",
];

const db: any = drizzle("postgres://u:p@localhost:5432/x" as any);

const TABLES: Array<[string, any, any]> = [
  ["leads", leads, leadsProd],
  ["properties", properties, propertiesProd],
  ["campaigns", campaigns, campaignsProd],
  ["campaignEnrollments", campaignEnrollments, campaignEnrollmentsProd],
  ["campaignDeliveries", campaignDeliveries, campaignDeliveriesProd],
  ["contracts", contracts, contractsProd],
  ["tasks", tasks, tasksProd],
  ["buyers", buyers, buyersProd],
];

describe("parked-columns hotfix table clones", () => {
  it.each(TABLES)("%s clone keeps table name and drops parked columns", (_name, orig, prod) => {
    expect(getTableName(prod)).toBe(getTableName(orig));
    const prodCols = Object.keys(getTableColumns(prod));
    const origCols = Object.keys(getTableColumns(orig));
    for (const field of PARKED_FIELDS[_name as keyof typeof PARKED_FIELDS]) {
      expect(origCols).toContain(field);
      expect(prodCols).not.toContain(field);
    }
    // No non-parked column is lost.
    expect(prodCols.sort()).toEqual(
      origCols.filter((c) => !(PARKED_FIELDS[_name as keyof typeof PARKED_FIELDS] as readonly string[]).includes(c)).sort(),
    );
  });

  it.each(TABLES)("%s select-all/insert/returning SQL names no parked column", (_name, _orig, prod) => {
    const selectSql = db.select().from(prod).toSQL().sql;
    const insertSql = db.insert(prod).values({}).returning().toSQL().sql;
    for (const col of PARKED_DB_COLUMNS) {
      expect(selectSql).not.toContain(`"${col}"`);
      expect(insertSql).not.toContain(`"${col}"`);
    }
  });

  it("properties clone also drops parked owner_name/relas_score; leads keeps both", () => {
    const propSql = db.select().from(propertiesProd).toSQL().sql;
    expect(propSql).not.toContain('"owner_name"');
    expect(propSql).not.toContain('"relas_score"');
    const leadSql = db.select().from(leadsProd).toSQL().sql;
    expect(leadSql).toContain('"owner_name"');
    expect(leadSql).toContain('"relas_score"');
  });

  it("where clauses referencing original table columns still qualify correctly", () => {
    const sqlText = db.select().from(leadsProd).where(eq(leads.id, 1)).toSQL().sql;
    expect(sqlText).toContain('from "leads" where "leads"."id" = $1');
  });

  it("insert/update payloads carrying parked keys do not emit them", () => {
    const insertSql = db
      .insert(leadsProd)
      .values({ address: "a", city: "c", state: "FL", zipCode: "1", ownerName: "o", programSlug: "x", ownerMailingAddress: "y" })
      .returning()
      .toSQL().sql;
    expect(insertSql).not.toContain("program_slug");
    expect(insertSql).not.toContain("owner_mailing_address");
    const updateSql = db
      .update(propertiesProd)
      .set({ status: "x", mao: "1", programSlug: "y" })
      .where(eq(properties.id, 1))
      .returning()
      .toSQL().sql;
    expect(updateSql).toContain('"status"');
    expect(updateSql).not.toContain('"mao"');
    expect(updateSql).not.toContain("program_slug");
  });

  it("original schema tables are untouched (revert = delete hotfix)", () => {
    expect(Object.keys(getTableColumns(leads))).toContain("programSlug");
    expect(Object.keys(getTableColumns(properties))).toContain("ownerMailingAddress");
  });
});

describe("stripParkedFields / fillParkedFields", () => {
  it("strips only parked keys and does not mutate the input", () => {
    const input = { id: 1, status: "new", programSlug: "x", ownerMailingAddress: "y", customFields: { a: 1 } };
    const out = stripParkedFields("leads", input);
    expect(out).toEqual({ id: 1, status: "new" });
    expect(input.programSlug).toBe("x");
  });

  it("fills parked keys with null except migration defaults", () => {
    const row: any = fillParkedFields("leads", { id: 1, status: "new" });
    expect(row.ownerMailingAddress).toBeNull();
    expect(row.relasConfidence).toBeNull();
    expect(row.programSlug).toBe("wholesaling");
    expect(row.customFields).toEqual({});
    expect(row.status).toBe("new");
  });

  it("never overwrites existing values and gives each row its own customFields", () => {
    const rows: any[] = fillParkedRows("properties", [
      { id: 1, programSlug: "tech-devices", customFields: { a: 1 } },
      { id: 2 },
    ]);
    expect(rows[0].programSlug).toBe("tech-devices");
    expect(rows[0].customFields).toEqual({ a: 1 });
    rows[1].customFields.b = 2;
    expect(rows[0].customFields).toEqual({ a: 1 });
  });

  it("passes through null/undefined rows", () => {
    expect(fillParkedFields("leads", null)).toBeNull();
    expect(fillParkedFields("leads", undefined)).toBeUndefined();
  });
});

describe("parkedProgramSlugWhere", () => {
  it("wholesaling matches all prod rows, other programs match none", () => {
    const render = (slug: string) =>
      db.select({ id: leads.id }).from(leadsProd).where(parkedProgramSlugWhere(slug)).toSQL().sql;
    expect(render("wholesaling")).toContain("where true");
    expect(render("tech-devices")).toContain("where false");
    expect(render("")).toContain("where false");
  });
});

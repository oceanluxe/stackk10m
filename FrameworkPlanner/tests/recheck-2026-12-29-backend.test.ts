import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { PgDialect } from "drizzle-orm/pg-core";
import { SEED_PROGRAMS, seedProgram } from "../shared/programs";
import { depthForProgram, findStage, validateStageAdvance } from "../shared/program-depth";
import { SEED_PROGRAM_DEFINITIONS } from "../shared/program-definitions";
import { parkedProgramStageCountQueries } from "../server/parked-columns-hotfix";
import { publicProgramSummary } from "../server/program-public";
import {
  collectProgramFields, fillCustomFieldsFromProgramFields, firstStageForProgram,
  leadIdentityForProgram, missingRequiredIntakeFields, readProgramEnvelope,
  withProgramEnvelope, withProgramTag,
} from "../shared/program-intake";
import { sanitizeEmailHeaders, sendEmail } from "../server/services/messaging/email-router";
import { sendTelnyxEmail } from "../server/services/messaging/telnyx-email";

const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
const dialect = new PgDialect();
const render = (q: any) => dialect.sqlToQuery(q).sql;

describe("1) programPipelineCounts program scoping (parked program_slug)", () => {
  it("never compares the slug value to a literal and never references the parked column", () => {
    expect(routes).not.toContain("${slug} = 'wholesaling'");
    expect(routes).toContain("parkedProgramStageCountQueries(slug)");
    for (const slug of ["wholesaling", "solar", "working-pros"]) {
      const q = parkedProgramStageCountQueries(slug);
      expect(render(q.leads)).not.toContain("program_slug");
      expect(render(q.properties)).not.toContain("program_slug");
      expect(render(q.leads)).toContain("archived_at IS NULL");
    }
  });

  it("evidence filters: non-wholesaling intake rows count in their own pipeline", () => {
    // Merged with intake matching: tag/envelope/dedupe identify the row,
    // so wholesaling excludes other-program evidence and solar matches it
    // (previously true/false: solar counted zero, wholesaling counted all).
    const params = (q: any) => dialect.sqlToQuery(q).params.join(" ");
    const wholesale = parkedProgramStageCountQueries("wholesaling");
    expect(render(wholesale.leads)).toContain("programIntake");
    expect(render(wholesale.leads)).toContain("program:%");
    expect(render(wholesale.properties)).toContain("programIntake");
    const solar = parkedProgramStageCountQueries("solar");
    expect(params(solar.leads)).toContain("program:solar");
    expect(params(solar.leads)).toContain("intake:solar:%");
    expect(params(solar.properties)).toContain("intake:solar:%");
    expect(render(solar.leads)).not.toContain("WHERE false");
  });
});

describe("2) public /api/public/programs summary", () => {
  const summaries = SEED_PROGRAMS.map(publicProgramSummary);
  const bySlug = Object.fromEntries(summaries.map((s) => [s.slug, s]));

  it("exposes availability/purchasable; Home & Build and Digital are not purchasable", () => {
    for (const slug of ["home-build", "digital-services"]) {
      expect(bySlug[slug].availability, slug).toBe("not_yet_available");
      expect(bySlug[slug].purchasable, slug).toBe(false);
      expect(bySlug[slug].pricing.purchasable, slug).toBe(false);
      expect(bySlug[slug].availabilityReason, slug).toBeTruthy();
    }
    for (const slug of ["wholesaling", "working-pros", "solar", "sofi-referrals", "tech-devices", "merchant-world", "wear-goods"]) {
      expect(bySlug[slug].purchasable, slug).toBe(true);
    }
  });

  it("exposes intake required fields, calculator formulaKey, scripts count/draft, labels/modules", () => {
    expect(bySlug["solar"].intake.requiredFields).toEqual(["homeownerName", "address", "utility", "monthlyBill"]);
    expect(bySlug["sofi-referrals"].intake.requiredFields).toContain("disclosureGiven");
    expect(bySlug["solar"].calculator?.formulaKey).toBe("solar_estimate");
    expect(bySlug["wholesaling"].calculator?.formulaKey).toBe("mao");
    expect(bySlug["wholesaling"].scripts.count).toBe(seedProgram("wholesaling")!.scripts.length);
    expect(bySlug["wholesaling"].scripts.draftCount).toBe(bySlug["wholesaling"].scripts.count);
    expect(bySlug["wholesaling"].scripts.status).toBe("draft");
    expect(bySlug["solar"].labels.lead).toBe("Homeowner Lead");
    expect(bySlug["tech-devices"].modules.enabled).toContain("inventory");
    expect(bySlug["sofi-referrals"].modules.dialer).toBe(false);
  });

  it("leaks no sensitive/internal config or script bodies", () => {
    for (const s of summaries) {
      for (const key of ["definition", "relasWeights", "features", "inventoryMarkups", "depth", "customFields", "channels"]) {
        expect(s, `${s.slug}:${key}`).not.toHaveProperty(key);
      }
    }
    expect(JSON.stringify(summaries)).not.toContain("I buy houses as-is");
    expect(routes).toContain("SEED_PROGRAMS.map(publicProgramSummary)");
  });
});

describe("3) Solar fulfillment PTO is not closed_paid", () => {
  it("pto kind is open and advance needs no payment evidence; sales closed_paid still does", () => {
    const pto = findStage(depthForProgram("solar")!, "pto")!;
    expect(pto.pipeline.kind).toBe("fulfillment");
    expect(pto.stage.kind).toBe("open");
    expect(validateStageAdvance("solar", "pto", {}).ok).toBe(true);
    const closed = validateStageAdvance("solar", "closed_paid", {});
    expect(closed.ok).toBe(false);
    expect(closed.blockers.join(" ")).toContain("payment evidence");
  });
});

describe("4) Working Pros closed definition = separate ledgers", () => {
  it("definition no longer closes on subscription; depth ledgers stay separate", () => {
    const def = SEED_PROGRAM_DEFINITIONS["working-pros"].closedPaid;
    expect(def.summary).not.toContain("subscription or job is paid");
    expect(def.summary).toContain("job payment has cleared");
    expect(def.summary).toContain("separate ledgers");
    expect(depthForProgram("working-pros")!.money.ledgers).toEqual([
      "job_revenue", "pro_memberships", "affiliate_residuals",
    ]);
    expect(seedProgram("working-pros")!.commissionRule.closedDefinition).toContain("separate ledgers");
  });
});

describe("5) List-Unsubscribe headers through the email router", () => {
  const headers = {
    "List-Unsubscribe": "<https://crm.example.test/api/unsubscribe?token=x>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_FROM;
    delete process.env.TELNYX_EMAIL_ENABLED;
    delete process.env.TELNYX_ACCOUNT_EMAIL;
  });

  it("sanitizes injection/reserved headers, keeps List-Unsubscribe", () => {
    expect(sanitizeEmailHeaders({
      ...headers,
      Authorization: "Bearer nope",
      "Bad Name": "x",
      "X-Test": "a\r\nBcc: victim@example.test",
    })).toEqual({ ...headers, "X-Test": "a Bcc: victim@example.test" });
    expect(sanitizeEmailHeaders(undefined)).toBeUndefined();
    expect(sanitizeEmailHeaders({ From: "spoof@example.test" })).toBeUndefined();
  });

  it("forwards headers on the Resend path", async () => {
    process.env.TELNYX_EMAIL_ENABLED = "false";
    process.env.RESEND_API_KEY = "test-key";
    process.env.RESEND_FROM = "crm@example.test";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "r1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendEmail({ to: "lead@example.test", subject: "Hi", text: "body", headers });
    const body = JSON.parse((fetchMock.mock.calls[0] as any)[1].body);
    expect(body.headers).toEqual(headers);
  });

  it("forwards headers on the Telnyx path (headers body field)", async () => {
    process.env.TELNYX_ACCOUNT_EMAIL = "owner@example.test";
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("email_domains")
        ? new Response(JSON.stringify({ data: [{ domain: "msgtelnyx.com", status: "verified", type: "shared" }] }), { status: 200 })
        : new Response(JSON.stringify({ data: { id: "t1", status: "queued" } }), { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const sent = await sendEmail({ to: "owner@example.test", subject: "Hi", text: "body", headers });
    expect(sent.provider).toBe("telnyx");
    const sendCall = fetchMock.mock.calls.find((c: any) => String(c[0]).includes("email_messages")) as any;
    expect(JSON.parse(sendCall[1].body).headers).toEqual(headers);
    // Direct provider call carries them too.
    await sendTelnyxEmail({ to: "owner@example.test", subject: "Hi", headers });
    const direct = fetchMock.mock.calls.at(-1) as any;
    expect(JSON.parse(direct[1].body).headers).toEqual(headers);
  });

  it("campaign scheduler and automations engine pass footered.headers, not drop them", () => {
    const scheduler = readFileSync(new URL("../server/cron/campaign-scheduler.ts", import.meta.url), "utf8");
    const engine = readFileSync(new URL("../server/services/automations/engine.ts", import.meta.url), "utf8");
    expect(scheduler).toContain("headers: input.headers");
    expect(engine).toContain("headers: footered.headers");
  });
});

describe("6) intake API persists program fields, no fabricated identity, entry status", () => {
  // Canonical intake module is shared/program-intake.ts (intake matching);
  // recheck persistence/placeholder rules are asserted against it + route.
  it("solar: utility/monthlyBill persist in envelope + alias-filled customFields; status door_lead", () => {
    const body = { homeownerName: "Ada Homeowner", address: "1 Palm St", utility: "Duke", monthlyBill: 210 };
    expect(missingRequiredIntakeFields("solar", body)).toEqual([]);
    const fields = collectProgramFields("solar", body);
    expect(fields).toMatchObject({ utility: "Duke", monthlyBill: 210 });
    const cf = fillCustomFieldsFromProgramFields(
      seedProgram("solar")!.customFields, "lead", {}, body, fields);
    expect(cf).toMatchObject({ utility: "Duke", utility_bill: 210 });
    const identity = leadIdentityForProgram("solar", body, fields);
    expect(firstStageForProgram("solar")).toBe("door_lead");
    expect(identity.ownerName).toBe("Ada Homeowner");
    // Unknown city/state/zip are explicit markers — never Unknown/FL/00000.
    expect(identity.city).toBe("Not provided");
    expect(identity.state).toBe("--");
    expect(identity.zipCode).toBe("n/a");
    const notes = withProgramEnvelope(null, {
      programSlug: "solar", fields, customFields: cf, intake: true,
      placeholders: ["city", "state", "zipCode"],
    });
    const env = readProgramEnvelope({ notes, tags: withProgramTag([], "solar") });
    expect(env?.fields).toMatchObject({ utility: "Duke", monthlyBill: 210 });
    expect(env?.placeholders).toEqual(["city", "state", "zipCode"]);
  });

  it("sofi: disclosure persists; status is entry stage, identity from friendName", () => {
    const body = {
      friendName: "Sam Friend", directRelationshipBasis: "cousin", productFit: "Banking",
      disclosureGiven: true, existingSofiProductCheck: false,
    };
    expect(missingRequiredIntakeFields("sofi-referrals", body)).toEqual([]);
    expect(missingRequiredIntakeFields("sofi-referrals", { ...body, disclosureGiven: false }))
      .toEqual(["disclosureGiven"]);
    const fields = collectProgramFields("sofi-referrals", body);
    const cf = fillCustomFieldsFromProgramFields(
      seedProgram("sofi-referrals")!.customFields, "lead", {}, body, fields);
    expect(cf).toMatchObject({
      product_interest: "Banking", direct_relationship_basis: "cousin",
      disclosure_given: true, existing_sofi_product_check: false,
    });
    expect(firstStageForProgram("sofi-referrals")).toBe("lead");
    const identity = leadIdentityForProgram("sofi-referrals", body, fields);
    expect(identity.ownerName).toBe("Sam Friend");
    expect(identity.address).toBe("[SoFi Referral intake] Sam Friend");
    expect(identity.hasRealAddress).toBe(false);
  });

  it("tech/working-pros/wholesaling entry statuses and fallbacks", () => {
    expect(firstStageForProgram("tech-devices")).toBe("inquiry");
    expect(firstStageForProgram("working-pros")).toBe("new");
    const wpBody = { source: "radar", trade: "plumbing", serviceArea: "Providence RI", permalink: "https://example.test/p/1" };
    const wpFields = collectProgramFields("working-pros", wpBody);
    expect(wpFields).toMatchObject({ trade: "plumbing", permalink: "https://example.test/p/1" });
    const wholesaleBody = { address: "2 Oak Ave", city: "Orlando", state: "fl", zipCode: "32801", ownerName: "Olive Owner" };
    const identity = leadIdentityForProgram("wholesaling", wholesaleBody, collectProgramFields("wholesaling", wholesaleBody));
    expect(identity).toMatchObject({ city: "Orlando", state: "FL", zipCode: "32801", hasRealAddress: true });
  });

  it("missing required fields still reported; route uses envelope + placeholders", () => {
    expect(missingRequiredIntakeFields("solar", { homeownerName: "Ada" })).toEqual(["address", "utility", "monthlyBill"]);
    expect(routes).toContain("withProgramEnvelope(body.notes");
    expect(routes).toContain("placeholders");
    expect(routes).not.toContain('city: String(body.city || "Unknown")');
    expect(routes).not.toContain('body.zip || "00000"');
  });
});

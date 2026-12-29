// P0 Slice 4 regression tests (Dec 27, 2026): data integrity —
// create-tagging programSlug on all creates (server defaults from caller
// scope), universal PATCH partial-update merge, board program stages
// incl. closed_paid. Storage mocked; no database touched.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { SignJWT } from "jose";
import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import { validateAssetInput, validateOpportunityInput } from "../shared/opportunity-asset";
import { validatePartnerInput } from "../shared/partner";
import { boardColumnsForProgram, seedProgram } from "../shared/programs";
import { mergeAssetPatch, mergeOpportunityPatch } from "../server/services/opportunities/universal-store";
import { mergePartnerPatch } from "../server/services/partners/partner-store";

const SECRET = "test-session-secret-p0-slice4";
const users: Record<number, any> = {
  1: { id: 1, email: "solar@example.com", role: "user", isSuperAdmin: false, isActive: true },
  4: { id: 4, email: "manager@example.com", role: "manager", isSuperAdmin: false, isActive: true },
};
async function bearer(userId: number) {
  return new SignJWT({ scope: "auth" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(String(userId))
    .setIssuedAt().setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

describe("P0 slice 4: universal PATCH partial semantics", () => {
  it("validators emit only present fields — no wholesaling/null/{} defaults", () => {
    const opp = validateOpportunityInput({ title: "New title" });
    expect(opp.ok && opp.value).toEqual({ title: "New title" });
    const partner = validatePartnerInput({ name: "New name" });
    expect(partner.ok && partner.value).toEqual({ name: "New name" });
    const asset = validateAssetInput({ label: "Roof" });
    expect(asset.ok && asset.value).toEqual({ label: "Roof" });
  });
  it("explicit null clears; system fields stripped; negative money rejected", () => {
    const v = validateOpportunityInput({ partnerId: null, legacyPropertyId: 42, score: 99, feeUsd: "100" });
    expect(v.ok && v.value).toEqual({ partnerId: null, feeUsd: "100.00" });
    expect(validateOpportunityInput({ feeUsd: -1 }).ok).toBe(false);
    expect(validateOpportunityInput({ valueUsd: "-100" }).ok).toBe(false);
    const p = validatePartnerInput({ legacyBuyerId: 7, notes: "hi" });
    expect(p.ok && p.value).toEqual({ notes: "hi" });
  });
  it("one-field edit preserves program, links, financials, custom fields", () => {
    const current = {
      id: 5, programSlug: "solar", title: "Old", stage: "proposal", status: "active",
      leadId: 11, contactId: 12, partnerId: 13, assignedTo: 1,
      valueUsd: "20000.00", feeUsd: "3000.00",
      customFields: { roof_age: 9 }, financials: { arv: 250000, assignmentFee: 3000 },
    };
    const v = validateOpportunityInput({ title: "New" });
    const merged = mergeOpportunityPatch(current, v.ok ? v.value : {});
    expect(merged).toEqual({ ...current, title: "New" });
    const cf = mergeOpportunityPatch(current, { customFields: { panel_count: 20 } });
    expect(cf.customFields).toEqual({ roof_age: 9, panel_count: 20 });
    expect(cf.financials).toEqual(current.financials);
  });
  it("partner one-field edit preserves program/type/buy-box", () => {
    const current = {
      id: 6, programSlug: "wholesaling", type: "cash_buyer", name: "Old", status: "active",
      email: "b@example.com", tags: ["vip"],
      attributes: { buyBox: { zipCodes: ["32805"], maxBudget: "150000" } },
      customFields: { proof_of_funds: true },
    };
    const merged = mergePartnerPatch(current, { name: "New" });
    expect(merged).toEqual({ ...current, name: "New" });
    const box = mergePartnerPatch(current, { attributes: { buyBox: { maxBudget: "200000" } } });
    expect(box.attributes.buyBox).toEqual({ zipCodes: ["32805"], maxBudget: "200000" });
    const asset = mergeAssetPatch(
      { programSlug: "solar", type: "roof", label: "Roof", attributes: { sqft: 1800 }, customFields: {} },
      { label: "New roof" },
    );
    expect(asset.programSlug).toBe("solar");
    expect(asset.attributes).toEqual({ sqft: 1800 });
  });
  it("board columns use program stages incl. closed_paid, legacy present appended", () => {
    const solar = seedProgram("solar")!;
    const cols = boardColumnsForProgram(solar.pipelineStages, ["sold", "proposal"]);
    expect(cols.map((c) => c.value)).toEqual([...solar.pipelineStages, "sold"]);
    expect(cols.find((c) => c.value === "closed_paid")?.label).toBe("Closed — Paid");
    expect(cols.some((c) => c.value === "__other__")).toBe(false);
    const wholesale = boardColumnsForProgram(seedProgram("wholesaling")!.pipelineStages, []);
    expect(wholesale.map((c) => c.value)).toContain("closed_paid");
  });
});

describe("P0 slice 4: create-tagging over HTTP", () => {
  let app: express.Express;
  let state: any;
  beforeAll(async () => {
    process.env.SESSION_SECRET = SECRET;
    app = express();
    app.use(express.json());
    app.use(session({ secret: SECRET, resave: false, saveUninitialized: false }));
    await registerRoutes(app);
  });
  beforeEach(() => {
    state = { created: {} as Record<string, any>, updates: [] as any[] };
    const s = storage as any;
    s.getUserByIdWithoutProfilePicture = async (id: number) => users[id] || null;
    s.getUserById = async (id: number) => users[id] || null;
    s.getTeamsForUser = async () => [{ id: 7 }];
    s.getTeamMemberByTeamAndUser = async () => ({ role: "member", status: "active" });
    // Caller belongs to solar only.
    s.listUserProgramMemberships = async (id: number) => (id === 1 ? ["solar"] : []);
    s.programHasMembers = async () => false;
    s.createLead = async (payload: any) => { state.created.lead = payload; return { id: 21, ...payload }; };
    s.getLeadById = async (id: number) => ({ id, programSlug: "solar", status: "new", assignedTo: 1, address: "1 Sun St" });
    s.updateLead = async (id: number, patch: any) => { state.updates.push({ id, patch }); return { id, ...patch }; };
    s.getPropertyBySourceLeadId = async () => null;
    s.createProperty = async (payload: any) => { state.created.property = payload; return { id: 22, ...payload }; };
    s.getPropertyById = async (id: number) => ({ id, programSlug: "solar", stage: "proposal", assignedTo: 1, address: "1 Sun St" });
    s.updateProperty = async (id: number, patch: any) => { state.updates.push({ id, patch }); return { id, ...patch }; };
    s.createContract = async (payload: any) => { state.created.contract = payload; return { id: 23, ...payload }; };
    s.createTask = async (payload: any) => { state.created.task = payload; return { id: 24, ...payload }; };
    s.createBuyer = async (payload: any) => { state.created.buyer = payload; return { id: 25, ...payload }; };
    s.createGlobalActivity = async () => ({ id: 1 });
    s.listPayments = async () => [];
    s.getDealAssignmentsByPropertyId = async () => [];
  });

  const leadBody = {
    address: "1 Sun St", city: "Orlando", state: "FL", zipCode: "32805",
    ownerName: "Owner", source: "referral",
    // Solar intake required fields (enforced on manual create Dec 29, 2026)
    utility: "Duke", monthlyBill: 210,
  };
  const oppBody = { address: "1 Sun St", city: "Orlando", state: "FL", zipCode: "32805" };

  it("lead create without programSlug defaults to caller's program, not wholesaling", async () => {
    const res = await request(app).post("/api/leads")
      .set("Authorization", `Bearer ${await bearer(1)}`).send(leadBody);
    expect(res.status).toBe(201);
    expect(state.created.lead.programSlug).toBe("solar");
  });
  it("lead create tagged to a program the caller does not belong to is forbidden", async () => {
    const res = await request(app).post("/api/leads")
      .set("Authorization", `Bearer ${await bearer(1)}`).send({ ...leadBody, programSlug: "wholesaling" });
    expect(res.status).toBe(403);
  });
  it("opportunity, contract, task, buyer creates are tagged from caller scope", async () => {
    const token = await bearer(1);
    expect((await request(app).post("/api/opportunities").set("Authorization", `Bearer ${token}`).send(oppBody)).status).toBe(201);
    expect(state.created.property.programSlug).toBe("solar");
    expect((await request(app).post("/api/contracts").set("Authorization", `Bearer ${token}`)
      .send({ propertyId: 22, amount: "1000" })).status).toBe(201);
    expect(state.created.contract.programSlug).toBe("solar");
    expect((await request(app).post("/api/tasks").set("Authorization", `Bearer ${token}`)
      .send({ title: "Call homeowner" })).status).toBe(201);
    expect(state.created.task.programSlug).toBe("solar");
    expect((await request(app).post("/api/buyers").set("Authorization", `Bearer ${token}`)
      .send({ name: "Partner Co" })).status).toBe(201);
    expect(state.created.buyer.programSlug).toBe("solar");
  });
  it("explicit programSlug is stored as sent", async () => {
    const res = await request(app).post("/api/opportunities")
      .set("Authorization", `Bearer ${await bearer(1)}`).send({ ...oppBody, programSlug: "solar" });
    expect(res.status).toBe(201);
    expect(state.created.property.programSlug).toBe("solar");
  });
  it("create directly into a closed stage is blocked (closed = paid)", async () => {
    const res = await request(app).post("/api/opportunities")
      .set("Authorization", `Bearer ${await bearer(1)}`).send({ ...oppBody, stage: "closed_paid" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("CLOSED_REQUIRES_PAYMENT");
  });
  it("PATCH cannot move a record to another program (non-admin)", async () => {
    const token = await bearer(1);
    const lead = await request(app).patch("/api/leads/21")
      .set("Authorization", `Bearer ${token}`).send({ programSlug: "wholesaling" });
    expect(lead.status).toBe(403);
    const opp = await request(app).patch("/api/opportunities/22")
      .set("Authorization", `Bearer ${token}`).send({ programSlug: "wholesaling" });
    expect(opp.status).toBe(403);
  });
  it("one-field PATCH sends only that field to storage (no program/stage reset)", async () => {
    const res = await request(app).patch("/api/opportunities/22")
      .set("Authorization", `Bearer ${await bearer(1)}`).send({ notes: "called" });
    expect(res.status).toBe(200);
    const patch = state.updates[state.updates.length - 1].patch;
    expect(patch.notes).toBe("called");
    expect(patch.programSlug).toBeUndefined();
    expect(patch.stage).toBeUndefined();
  });
});

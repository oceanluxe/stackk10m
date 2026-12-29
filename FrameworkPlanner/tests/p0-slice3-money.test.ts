// P0 Slice 3 regression tests (Dec 27, 2026): money truth — closed=paid
// enforcement, commission-on-payout (once, never purchase price), ledger
// permissions + paid-history immutability, revenue counts paid only.
// Storage mocked; no database touched.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { SignJWT } from "jose";
import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import {
  commissionGrossForPayout, decideCommissionTransition, isPaidLedgerRow,
  splitsWithinGross, validateSplitPct,
} from "../server/money";
import { computeDealMetrics, paidRevenueByMonth } from "../client/src/lib/deal-metrics";

const SECRET = "test-session-secret-p0-slice3";
const users: Record<number, any> = {
  1: { id: 1, email: "member@example.com", role: "user", isSuperAdmin: false, isActive: true },
  4: { id: 4, email: "manager@example.com", role: "manager", isSuperAdmin: false, isActive: true },
  5: { id: 5, email: "payee@example.com", role: "manager", isSuperAdmin: false, isActive: true },
  9: { id: 9, email: "admin@example.com", role: "admin", isSuperAdmin: false, isActive: true },
};

async function bearer(userId: number) {
  return new SignJWT({ scope: "auth" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(String(userId))
    .setIssuedAt().setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

describe("P0 slice 3: money rule units", () => {
  it("commission gross is payout received only", () => {
    expect(commissionGrossForPayout({ payoutReceived: true, payoutAmount: "10000" })).toBe(10000);
    expect(commissionGrossForPayout({ payoutReceived: false, payoutAmount: "10000" })).toBeNull();
    expect(commissionGrossForPayout({ payoutReceived: true, payoutAmount: "0" })).toBeNull();
    expect(commissionGrossForPayout({ payoutReceived: true, payoutAmount: "-5" })).toBeNull();
    expect(isPaidLedgerRow({ payoutReceived: true, payoutAmount: 1 })).toBe(true);
  });
  it("commission transitions: no self-approval, no skipping approval, no resurrection", () => {
    expect(decideCommissionTransition({ actorId: 5, entry: { userId: 5, status: "draft" }, action: "approve" }).ok).toBe(false);
    expect(decideCommissionTransition({ actorId: 4, entry: { userId: 5, status: "draft" }, action: "mark-paid" }).ok).toBe(false);
    expect(decideCommissionTransition({ actorId: 4, entry: { userId: 5, status: "paid" }, action: "approve" }).ok).toBe(false);
    expect(decideCommissionTransition({ actorId: 4, entry: { userId: 5, status: "draft" }, action: "approve" }))
      .toEqual({ ok: true, to: "approved" });
    expect(decideCommissionTransition({ actorId: 4, entry: { userId: 5, status: "approved" }, action: "mark-paid" }))
      .toEqual({ ok: true, to: "paid" });
  });
  it("split bounds", () => {
    expect(validateSplitPct(150).ok).toBe(false);
    expect(validateSplitPct(-1).ok).toBe(false);
    expect(splitsWithinGross([70, 30])).toBe(true);
    expect(splitsWithinGross([70, 40])).toBe(false);
  });
  it("revenue counts paid only; unpaid is receivable; purchase price is not revenue", () => {
    const m = computeDealMetrics(
      [{ id: 1, propertyId: 3, status: "executed", amount: "100000" }],
      [{ id: 2, propertyId: 4, status: "closed", mergeData: JSON.stringify({ closingData: { assignmentFee: 8000 } }) }],
      { ledger: [
        { id: 1, propertyId: 9, status: "closed", assignmentFee: 10000, payoutReceived: false, payoutAmount: null },
        { id: 2, propertyId: 10, status: "closed", assignmentFee: 10000, payoutReceived: true, payoutAmount: 9500 },
        { id: 3, propertyId: 11, status: "closed", assignmentFee: -500, payoutReceived: true, payoutAmount: -500 },
      ] },
    );
    expect(m.revenue).toBe(9500);
    expect(m.dealsClosed).toBe(1);
    expect(m.receivables).toBe(18000);
    expect(m.receivableDeals).toBe(2);
  });
  it("monthly paid revenue keys by year-month, paid rows only", () => {
    const now = new Date(2026, 11, 15);
    const rows = paidRevenueByMonth([
      { status: "closed", payoutReceived: true, payoutAmount: 1000, closingDate: "2026-12-02" },
      { status: "closed", payoutReceived: true, payoutAmount: 2000, closingDate: "2025-12-02" },
      { status: "closed", payoutReceived: false, payoutAmount: 3000, closingDate: "2026-12-03" },
    ], now);
    expect(rows[5]).toEqual({ name: "Dec", value: 1000, deals: 1 });
  });
});

describe("P0 slice 3: money truth over HTTP", () => {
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
    state = {
      payments: [], createdPayments: [], ledgerWrites: [], commissionEvents: [],
      commissionEntries: [], propertyUpdates: [], deletedAssignments: [],
      assignmentsByProperty: [] as any[],
      participants: [{ userId: 5, splitPct: "70", role: "primary" }],
      entriesById: {} as Record<number, any>,
      assignmentById: null as any,
    };
    const s = storage as any;
    s.getUserByIdWithoutProfilePicture = async (id: number) => users[id] || null;
    s.getUserById = async (id: number) => users[id] || null;
    s.getTeamsForUser = async () => [{ id: 7 }];
    s.getTeamMemberByTeamAndUser = async () => ({ role: "member", status: "active" });
    s.listUserProgramMemberships = async () => [];
    s.programHasMembers = async () => false;
    s.getPropertyById = async (id: number) =>
      ({ id, stage: "under_contract", address: "1 Paid St", assignedTo: 1, programSlug: "wholesaling" });
    s.updateProperty = async (id: number, patch: any) => { state.propertyUpdates.push({ id, patch }); return { id, ...patch }; };
    s.getDealAssignmentsByPropertyId = async () => state.assignmentsByProperty;
    s.createDealAssignment = async (payload: any) => { state.ledgerWrites.push(payload); return { id: 99, ...payload }; };
    s.updateDealAssignment = async (id: number, payload: any) => { state.ledgerWrites.push(payload); return { id, ...payload }; };
    s.getDealAssignmentById = async () => state.assignmentById;
    s.deleteDealAssignment = async (id: number) => { state.deletedAssignments.push(id); };
    s.listPayments = async (filter: any) => state.payments.filter((p: any) =>
      (!filter.opportunityId || p.opportunityId === filter.opportunityId)
      && (!filter.dealAssignmentId || p.dealAssignmentId === filter.dealAssignmentId)
      && (!filter.leadId || p.leadId === filter.leadId)
      && (!filter.contractId || p.contractId === filter.contractId)
      && (!filter.contractDocumentId || p.contractDocumentId === filter.contractDocumentId)
      && (!filter.universalOpportunityId || p.universalOpportunityId === filter.universalOpportunityId));
    s.createPayment = async (payload: any) => {
      const row = { id: 500 + state.createdPayments.length, ...payload };
      state.createdPayments.push(row); state.payments.push(row); return row;
    };
    s.listCommissionEvents = async () => [];
    s.upsertCommissionEvent = async (payload: any) => { state.commissionEvents.push(payload); return { id: 77, ...payload }; };
    s.listDealParticipants = async () => state.participants;
    s.upsertDealParticipant = async (payload: any) => ({ id: 1, ...payload });
    s.listCommissionLedgerEntries = async () => [];
    s.upsertCommissionLedgerEntry = async (payload: any) => { state.commissionEntries.push(payload); return { id: 88, ...payload }; };
    s.getCommissionLedgerEntryById = async (id: number) => state.entriesById[id];
    s.updateCommissionLedgerEntry = async (id: number, patch: any) => ({ id, ...state.entriesById[id], ...patch });
    s.createApprovalEvent = async () => ({ id: 1 });
    s.createOpportunityEvent = async () => ({ id: 1 });
    s.createGlobalActivity = async () => ({ id: 1 });
    s.getPublicListingsByOpportunity = async () => [];
    s.getTasksByRelatedEntity = async () => [];
    s.createTask = async (payload: any) => ({ id: 1, ...payload });
    s.getNotificationPreferencesByUserId = async () => null;
    s.createUserNotificationDedup = async () => true;
    s.getContractById = async (id: number) => ({ id, propertyId: 7, status: "pending", programSlug: "wholesaling", amount: "100000" });
    s.createContract = async (payload: any) => ({ id: 31, ...payload });
    s.updateContract = async (id: number, payload: any) => ({ id, ...payload });
    s.getContractDocumentById = async (id: number) => ({ id, propertyId: 7, status: "sent", title: "PSA", mergeData: "{}" });
    s.updateContractDocument = async (id: number, payload: any) => ({ id, ...payload });
  });

  it("opp close rejects $0 fee and incomplete paid checklist, books nothing", async () => {
    const token = await bearer(1);
    const zero = await request(app).post("/api/opportunities/7/close").set("Authorization", `Bearer ${token}`)
      .send({ assignmentFee: 0, buyerPaid: true, titleReceived: true, fundsWired: true, docsRecorded: true });
    expect(zero.status).toBe(422);
    expect(zero.body.code).toBe("CLOSED_REQUIRES_PAYMENT");
    const unpaid = await request(app).post("/api/opportunities/7/close").set("Authorization", `Bearer ${token}`)
      .send({ assignmentFee: 10000, buyerPaid: false, titleReceived: true, fundsWired: false, docsRecorded: true });
    expect(unpaid.status).toBe(422);
    expect(state.ledgerWrites).toHaveLength(0);
    expect(state.createdPayments).toHaveLength(0);
    expect(state.propertyUpdates).toHaveLength(0);
  });

  it("opp close paid: payment recorded, commission on fee (not purchase price), stage sold", async () => {
    const res = await request(app).post("/api/opportunities/7/close").set("Authorization", `Bearer ${await bearer(1)}`)
      .send({ assignmentFee: 10000, buyerPaid: true, titleReceived: true, fundsWired: true, docsRecorded: true });
    expect(res.status).toBe(200);
    expect(state.createdPayments).toHaveLength(1);
    expect(Number(state.createdPayments[0].amount)).toBe(10000);
    expect(state.commissionEvents).toHaveLength(1);
    expect(state.commissionEvents[0].milestone).toBe("assignment_payout_received");
    expect(Number(state.commissionEvents[0].grossAmount)).toBe(10000);
    expect(state.commissionEntries).toHaveLength(1);
    expect(Number(state.commissionEntries[0].amount)).toBe(7000); // 70% of fee
    expect(state.propertyUpdates.some((u: any) => u.patch.stage === "sold")).toBe(true);
  });

  it("stage-change to sold without payment is blocked; with payment it closes", async () => {
    const token = await bearer(4);
    const blocked = await request(app).post("/api/opportunities/7/stage-change")
      .set("Authorization", `Bearer ${token}`).send({ stage: "sold" });
    expect(blocked.status).toBe(422);
    expect(blocked.body.code).toBe("CLOSED_REQUIRES_PAYMENT");
    state.payments = [{ id: 1, opportunityId: 7, amount: "5000" }];
    const ok = await request(app).post("/api/opportunities/7/stage-change")
      .set("Authorization", `Bearer ${token}`).send({ stage: "closed_paid" });
    expect(ok.status).toBe(200);
    expect(ok.body.newStage).toBe("closed_paid");
  });

  it("direct PATCH to sold without payment is blocked", async () => {
    const res = await request(app).patch("/api/opportunities/7")
      .set("Authorization", `Bearer ${await bearer(4)}`).send({ stage: "sold" });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("CLOSED_REQUIRES_PAYMENT");
  });

  it("contract create/PATCH mints no commission on purchase price", async () => {
    const token = await bearer(4);
    const created = await request(app).post("/api/contracts").set("Authorization", `Bearer ${token}`)
      .send({ propertyId: 7, amount: "100000", purchasePrice: "100000", status: "executed" });
    expect(created.status).toBe(201);
    const patched = await request(app).patch("/api/contracts/31").set("Authorization", `Bearer ${token}`)
      .send({ amount: "120000" });
    expect(patched.status).toBe(200);
    expect(state.commissionEvents).toHaveLength(0);
    expect(state.commissionEntries).toHaveLength(0);
  });

  it("ledger CRUD: member blocked, manager closed-unpaid blocked, paid history immutable", async () => {
    const member = await bearer(1);
    const manager = await bearer(4);
    const mint = await request(app).post("/api/deal-assignments").set("Authorization", `Bearer ${member}`)
      .send({ propertyId: 7, status: "closed", assignmentFee: "99999", payoutReceived: true, payoutAmount: "99999" });
    expect(mint.status).toBe(403);
    const unpaid = await request(app).post("/api/deal-assignments").set("Authorization", `Bearer ${manager}`)
      .send({ propertyId: 7, status: "closed", assignmentFee: "10000", payoutReceived: false });
    expect(unpaid.status).toBe(422);
    const paid = await request(app).post("/api/deal-assignments").set("Authorization", `Bearer ${manager}`)
      .send({ propertyId: 7, status: "closed", assignmentFee: "10000", payoutReceived: true, payoutAmount: "10000" });
    expect(paid.status).toBe(201);
    expect(state.createdPayments).toHaveLength(1);

    state.assignmentById = { id: 99, propertyId: 7, status: "closed", payoutReceived: true, payoutAmount: "10000", assignmentFee: "10000" };
    const editPaid = await request(app).patch("/api/deal-assignments/99").set("Authorization", `Bearer ${manager}`)
      .send({ payoutAmount: "1" });
    expect(editPaid.status).toBe(409);
    const deletePaid = await request(app).delete("/api/deal-assignments/99").set("Authorization", `Bearer ${manager}`);
    expect(deletePaid.status).toBe(409);
    const deleteByMember = await request(app).delete("/api/deal-assignments/99").set("Authorization", `Bearer ${member}`);
    expect(deleteByMember.status).toBe(403);
    expect(state.deletedAssignments).toHaveLength(0);
  });

  it("payments: manager-only recording, amount > 0, immutable", async () => {
    const member = await bearer(1);
    const manager = await bearer(4);
    expect((await request(app).post("/api/payments").set("Authorization", `Bearer ${member}`)
      .send({ opportunityId: 7, amount: 5000 })).status).toBe(403);
    expect((await request(app).post("/api/payments").set("Authorization", `Bearer ${manager}`)
      .send({ opportunityId: 7, amount: 0 })).status).toBe(422);
    const ok = await request(app).post("/api/payments").set("Authorization", `Bearer ${manager}`)
      .send({ opportunityId: 7, amount: 5000, method: "wire" });
    expect(ok.status).toBe(201);
    expect((await request(app).patch("/api/payments/500").set("Authorization", `Bearer ${manager}`)
      .send({ amount: 1 })).status).toBe(405);
    expect((await request(app).delete("/api/payments/500").set("Authorization", `Bearer ${manager}`)).status).toBe(405);
  });

  it("commission approve: self blocked, draft cannot skip to paid, approved can pay", async () => {
    state.entriesById = {
      1: { id: 1, userId: 5, status: "draft", amount: "7000" },
      2: { id: 2, userId: 5, status: "approved", amount: "7000" },
      3: { id: 3, userId: 5, status: "paid", amount: "7000" },
    };
    const payeeManager = await bearer(5);
    const otherManager = await bearer(4);
    expect((await request(app).post("/api/commissions/ledger/1/approve")
      .set("Authorization", `Bearer ${payeeManager}`).send({})).status).toBe(403);
    expect((await request(app).post("/api/commissions/ledger/1/mark-paid")
      .set("Authorization", `Bearer ${otherManager}`).send({})).status).toBe(409);
    expect((await request(app).post("/api/commissions/ledger/3/approve")
      .set("Authorization", `Bearer ${otherManager}`).send({})).status).toBe(409);
    expect((await request(app).post("/api/commissions/ledger/1/approve")
      .set("Authorization", `Bearer ${otherManager}`).send({})).status).toBe(200);
    expect((await request(app).post("/api/commissions/ledger/2/mark-paid")
      .set("Authorization", `Bearer ${otherManager}`).send({})).status).toBe(200);
  });

  it("participant splits cannot exceed 100% of payout", async () => {
    const manager = await bearer(4);
    const over = await request(app).post("/api/commissions/participants").set("Authorization", `Bearer ${manager}`)
      .send({ sourceType: "deal_assignment", sourceId: 99, userId: 9, role: "secondary", splitPct: "40" });
    expect(over.status).toBe(422); // existing 70 + 40 > 100
    const absurd = await request(app).post("/api/commissions/participants").set("Authorization", `Bearer ${manager}`)
      .send({ sourceType: "deal_assignment", sourceId: 99, userId: 9, role: "secondary", splitPct: "999.99" });
    expect(absurd.status).toBe(422);
  });

  it("contract-doc close rejects negative fee; paid close records payment + commission", async () => {
    const token = await bearer(1);
    const negative = await request(app).post("/api/contract-documents/3/close")
      .set("Authorization", `Bearer ${token}`)
      .send({ closingData: { assignmentFee: -5000, buyerPaid: true, titleReceived: true, fundsWired: true, docsRecorded: true } });
    expect(negative.status).toBe(422);
    const ok = await request(app).post("/api/contract-documents/3/close")
      .set("Authorization", `Bearer ${token}`)
      .send({ closingData: { assignmentFee: 6000, buyerPaid: true, titleReceived: true, fundsWired: true, docsRecorded: true } });
    expect(ok.status).toBe(200);
    expect(state.createdPayments).toHaveLength(1);
    expect(Number(state.createdPayments[0].amount)).toBe(6000);
    expect(Number(state.commissionEvents[0].grossAmount)).toBe(6000);
  });
});

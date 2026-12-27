// P0 Slice 2 regression tests (Dec 27, 2026): program scope = authorization,
// team/owner isolation on core records, export pinning, tenant tier
// self-upgrade block. Storage mocked; no database touched.
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { SignJWT } from "jose";
import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import {
  decideProgramScope, canAccessCoreRecord, exportAssignedToPin, canChangeTenantTier,
} from "../server/authz";
import { tenantFeatureForApiPath } from "../shared/tenant";

const SECRET = "test-session-secret-p0-slice2";
const users: Record<number, any> = {
  1: { id: 1, email: "member@example.com", role: "user", isSuperAdmin: false, isActive: true },
  2: { id: 2, email: "other@example.com", role: "user", isSuperAdmin: false, isActive: true },
  3: { id: 3, email: "noteam@example.com", role: "user", isSuperAdmin: false, isActive: true },
  4: { id: 4, email: "manager@example.com", role: "manager", isSuperAdmin: false, isActive: true },
};
const leads: Record<number, any> = {
  10: { id: 10, assignedTo: 1, ownerName: "Mine" },
  11: { id: 11, assignedTo: 2, ownerName: "Theirs" },
  12: { id: 12, assignedTo: null, ownerName: "Pool" },
};

async function bearer(userId: number) {
  return new SignJWT({ scope: "auth" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(String(userId))
    .setIssuedAt().setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

describe("P0 slice 2: program scope decisions", () => {
  it("omitting ?program= defaults to caller's program, never all", () => {
    expect(decideProgramScope({ requested: "", tier: "internal", userMemberships: ["solar"], isAdmin: false }))
      .toEqual({ ok: true, program: "solar", garden: false });
    expect(decideProgramScope({ requested: null, tier: "external", userMemberships: [], isAdmin: false }))
      .toEqual({ ok: true, program: "wholesaling", garden: false });
  });
  it("garden is internal-only", () => {
    expect(decideProgramScope({ requested: "all", tier: "external", userMemberships: [], isAdmin: false }).ok).toBe(false);
    expect(decideProgramScope({ requested: "all", tier: "internal", userMemberships: [], isAdmin: false }))
      .toEqual({ ok: true, program: "all", garden: true });
  });
  it("explicit program requires membership when memberships exist", () => {
    expect(decideProgramScope({ requested: "solar", tier: "internal", userMemberships: ["wholesaling"], isAdmin: false }).ok).toBe(false);
    expect(decideProgramScope({ requested: "solar", tier: "internal", userMemberships: ["solar"], isAdmin: false }).ok).toBe(true);
    expect(decideProgramScope({ requested: "solar", tier: "internal", userMemberships: [], programHasMembers: true, isAdmin: false }).ok).toBe(false);
    expect(decideProgramScope({ requested: "solar", tier: "internal", userMemberships: [], programHasMembers: true, isAdmin: true }).ok).toBe(true);
  });
});

describe("P0 slice 2: record access + export + tier units", () => {
  const member = { id: 1, role: "user" };
  it("member: own yes, other's no, pool internal yes / external no, no-team no", () => {
    expect(canAccessCoreRecord({ user: member, hasTeam: true, tier: "internal", ownerId: 1 })).toBe(true);
    expect(canAccessCoreRecord({ user: member, hasTeam: true, tier: "internal", ownerId: 2 })).toBe(false);
    expect(canAccessCoreRecord({ user: member, hasTeam: true, tier: "internal", ownerId: null })).toBe(true);
    expect(canAccessCoreRecord({ user: member, hasTeam: true, tier: "external", ownerId: null })).toBe(false);
    expect(canAccessCoreRecord({ user: member, hasTeam: false, tier: "internal", ownerId: 1 })).toBe(false);
    expect(canAccessCoreRecord({ user: { id: 9, role: "manager" }, hasTeam: true, tier: "external", ownerId: 2 })).toBe(true);
  });
  it("export pin: member pinned to self, manager/admin unpinned", () => {
    expect(exportAssignedToPin(member)).toBe(1);
    expect(exportAssignedToPin({ id: 9, role: "manager" })).toBeNull();
    expect(exportAssignedToPin({ id: 9, role: "admin" })).toBeNull();
  });
  it("tenant tier: only super-admin changes tier", () => {
    expect(canChangeTenantTier({ role: "admin" }, "external", "internal")).toBe(false);
    expect(canChangeTenantTier({ isSuperAdmin: true }, "external", "internal")).toBe(true);
    expect(canChangeTenantTier({ role: "user" }, "external", "external")).toBe(true);
  });
  it("telephony dispatch paths are tier-gated (H7)", () => {
    for (const p of ["/api/telephony/outbound/dispatch", "/api/telephony/sms", "/api/telephony/calls", "/api/telephony/call-control/9/hangup"])
      expect(tenantFeatureForApiPath(p), p).toBe("dialer");
    expect(tenantFeatureForApiPath("/api/v1/telecom/webhooks/telnyx")).toBeNull();
  });
});

describe("P0 slice 2: core-record guard over HTTP", () => {
  let app: express.Express;
  beforeAll(async () => {
    process.env.SESSION_SECRET = SECRET;
    (storage as any).getUserByIdWithoutProfilePicture = async (id: number) => users[id] || null;
    (storage as any).getUserById = async (id: number) => users[id] || null;
    (storage as any).getTeamsForUser = async (id: number) => (id === 3 ? [] : [{ id: 7 }]);
    (storage as any).getTeamMemberByTeamAndUser = async () => ({ role: "member", status: "active" });
    (storage as any).getLeadById = async (id: number) => leads[id] || null;
    app = express();
    app.use(express.json());
    app.use(session({ secret: SECRET, resave: false, saveUninitialized: false }));
    await registerRoutes(app);
  });

  it("no-team login cannot read core records", async () => {
    const res = await request(app).get("/api/leads/10").set("Authorization", `Bearer ${await bearer(3)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("NO_TEAM");
  });
  it("member cannot read/edit/delete another member's lead", async () => {
    const token = await bearer(1);
    for (const method of ["get", "patch", "delete"] as const) {
      const res = await (request(app) as any)[method]("/api/leads/11").set("Authorization", `Bearer ${token}`).send({});
      expect(res.status, method).toBe(403);
    }
  });
  it("member reads own lead; manager reads anyone's", async () => {
    const own = await request(app).get("/api/leads/10").set("Authorization", `Bearer ${await bearer(1)}`);
    expect(own.status).toBe(200);
    const mgr = await request(app).get("/api/leads/11").set("Authorization", `Bearer ${await bearer(4)}`);
    expect(mgr.status).toBe(200);
  });
  it("regular member cannot whole-table export buyers", async () => {
    const res = await request(app).post("/api/crm/export/jobs")
      .set("Authorization", `Bearer ${await bearer(1)}`)
      .send({ entityType: "buyer", format: "csv", filters: {}, columns: [] });
    expect(res.status).toBe(403);
  });
});

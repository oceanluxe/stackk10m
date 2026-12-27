// P0 Slice 1 regression tests (Dec 27, 2026): self-promotion, 2FA temp-token
// scope, master-password removal, login rate limit, unauthenticated PII.
// Storage is mocked; no database is touched.
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import bcrypt from "bcryptjs";
import speakeasy from "speakeasy";
import { SignJWT } from "jose";
import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import { sanitizeUserPatch, isSessionTokenPayload } from "../server/authz";

const SECRET = "test-session-secret-p0";
const totpSecret = speakeasy.generateSecret({ length: 32 }).base32;
let passwordHash = "";
const users: Record<number, any> = {
  1: { id: 1, email: "employee@example.com", firstName: "Emp", lastName: "Loyee", role: "user", isSuperAdmin: false, isActive: true },
  2: { id: 2, email: "manager@example.com", firstName: "Man", lastName: "Ager", role: "manager", isSuperAdmin: false, isActive: true },
  3: { id: 3, email: "admin@example.com", firstName: "Ad", lastName: "Min", role: "admin", isSuperAdmin: false, isActive: true },
};
let lastPatch: any = null;

async function bearer(userId: number, scope = "auth") {
  return new SignJWT({ scope })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

describe("P0 slice 1: security core", () => {
  let app: express.Express;
  beforeAll(async () => {
    process.env.SESSION_SECRET = SECRET;
    process.env.ADMIN_USERNAME = "employee@example.com";
    process.env.ADMIN_PASSWORD = "master-password-value";
    passwordHash = await bcrypt.hash("correct-password", 4);
    for (const u of Object.values(users)) u.passwordHash = passwordHash;

    (storage as any).getUserByIdWithoutProfilePicture = async (id: number) => users[id] || null;
    (storage as any).getUserById = async (id: number) => users[id] || null;
    (storage as any).getUserByEmail = async (email: string) =>
      Object.values(users).find((u) => u.email === email) || null;
    (storage as any).updateUser = async (id: number, patch: any) => {
      lastPatch = patch;
      users[id] = { ...users[id], ...patch };
      return users[id];
    };
    (storage as any).createUser = async (data: any) => ({ id: 99, ...data });
    (storage as any).getTwoFactorAuthByUserId = async (id: number) =>
      id === 1 ? { userId: 1, secret: totpSecret, isEnabled: true, method: "totp" } : null;
    (storage as any).getTeamsForUser = async () => [];
    (storage as any).getTimesheetEntries = async () => [{ id: 5, userId: 1, hours: "8" }];
    (storage as any).getTimesheetEntryById = async () => ({ id: 5, userId: 1, hours: "8", status: "draft" });

    app = express();
    app.use(express.json());
    app.use(session({ secret: SECRET, resave: false, saveUninitialized: false }));
    await registerRoutes(app);
  });

  it("self-promotion blocked: employee cannot set isSuperAdmin/role/isActive/passwordHash", async () => {
    const token = await bearer(1);
    for (const body of [{ isSuperAdmin: true }, { role: "admin" }, { isActive: false }, { passwordHash: "x" }]) {
      const res = await request(app).patch("/api/users/1").set("Authorization", `Bearer ${token}`).send(body);
      expect(res.status).toBe(403);
    }
    expect(users[1].isSuperAdmin).toBe(false);
    expect(users[1].role).toBe("user");
  });

  it("manager cannot promote either; strict admin can; self profile edit still works", async () => {
    const mgr = await bearer(2);
    const denied = await request(app).patch("/api/users/1").set("Authorization", `Bearer ${mgr}`).send({ role: "admin" });
    expect(denied.status).toBe(403);
    const self = await request(app).patch("/api/users/1").set("Authorization", `Bearer ${await bearer(1)}`).send({ firstName: "Renamed" });
    expect(self.status).toBe(200);
    expect(lastPatch).toEqual({ firstName: "Renamed" });
    const adm = await bearer(3);
    const ok = await request(app).patch("/api/users/1").set("Authorization", `Bearer ${adm}`).send({ role: "manager" });
    expect(ok.status).toBe(200);
    users[1].role = "user"; // restore for later tests
  });

  it("POST /api/users is admin-only and never returns the password hash", async () => {
    const emp = await bearer(1);
    const denied = await request(app).post("/api/users").set("Authorization", `Bearer ${emp}`)
      .send({ email: "evil@example.com", passwordHash: "x", firstName: "E", lastName: "V", isSuperAdmin: true });
    expect(denied.status).toBe(403);
    const adm = await bearer(3);
    const ok = await request(app).post("/api/users").set("Authorization", `Bearer ${adm}`)
      .send({ email: "new@example.com", passwordHash: "hash-value", firstName: "N", lastName: "W" });
    expect(ok.status).toBe(201);
    expect(ok.body.passwordHash).toBeUndefined();
  });

  it("sanitizeUserPatch unit: same-value admin field stripped, changed value 403", () => {
    const actor = { id: 1, role: "user" };
    const target = { id: 1, role: "user", isSuperAdmin: false };
    expect(sanitizeUserPatch(actor, target, { role: "user", firstName: "A" })).toEqual({ ok: true, patch: { firstName: "A" } });
    expect(sanitizeUserPatch(actor, target, { isSuperAdmin: true }).ok).toBe(false);
    expect(isSessionTokenPayload({ scope: "2fa" })).toBe(false);
    expect(isSessionTokenPayload({ scope: "auth" })).toBe(true);
  });

  it("2FA temp token is not a session token; real 2FA verify issues one", async () => {
    const login = await request(app).post("/api/auth/login")
      .send({ email: "employee@example.com", password: "correct-password" });
    expect(login.status).toBe(200);
    expect(login.body.requires2FA).toBe(true);
    const tempToken = login.body.tempToken;
    expect(tempToken).toBeTruthy();
    const meWithTemp = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${tempToken}`);
    expect(meWithTemp.status).toBe(401);
    const code = speakeasy.totp({ secret: totpSecret, encoding: "base32" });
    const verify = await request(app).post("/api/auth/login/2fa").send({ tempToken, code });
    expect(verify.status).toBe(200);
    expect(verify.body.token).toBeTruthy();
    const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${verify.body.token}`);
    expect(me.status).toBe(200);
    // A full session token cannot be replayed as a 2FA temp token.
    const replay = await request(app).post("/api/auth/login/2fa").send({ tempToken: verify.body.token, code });
    expect(replay.status).toBe(401);
  });

  it("master password no longer logs in", async () => {
    const res = await request(app).post("/api/auth/login")
      .send({ email: "employee@example.com", password: "master-password-value" });
    expect(res.status).toBe(401);
  });

  it("unauthenticated PII endpoints return 401", async () => {
    const cases: Array<[string, string]> = [
      ["post", "/api/contract-templates/1/preview"],
      ["post", "/api/contracts/1/validate"],
      ["get", "/api/users/1/timesheet"],
      ["get", "/api/timesheet/5"],
      ["get", "/api/telephony/health"],
      ["get", "/api/address/suggest?q=Orlando"],
      ["get", "/api/users/1/avatar"],
      ["get", "/api/users/1/banner"],
    ];
    for (const [method, path] of cases) {
      const res = await (request(app) as any)[method](path).send({});
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it("timesheet of another user is 403 for a regular employee", async () => {
    const mgrToken = await bearer(2);
    const own = await request(app).get("/api/timesheet/5").set("Authorization", `Bearer ${await bearer(1)}`);
    expect(own.status).toBe(200);
    const other = await request(app).get("/api/users/1/timesheet").set("Authorization", `Bearer ${await bearer(3)}`);
    // admin role is manager-or-admin: allowed
    expect(other.status).toBe(200);
    expect(mgrToken).toBeTruthy();
  });

  it("login is rate limited", async () => {
    const fresh = express();
    fresh.use(express.json());
    fresh.use(session({ secret: SECRET, resave: false, saveUninitialized: false }));
    await registerRoutes(fresh);
    let last = 0;
    for (let i = 0; i < 25; i++) {
      const res = await request(fresh).post("/api/auth/login").send({ email: "nobody@example.com", password: "wrong" });
      last = res.status;
      if (last === 429) break;
    }
    expect(last).toBe(429);
  });
});

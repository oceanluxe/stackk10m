// P0 Slice 5 regression tests (Dec 27, 2026): outreach safety —
// phone-level STOP suppression registry, destination-keyed DNC (mismatched
// ID cannot bypass), fail-closed lookups, campaign pause stops scheduler
// sends, quiet-hours gate, email unsubscribe footer + endpoint, AI
// auto-respond suppression, automation webhook secret redaction.
// Storage + suppression store mocked; no database, no outreach sent.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { SignJWT } from "jose";

const telnyxMock = vi.hoisted(() => ({
  sendSms: vi.fn(async () => ({ messageId: "sms-1" })),
  dial: vi.fn(async () => ({ callControlId: "cc-1" })),
  startAiAssistant: vi.fn(async () => {}),
  stopAiAssistant: vi.fn(async () => {}),
}));
vi.mock("../server/services/telecom/telnyx-client", () => ({
  telnyx: {
    ...telnyxMock,
    hangup: async () => {}, transfer: async () => {}, answer: async () => {},
    healthCheck: async () => ({ status: "reachable", code: 200, message: "ok", connectionFound: true, connectionActive: true, httpStatus: 200 }),
    diagnostics: () => ({ telnyxConfigured: true }),
  },
  TelnyxConfigError: class TelnyxConfigError extends Error {},
  createTelnyxWebhookRouter: () => express(),
}));

import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import {
  __setOutreachClockForTests, __setSuppressionQueryForTests,
  applyPhoneOptIn, applyPhoneOptOut, campaignCanSend, checkPhoneContactable,
  detectOptInKeyword, detectOptOutKeyword, isWithinSendHours,
  makeUnsubscribeToken, normalizePhoneKey, preserveRedactedSecrets,
  redactSecretsDeep, verifyUnsubscribeToken, withUnsubscribeFooter,
} from "../server/outreach-safety";
import { runCampaignSchedulerTick } from "../server/cron/campaign-scheduler";

// ── Fake suppression store ──────────────────────────────────────────────────
type FakeStore = {
  phone: Map<string, string>; // key -> source
  email: Map<string, string>;
  updates: string[];
  failChecks: boolean;
};
let store: FakeStore;
function fakeQuery(text: string, params: any[] = []) {
  const sql = String(text);
  if (sql.includes("UNION ALL") && sql.includes("contact_suppressions")) {
    if (store.failChecks) return Promise.reject(new Error("db down"));
    const key = String(params[0]);
    const hit = sql.includes("channel = 'phone'") ? store.phone.has(key) : store.email.has(key);
    return Promise.resolve({ rows: hit ? [{ src: "registry" }] : [], rowCount: hit ? 1 : 0 });
  }
  if (sql.startsWith("INSERT INTO contact_suppressions") || sql.includes("INSERT INTO contact_suppressions")) {
    const [channel, key, , , source] = params;
    (channel === "phone" ? store.phone : store.email).set(String(key), String(source));
    return Promise.resolve({ rows: [], rowCount: 1 });
  }
  if (sql.includes("DELETE FROM contact_suppressions")) {
    const key = String(params[0]);
    const had = store.phone.get(key) === "sms_keyword";
    if (had) store.phone.delete(key);
    return Promise.resolve({ rows: [], rowCount: had ? 1 : 0 });
  }
  if (sql.startsWith("UPDATE") || sql.includes("UPDATE ")) {
    store.updates.push(sql.replace(/\s+/g, " ").trim());
    return Promise.resolve({ rows: [], rowCount: 1 });
  }
  return Promise.resolve({ rows: [], rowCount: 0 });
}

const SECRET = "test-session-secret-p0-slice5";
async function bearer() {
  return new SignJWT({ scope: "auth" })
    .setProtectedHeader({ alg: "HS256" }).setSubject("1")
    .setIssuedAt().setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

describe("P0 slice 5: keyword detection + normalization", () => {
  it("robust opt-out matching, not exact whole-message only", () => {
    for (const body of ["STOP", "stop.", "STOP please", "please stop", "please stop texting me",
      "Stop texting me", "do not call me", "opt out", "OPT-OUT", "unsubscribe", "END", "quit",
      "remove me from your list", "leave me alone"]) {
      expect(detectOptOutKeyword(body), body).not.toBeNull();
    }
    for (const body of ["Sounds good", "stop by tomorrow", "don't stop", "What is the price?", "yes"]) {
      expect(detectOptOutKeyword(body), body).toBeNull();
    }
    expect(detectOptInKeyword("START")).not.toBeNull();
    expect(detectOptInKeyword("unstop")).not.toBeNull();
    expect(detectOptInKeyword("start the process")).toBeNull();
  });
  it("phone keys normalize +1/formatting variants to one destination", () => {
    expect(normalizePhoneKey("+1 (240) 693-5776")).toBe("2406935776");
    expect(normalizePhoneKey("2406935776")).toBe("2406935776");
    expect(normalizePhoneKey("+12406935776")).toBe("2406935776");
  });
});

describe("P0 slice 5: suppression registry semantics", () => {
  beforeEach(() => {
    store = { phone: new Map(), email: new Map(), updates: [], failChecks: false };
    __setSuppressionQueryForTests(fakeQuery as any);
  });
  afterAll(() => { __setSuppressionQueryForTests(null); __setOutreachClockForTests(null); });

  it("STOP suppresses the phone across leads/contacts/buyers + enrollments", async () => {
    const r = await applyPhoneOptOut("+12406935776", "STOP");
    expect(r.suppressed).toBe(true);
    expect(store.phone.get("2406935776")).toBe("sms_keyword");
    const joined = store.updates.join("\n");
    expect(joined).toContain("UPDATE leads SET do_not_call = true, do_not_text = true");
    expect(joined).toContain("UPDATE contacts SET do_not_call = true, do_not_text = true");
    expect(joined).toContain("UPDATE buyers SET do_not_call = true");
    expect(joined).toContain("campaign_enrollments SET status = 'opted_out'");
    const decision = await checkPhoneContactable("(240) 693-5776", "sms");
    expect(decision.allowed).toBe(false);
  });
  it("START clears only SMS-keyword suppression, never manual DNC", async () => {
    store.phone.set("2406935776", "manual");
    expect((await applyPhoneOptIn("+12406935776")).cleared).toBe(false);
    expect(store.phone.has("2406935776")).toBe(true);
    await applyPhoneOptOut("+12406935776", "STOP");
    expect((await applyPhoneOptIn("+12406935776")).cleared).toBe(true);
    expect((await checkPhoneContactable("+12406935776", "call")).allowed).toBe(true);
  });
  it("lookup error fails closed", async () => {
    store.failChecks = true;
    const d = await checkPhoneContactable("+12406935776", "sms");
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.code).toBe("SUPPRESSION_CHECK_FAILED");
  });
});

describe("P0 slice 5: quiet hours + campaign status + unsubscribe", () => {
  it("8am-9pm recipient local; split/unknown timezone conservative", () => {
    // 2026-12-27T15:00Z = 10am ET / 7am PT / 5am HT
    const t = new Date("2026-12-27T15:00:00Z");
    expect(isWithinSendHours(t, { state: "FL" })).toBe(true); // ET (+CT panhandle 9am) ok
    expect(isWithinSendHours(t, { state: "CA" })).toBe(false); // 7am PT
    expect(isWithinSendHours(t, {})).toBe(false); // unknown: Hawaii still quiet
    // 2026-12-27T20:00Z = 3pm ET, 10am HT — inside every US zone
    expect(isWithinSendHours(new Date("2026-12-27T20:00:00Z"), {})).toBe(true);
    // 2026-12-28T03:00Z = 10pm ET — quiet in FL
    expect(isWithinSendHours(new Date("2026-12-28T03:00:00Z"), { state: "FL" })).toBe(false);
    expect(isWithinSendHours(t, { timezone: "America/Los_Angeles" })).toBe(false);
  });
  it("only active campaigns can send", () => {
    expect(campaignCanSend("active")).toBe(true);
    for (const s of ["paused", "archived", "draft", "completed", null, ""]) {
      expect(campaignCanSend(s)).toBe(false);
    }
  });
  it("unsubscribe token round-trips, tamper rejected, footer carries link+headers", () => {
    process.env.SESSION_SECRET = SECRET;
    process.env.APP_URL = "https://crm.example.test";
    const token = makeUnsubscribeToken("Seller@Example.com");
    expect(verifyUnsubscribeToken(token)).toBe("seller@example.com");
    expect(verifyUnsubscribeToken(token + "x")).toBeNull();
    expect(verifyUnsubscribeToken("garbage")).toBeNull();
    const footered = withUnsubscribeFooter({ to: "seller@example.com", text: "Hello" });
    expect(footered.text).toContain("/api/unsubscribe?token=");
    expect(footered.headers["List-Unsubscribe"]).toContain("/api/unsubscribe?token=");
    expect(footered.headers["List-Unsubscribe-Post"]).toContain("One-Click");
  });
  it("automation secrets redact everywhere; redacted edit preserves stored secret", () => {
    const action = { actionType: "webhook.post", sortOrder: 0,
      configJson: JSON.stringify({ url: "https://hooks.example.test/x", secret: "shh-do-not-ship" }) };
    const redacted = redactSecretsDeep({ actions: [action] });
    expect(JSON.stringify(redacted)).not.toContain("shh-do-not-ship");
    expect(JSON.stringify(redacted)).toContain("[redacted]");
    const preserved = preserveRedactedSecrets(
      [{ ...action, configJson: JSON.stringify({ url: "https://hooks.example.test/x", secret: "[redacted]" }) }],
      [action],
    );
    expect(JSON.parse(preserved[0].configJson).secret).toBe("shh-do-not-ship");
  });
});

describe("P0 slice 5: campaign scheduler gates", () => {
  function schedulerHarness(opts: { campaignStatus: string; channel?: string; state?: string; now: Date }) {
    const deliveries: any[] = [];
    const updates: string[] = [];
    const sentSms: any[] = [];
    const sentEmail: any[] = [];
    const query = async (text: string, params: any[] = []) => {
      const sql = String(text);
      if (sql.includes("FROM campaign_enrollments ce")) {
        return { rows: [{
          enrollment_id: 1, campaign_id: 2, lead_id: 3, enrollment_status: "active",
          started_at: opts.now, next_step_order: 0, next_run_at: opts.now,
          campaign_user_id: 1, campaign_name: "Test", campaign_status: opts.campaignStatus,
          owner_phone: "+12406935776", owner_email: "seller@example.com",
          assigned_to: 1, do_not_text: false, do_not_email: false, state: opts.state || "FL",
          // Positive opt-in on file (consent gate, campaigns/consent.ts):
          // these tests exercise suppression/quiet-hours, not consent absence.
          sms_consent: true, email_consent: true, do_not_call: false,
        }], rowCount: 1 };
      }
      if (sql.includes("SELECT status FROM campaigns")) {
        return { rows: [{ status: opts.campaignStatus }], rowCount: 1 };
      }
      if (sql.includes("FROM campaign_steps")) {
        return { rows: [{ id: 9, step_order: 0, channel: opts.channel || "sms", offset_days: 0,
          send_window_start: null, send_window_end: null, template_text: "Hi seller" }], rowCount: 1 };
      }
      if (sql.includes("UNION ALL")) return fakeQuery(sql, params);
      if (sql.includes("INSERT INTO campaign_deliveries")) { deliveries.push(params); return { rows: [], rowCount: 1 }; }
      if (sql.startsWith("UPDATE") || sql.includes("UPDATE ")) { updates.push(sql); return { rows: [], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    };
    return {
      deliveries, updates, sentSms, sentEmail,
      deps: {
        query: query as any,
        now: () => opts.now,
        sendSms: async (input: any) => { sentSms.push(input); return { messageId: "m1" }; },
        sendEmail: async (input: any) => { sentEmail.push(input); return { id: "e1" }; },
        getLeadById: async () => ({ id: 3, address: "1 Main St", assignedTo: 1 }),
        createGlobalActivity: async () => ({ id: 1 }),
        onCompleted: async () => {},
      },
    };
  }
  beforeEach(() => {
    store = { phone: new Map(), email: new Map(), updates: [], failChecks: false };
    process.env.SESSION_SECRET = SECRET;
    process.env.APP_URL = "https://crm.example.test";
  });

  it("paused campaign sends nothing and holds the enrollment", async () => {
    const h = schedulerHarness({ campaignStatus: "paused", now: new Date("2026-12-27T20:00:00Z") });
    await runCampaignSchedulerTick(h.deps as any);
    expect(h.sentSms).toHaveLength(0);
    expect(h.deliveries).toHaveLength(0);
    expect(h.updates.join(" ")).toContain("next_run_at");
  });
  it("archived campaign sends nothing", async () => {
    const h = schedulerHarness({ campaignStatus: "archived", now: new Date("2026-12-27T20:00:00Z") });
    await runCampaignSchedulerTick(h.deps as any);
    expect(h.sentSms).toHaveLength(0);
  });
  it("suppressed phone: no send, enrollment opted out", async () => {
    store.phone.set("2406935776", "sms_keyword");
    const h = schedulerHarness({ campaignStatus: "active", now: new Date("2026-12-27T20:00:00Z") });
    await runCampaignSchedulerTick(h.deps as any);
    expect(h.sentSms).toHaveLength(0);
    expect(h.updates.join(" ")).toContain("opted_out");
  });
  it("quiet hours: SMS held and rescheduled, step not burned", async () => {
    // 03:00Z = 10pm ET (FL)
    const h = schedulerHarness({ campaignStatus: "active", now: new Date("2026-12-28T03:00:00Z") });
    await runCampaignSchedulerTick(h.deps as any);
    expect(h.sentSms).toHaveLength(0);
    expect(h.deliveries).toHaveLength(0);
  });
  it("active + allowed: SMS sends; email carries unsubscribe footer", async () => {
    const h = schedulerHarness({ campaignStatus: "active", now: new Date("2026-12-27T20:00:00Z") });
    await runCampaignSchedulerTick(h.deps as any);
    expect(h.sentSms).toHaveLength(1);
    const h2 = schedulerHarness({ campaignStatus: "active", channel: "email", now: new Date("2026-12-27T20:00:00Z") });
    await runCampaignSchedulerTick(h2.deps as any);
    expect(h2.sentEmail).toHaveLength(1);
    expect(h2.sentEmail[0].text).toContain("/api/unsubscribe?token=");
    expect(h2.sentEmail[0].headers["List-Unsubscribe"]).toContain("unsubscribe");
  });
  it("unsubscribed email: no send", async () => {
    store.email.set("seller@example.com", "unsubscribe_link");
    const h = schedulerHarness({ campaignStatus: "active", channel: "email", now: new Date("2026-12-27T20:00:00Z") });
    await runCampaignSchedulerTick(h.deps as any);
    expect(h.sentEmail).toHaveLength(0);
  });
});

describe("P0 slice 5: HTTP send paths", () => {
  let app: express.Express;
  let enrolled: number[] = [];
  let rvmDrops: any[] = [];
  let automationActions: any[] = [];
  let replacedActions: any[] = [];

  beforeAll(async () => {
    process.env.SESSION_SECRET = SECRET;
    process.env.APP_URL = "https://crm.example.test";
    process.env.TELNYX_DEFAULT_FROM_NUMBER = "+15550001234";
    process.env.TENANT_TIER = "internal";
    process.env.FEATURE_AI_ASSISTANT = "true";
    process.env.TELNYX_AI_ASSISTANT_ID = "asst_configured";
    const s = storage as any;
    const admin = { id: 1, email: "admin@example.com", role: "admin", isSuperAdmin: true, isActive: true };
    s.getUserById = async () => admin;
    s.getUserByIdWithoutProfilePicture = async () => admin;
    s.getTeamsForUser = async () => [{ id: 7 }];
    s.getTeamMemberByTeamAndUser = async () => ({ role: "owner", status: "active" });
    s.listUserProgramMemberships = async () => ["wholesaling"];
    s.programHasMembers = async () => false;
    s.getBuyerById = async (id: number) => ({ id, phone: "+15551112222", doNotCall: false });
    s.createSmsMessage = async (input: any) => ({ id: 1, ...input });
    s.createGlobalActivity = async (input: any) => ({ id: 1, ...input });
    s.getLeadById = async (id: number) => ({
      id, ownerPhone: id === 3 ? "+12406935776" : "+15553334444",
      ownerEmail: "seller@example.com", state: "FL",
      doNotCall: false, doNotText: false, doNotEmail: false, assignedTo: 1,
    });
    s.getActiveOutboundCallForUser = async () => undefined;
    s.createCallLog = async (input: any) => ({ id: 5, ...input });
    s.getCallLogByCallControlId = async (cc: string) =>
      cc === "cc-1" ? { id: 5, number: "+12406935776", callControlId: cc } : null;
    s.getCallSessionByLegCallControlId = async () => null;
    s.getAppSetting = async () => null;
    s.enrollCampaignLeads = async (_id: number, ids: number[]) => { enrolled = ids; };
    s.getRvmCampaignById = async (id: number) => ({
      id, userId: 1, name: "RVM", status: (globalThis as any).__rvmStatus || "draft",
      audioAssetId: 4, dailyCap: 500, sendWindowStart: null, sendWindowEnd: null,
    });
    s.countRvmDropsTodayForUser = async () => 0;
    s.createRvmDrops = async (drops: any[]) => { rvmDrops = drops; };
    s.updateRvmCampaign = async (id: number, patch: any) => ({ id, ...patch });
    s.createCampaign = async (input: any) => ({ id: 2, ...input });
    s.getAutomationById = async (id: number) => ({ id, teamId: 7, name: "Auto" });
    s.getAutomationTriggers = async () => [];
    s.getAutomationCondition = async () => null;
    s.getAutomationActions = async () => automationActions;
    s.replaceAutomationActions = async (_t: number, _id: number, actions: any[]) => {
      replacedActions = actions; automationActions = actions;
    };
    s.updateAutomation = async (id: number, patch: any) => ({ id, teamId: 7, ...patch });

    app = express();
    app.use(express.json());
    app.use(session({ secret: SECRET, resave: false, saveUninitialized: false }));
    await registerRoutes(app);
  });

  beforeEach(() => {
    store = { phone: new Map(), email: new Map(), updates: [], failChecks: false };
    __setSuppressionQueryForTests(fakeQuery as any);
    telnyxMock.sendSms.mockClear();
    telnyxMock.dial.mockClear();
    telnyxMock.startAiAssistant.mockClear();
    telnyxMock.stopAiAssistant.mockClear();
    enrolled = []; rvmDrops = [];
    (globalThis as any).__rvmStatus = "draft";
  });
  afterAll(() => { __setSuppressionQueryForTests(null); __setOutreachClockForTests(null); });

  it("SMS to suppressed number blocked even with mismatched clean buyerId", async () => {
    store.phone.set("2406935776", "sms_keyword");
    const res = await request(app).post("/api/telephony/sms")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ to: "+12406935776", body: "hi", metadata: { buyerId: 7, leadId: 99 } });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("DNC_BLOCKED");
    expect(telnyxMock.sendSms).not.toHaveBeenCalled();
  });
  it("SMS lookup failure fails closed (503, no send)", async () => {
    store.failChecks = true;
    const res = await request(app).post("/api/telephony/sms")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ to: "+12406935776", body: "hi" });
    expect(res.status).toBe(503);
    expect(telnyxMock.sendSms).not.toHaveBeenCalled();
  });
  it("dispatch to suppressed number blocked even with mismatched clean leadId", async () => {
    store.phone.set("2406935776", "sms_keyword");
    const res = await request(app).post("/api/telephony/outbound/dispatch")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ toNumber: "+12406935776", metadata: { leadId: 1 } });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("DO_NOT_CALL");
    expect(telnyxMock.dial).not.toHaveBeenCalled();
  });
  it("campaign create defaults to draft; enroll skips suppressed leads", async () => {
    const created = await request(app).post("/api/campaigns")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ name: "New campaign" });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("draft");
    store.phone.set("2406935776", "sms_keyword");
    store.email.set("seller@example.com", "unsubscribe_link");
    const res = await request(app).post("/api/campaigns/2/enroll")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ leadIds: [3, 4] });
    expect(res.status).toBe(200);
    // Lead 3: phone+email suppressed. Lead 4: clean phone (email suppressed
    // but SMS channel reachable) -> enrolled.
    expect(res.body.skippedSuppressed).toContain(3);
    expect(enrolled).toEqual([4]);
  });
  it("RVM paused campaign cannot launch; suppressed lead gets no drop", async () => {
    (globalThis as any).__rvmStatus = "paused";
    const paused = await request(app).post("/api/rvm/campaigns/2/launch")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ leadIds: [4] });
    expect(paused.status).toBe(409);
    (globalThis as any).__rvmStatus = "draft";
    __setOutreachClockForTests(() => new Date("2026-12-27T20:00:00Z"));
    store.phone.set("5553334444", "sms_keyword");
    const res = await request(app).post("/api/rvm/campaigns/2/launch")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ leadIds: [4] });
    expect(res.status).toBe(200);
    expect(res.body.launched).toBe(0);
    expect(rvmDrops[0].error).toBe("DNC");
    __setOutreachClockForTests(null);
  });
  it("unsubscribe link suppresses email; bad token rejected", async () => {
    const token = makeUnsubscribeToken("seller@example.com");
    const ok = await request(app).get(`/api/unsubscribe?token=${encodeURIComponent(token)}`);
    expect(ok.status).toBe(200);
    expect(store.email.get("seller@example.com")).toBe("unsubscribe_link");
    const bad = await request(app).get(`/api/unsubscribe?token=garbage`);
    expect(bad.status).toBe(400);
  });
  it("AI assistant: arbitrary assistantId rejected, suppressed number blocked, stop always allowed", async () => {
    const arbitrary = await request(app).post("/api/telephony/outbound/cc-1/ai-assistant")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ action: "start", assistantId: "asst_attacker" });
    expect(arbitrary.status).toBe(403);
    expect(telnyxMock.startAiAssistant).not.toHaveBeenCalled();
    store.phone.set("2406935776", "sms_keyword");
    const suppressed = await request(app).post("/api/telephony/outbound/cc-1/ai-assistant")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ action: "start" });
    expect(suppressed.status).toBe(403);
    expect(telnyxMock.startAiAssistant).not.toHaveBeenCalled();
    process.env.FEATURE_AI_ASSISTANT = "false";
    const stop = await request(app).post("/api/telephony/outbound/cc-1/ai-assistant")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ action: "stop" });
    expect(stop.status).toBe(200);
    expect(telnyxMock.stopAiAssistant).toHaveBeenCalled();
    process.env.FEATURE_AI_ASSISTANT = "true";
  });
  it("automation GET redacts webhook secret; PATCH with redacted secret preserves it", async () => {
    automationActions = [{ actionType: "webhook.post", sortOrder: 0,
      configJson: JSON.stringify({ url: "https://hooks.example.test/x", secret: "shh-do-not-ship" }) }];
    const got = await request(app).get("/api/automations/3")
      .set("Authorization", `Bearer ${await bearer()}`);
    expect(got.status).toBe(200);
    expect(JSON.stringify(got.body)).not.toContain("shh-do-not-ship");
    const patched = await request(app).patch("/api/automations/3")
      .set("Authorization", `Bearer ${await bearer()}`)
      .send({ actions: [{ actionType: "webhook.post", sortOrder: 0,
        configJson: JSON.stringify({ url: "https://hooks.example.test/x", secret: "[redacted]" }) }] });
    expect(patched.status).toBe(200);
    expect(JSON.parse(replacedActions[0].configJson).secret).toBe("shh-do-not-ship");
    expect(JSON.stringify(patched.body)).not.toContain("shh-do-not-ship");
  });
});

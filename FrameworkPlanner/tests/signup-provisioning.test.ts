// Signup onboarding provisioning: pure/mocked unit tests, no DB.
import { describe, expect, it, vi } from "vitest";
import {
  createDbSignupProvisioningStore,
  decideSignupTier,
  isMissingSchemaError,
  mergeOnboardingActivation,
  normalizeProgramSlug,
  provisionSignupOnboarding,
  starterTasksForProgram,
  type SignupProvisioningStore,
} from "../server/services/onboarding/signup-provisioning";

const NOW = new Date("2026-12-29T12:00:00.000Z");
const silent = { warn: vi.fn(), error: vi.fn() };

function fakeStore(overrides: Partial<SignupProvisioningStore> = {}) {
  const calls: any[] = [];
  const store: SignupProvisioningStore = {
    ensurePersonalTeam: vi.fn(async (i) => { calls.push(["team", i]); return 42; }),
    ensureProgramMembership: vi.fn(async (i) => { calls.push(["membership", i]); }),
    ensureStarterTask: vi.fn(async (i) => { calls.push(["task", i.task.key]); return true; }),
    upsertTenantActivation: vi.fn(async (i) => {
      calls.push(["tenant", { teamId: i.teamId, tier: i.tier, allowCreate: i.allowCreate, activation: i.merge(null) }]);
      return i.allowCreate ? "created" as const : "absent" as const;
    }),
    recordState: vi.fn(async (i) => { calls.push(["record", i.result.status, i.result.steps]); }),
    ...overrides,
  };
  return { store, calls };
}

describe("normalizeProgramSlug", () => {
  it("accepts seed slugs, case/space-insensitive", () => {
    expect(normalizeProgramSlug("solar")).toBe("solar");
    expect(normalizeProgramSlug("  Working-Pros ")).toBe("working-pros");
    expect(normalizeProgramSlug("wholesaling")).toBe("wholesaling");
  });
  it("rejects unknown, empty, and non-string values", () => {
    expect(normalizeProgramSlug("not-a-program")).toBeNull();
    expect(normalizeProgramSlug("")).toBeNull();
    expect(normalizeProgramSlug(undefined)).toBeNull();
    expect(normalizeProgramSlug(42)).toBeNull();
    expect(normalizeProgramSlug("solar; DROP TABLE users")).toBeNull();
  });
});

describe("starterTasksForProgram", () => {
  it("seeds the four onboarding tasks, program-tagged by marker", () => {
    const tasks = starterTasksForProgram("solar", "Solar");
    expect(tasks.map((t) => t.key)).toEqual([
      "a2p-checklist", "ai-training", "approve-scripts", "first-list-import",
    ]);
    for (const t of tasks) {
      expect(t.description).toContain(`[onboarding:solar:${t.key}]`);
      expect(t.marker).toBe(`[onboarding:solar:${t.key}]`);
    }
    expect(tasks[0].title).toContain("A2P");
    expect(tasks[1].title).toContain("AI Training");
    expect(tasks[2].title).toContain("Solar");
    expect(tasks[3].title.toLowerCase()).toContain("import");
  });
});

describe("mergeOnboardingActivation", () => {
  it("preserves existing activation steps and attaches onboarding state", () => {
    const existing = {
      steps: { workspace: { done: true, completedAt: "2026-12-01T00:00:00Z", note: null } },
      aiAssistant: { status: "setup_recorded", accountEmail: "a@b.com" },
    };
    const merged: any = mergeOnboardingActivation(existing, {
      programSlug: "solar", programName: "Solar", tier: "internal", billing: "none",
      monthlyPriceUsd: 0, billingStatus: "internal_free", internalReason: "team_invite",
      status: "provisioned", starterTaskKeys: ["a2p-checklist"], source: "signup",
      updatedAt: NOW.toISOString(),
    });
    expect(merged.steps.workspace.done).toBe(true);
    expect(merged.aiAssistant.accountEmail).toBe("a@b.com");
    expect(merged.onboarding.programSlug).toBe("solar");
    expect(merged.onboarding.tier).toBe("internal");
  });
});

describe("provisionSignupOnboarding", () => {
  it("no-ops on an unknown slug", async () => {
    const { store } = fakeStore();
    expect(await provisionSignupOnboarding(
      { userId: 7, programSlug: "nope" }, store, { now: NOW, logger: silent },
    )).toBeNull();
    expect(store.ensurePersonalTeam).not.toHaveBeenCalled();
  });

  it("provisions a personal workspace end to end as EXTERNAL $50 pending billing by default", async () => {
    const { store, calls } = fakeStore();
    const result = await provisionSignupOnboarding(
      { userId: 7, firstName: "Ada", lastName: "Lo", programSlug: "solar" },
      store, { now: NOW, logger: silent },
    );
    expect(result).toMatchObject({
      programSlug: "solar", teamId: 42, createdTeam: true, tier: "external",
      billing: "pending_billing", monthlyPriceUsd: 50, billingStatus: "not_configured",
      internalReason: null,
      status: "provisioned", starterTasksCreated: 4, starterTasksTotal: 4, errors: [],
    });
    expect(result!.steps).toEqual({
      team: "done", tenantConfig: "done", programMembership: "done",
      starterTasks: "done", stateRecord: "done",
    });
    // Owner membership in own workspace; tenant row creation allowed.
    expect(calls.find((c) => c[0] === "membership")[1]).toMatchObject({ role: "owner", teamId: 42 });
    const tenant = calls.find((c) => c[0] === "tenant")[1];
    expect(tenant.allowCreate).toBe(true);
    expect(tenant.tier).toBe("external");
    expect(tenant.activation.onboarding).toMatchObject({
      programSlug: "solar", tier: "external", billing: "pending_billing",
      monthlyPriceUsd: 50, billingStatus: "not_configured", status: "provisioned",
    });
    expect(calls.filter((c) => c[0] === "task")).toHaveLength(4);
    expect(calls.find((c) => c[0] === "record")[1]).toBe("provisioned");
  });

  it("joining an existing team never creates/flips its tenant row", async () => {
    const { store, calls } = fakeStore();
    const result = await provisionSignupOnboarding(
      { userId: 7, teamId: 99, programSlug: "working-pros" },
      store, { now: NOW, logger: silent },
    );
    expect(store.ensurePersonalTeam).not.toHaveBeenCalled();
    expect(calls.find((c) => c[0] === "membership")[1]).toMatchObject({ role: "member", teamId: 99 });
    expect(calls.find((c) => c[0] === "tenant")[1].allowCreate).toBe(false);
    // No tenant row on the existing team -> pending, not silently internal.
    // teamId alone (no invite evidence) does not grant internal either.
    expect(result!.tier).toBe("external");
    expect(result!.steps.tenantConfig).toBe("pending");
    expect(result!.status).toBe("pending");
    expect(result!.starterTasksCreated).toBe(4);
  });

  it("fails soft pre-migration: pending steps, tasks still seeded, state recorded", async () => {
    const missing = Object.assign(new Error('relation "tenant_configs" does not exist'), { code: "42P01" });
    const { store, calls } = fakeStore({
      ensureProgramMembership: vi.fn(async () => { throw missing; }),
      upsertTenantActivation: vi.fn(async () => { throw missing; }),
    });
    const result = await provisionSignupOnboarding(
      { userId: 7, programSlug: "solar" }, store, { now: NOW, logger: silent },
    );
    expect(result!.status).toBe("pending");
    expect(result!.steps.programMembership).toBe("pending");
    expect(result!.steps.tenantConfig).toBe("pending");
    expect(result!.steps.starterTasks).toBe("done");
    expect(result!.steps.stateRecord).toBe("done");
    expect(result!.errors.join(" ")).toContain("tenant_configs");
    expect(calls.find((c) => c[0] === "record")[1]).toBe("pending");
  });

  it("is idempotent on rerun: deduped tasks still count as provisioned", async () => {
    const { store } = fakeStore({
      ensureStarterTask: vi.fn(async () => false), // marker already exists
    });
    const result = await provisionSignupOnboarding(
      { userId: 7, teamId: 42, programSlug: "solar" }, store, { now: NOW, logger: silent },
    );
    // Existing team, tenant absent in this fake -> pending only for tenant.
    expect(result!.starterTasksCreated).toBe(0);
    expect(result!.steps.starterTasks).toBe("done");
  });

  it("a failing state record degrades status to pending without throwing", async () => {
    const { store } = fakeStore({
      recordState: vi.fn(async () => { throw new Error("boom"); }),
    });
    const result = await provisionSignupOnboarding(
      { userId: 7, programSlug: "solar" }, store, { now: NOW, logger: silent },
    );
    expect(result!.steps.stateRecord).toBe("failed");
    expect(result!.status).toBe("pending");
  });
});

describe("decideSignupTier (fail closed)", () => {
  it("external $50 pending billing with no internal evidence", () => {
    expect(decideSignupTier({})).toMatchObject({
      tier: "external", billing: "pending_billing", monthlyPriceUsd: 50,
      billingStatus: "not_configured", internalReason: null,
    });
    expect(decideSignupTier({ internal: false, joinedViaInvite: false, isAdmin: false }).tier)
      .toBe("external");
  });
  it("internal only via invite, admin, or verified internal flag", () => {
    expect(decideSignupTier({ joinedViaInvite: true })).toMatchObject({
      tier: "internal", billing: "none", monthlyPriceUsd: 0, internalReason: "team_invite" });
    expect(decideSignupTier({ isAdmin: true }).internalReason).toBe("admin");
    expect(decideSignupTier({ internal: true, internalReason: "oceanluxe_email" }))
      .toMatchObject({ tier: "internal", internalReason: "oceanluxe_email" });
    expect(decideSignupTier({ internal: true }).internalReason).toBe("internal_flag");
  });
  it("invite into an existing internal team: internal, row never created/flipped", async () => {
    const { store, calls } = fakeStore();
    const result = await provisionSignupOnboarding(
      { userId: 7, teamId: 99, programSlug: "wholesaling", joinedViaInvite: true },
      store, { now: NOW, logger: silent },
    );
    expect(result).toMatchObject({ tier: "internal", billing: "none", internalReason: "team_invite" });
    const tenant = calls.find((c) => c[0] === "tenant")[1];
    expect(tenant.allowCreate).toBe(false); // existing team's tier untouched
    expect(tenant.tier).toBe("internal");
  });
  it("internal flag personal workspace stays internal/free", async () => {
    const { store, calls } = fakeStore();
    const result = await provisionSignupOnboarding(
      { userId: 7, programSlug: "solar", internal: true, internalReason: "oceanluxe_email" },
      store, { now: NOW, logger: silent },
    );
    expect(result).toMatchObject({ tier: "internal", monthlyPriceUsd: 0 });
    expect(calls.find((c) => c[0] === "tenant")[1].tier).toBe("internal");
  });
});

describe("isMissingSchemaError", () => {
  it("classifies undefined table/column, not other errors", () => {
    expect(isMissingSchemaError({ code: "42P01" })).toBe(true);
    expect(isMissingSchemaError({ cause: { code: "42703" } })).toBe(true);
    expect(isMissingSchemaError(new Error('column "program_slug" does not exist'))).toBe(true);
    expect(isMissingSchemaError(new Error("connection reset"))).toBe(false);
  });
});

// Flatten a drizzle SQL object into [text, params] for assertions.
function flatten(query: any): { text: string; params: any[] } {
  let text = "";
  const params: any[] = [];
  for (const chunk of query.queryChunks || []) {
    if (chunk && Array.isArray(chunk.value)) text += chunk.value.join("");
    else { params.push(chunk); text += "?"; }
  }
  return { text, params };
}

describe("createDbSignupProvisioningStore (mocked executor)", () => {
  it("membership insert is conflict-safe", async () => {
    const seen: any[] = [];
    const store = createDbSignupProvisioningStore(async (q) => { seen.push(flatten(q)); return { rows: [] }; });
    await store.ensureProgramMembership({ programSlug: "solar", userId: 7, teamId: 42, role: "owner" });
    expect(seen[0].text).toContain("INSERT INTO program_members");
    expect(seen[0].text).toContain("ON CONFLICT (program_slug, user_id) DO NOTHING");
    expect(seen[0].params).toEqual(["solar", 7, 42, "owner"]);
  });

  it("tenant create uses the decided tier; existing team absent row is not created", async () => {
    const seen: any[] = [];
    const store = createDbSignupProvisioningStore(async (q) => {
      const f = flatten(q); seen.push(f);
      if (f.text.startsWith("SELECT activation")) return { rows: [] };
      return { rows: [{ id: 1 }] };
    });
    const merge = (existing: unknown) => mergeOnboardingActivation(existing, {
      programSlug: "solar", programName: "Solar", tier: "external", billing: "pending_billing",
      monthlyPriceUsd: 50, billingStatus: "not_configured", internalReason: null,
      status: "provisioned", starterTaskKeys: [], source: "signup", updatedAt: NOW.toISOString(),
    });
    expect(await store.upsertTenantActivation({ teamId: 42, userId: 7, tier: "external", allowCreate: false, merge })).toBe("absent");
    expect(seen.some((s) => s.text.includes("INSERT INTO tenant_configs"))).toBe(false);

    expect(await store.upsertTenantActivation({ teamId: 42, userId: 7, tier: "external", allowCreate: true, merge })).toBe("created");
    const insert = seen.find((s) => s.text.includes("INSERT INTO tenant_configs"));
    expect(insert.text).not.toContain("'internal'");
    expect(insert.params).toContain("external");
    expect(insert.text).toContain("ON CONFLICT (team_id) DO NOTHING");
  });

  it("starter task retries without program_slug pre-migration, deduped by marker", async () => {
    const seen: any[] = [];
    let first = true;
    const store = createDbSignupProvisioningStore(async (q) => {
      const f = flatten(q); seen.push(f);
      if (first) {
        first = false;
        throw Object.assign(new Error('column "program_slug" does not exist'), { code: "42703" });
      }
      return { rows: [{ id: 5 }] };
    });
    const [task] = starterTasksForProgram("solar", "Solar");
    const created = await store.ensureStarterTask({
      userId: 7, programSlug: "solar", task, dueAt: NOW,
    });
    expect(created).toBe(true);
    expect(seen[0].text).toContain("program_slug");
    expect(seen[1].text).not.toContain("program_slug");
    expect(seen[1].text).toContain("WHERE NOT EXISTS");
    expect(seen[1].params).toContain("%[onboarding:solar:a2p-checklist]%");
  });

  it("personal team reuses an existing owned team", async () => {
    const seen: any[] = [];
    const store = createDbSignupProvisioningStore(async (q) => {
      const f = flatten(q); seen.push(f);
      if (f.text.includes("FROM teams")) return { rows: [{ id: 42 }] };
      return { rows: [] };
    });
    expect(await store.ensurePersonalTeam({ userId: 7, name: "Ada — Solar" })).toBe(42);
    expect(seen.some((s) => s.text.includes("INSERT INTO teams"))).toBe(false);
    expect(seen.some((s) => s.text.includes("INSERT INTO team_members"))).toBe(true);
  });
});

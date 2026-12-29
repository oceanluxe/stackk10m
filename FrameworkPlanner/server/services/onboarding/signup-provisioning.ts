// Signup onboarding provisioning: syncs a ?program= signup into the CRM.
//
// Flow (each step independent, fail-soft — signup must never break):
//   1. team            invite/existing team, else a personal workspace team
//   2. membership      program_members row for the new user (idempotent)
//   3. starter tasks   A2P checklist, AI Training, approve scripts, first
//                      list import — program-tagged, deduped by marker
//   4. tenant config   tenant_configs row (internal/free tier, no billing)
//                      with activation/onboarding state merged in
//   5. state record    global_activity_logs entry carrying the final
//                      status, so a pre-migration "pending" is durable
//                      even when tenant_configs/program_members don't exist
//                      yet (parked migrations 0114/0115).
//
// Tier policy: a tenant row is only CREATED (as internal) for a personal
// team created here. Joining an existing team never flips that team's
// tier — resolveTenant fails closed to external when no row exists, and
// signup must not defeat that. An existing row only gets its activation
// state merged; tier/branding are untouched. No billing is charged.
//
// The store is injected so unit tests run against fakes (no prod DB).
import crypto from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { seedProgram } from "../../../shared/programs.js";
import { normalizeActivation, type ActivationState } from "../../../shared/tenant.js";

export type ProvisioningStepStatus = "done" | "pending" | "skipped" | "failed";

export interface StarterTaskDef {
  key: string;
  title: string;
  description: string;
  priority: "high" | "medium";
  dueInDays: number;
  /** Dedupe marker embedded in the description; also the pre-migration
   *  program tag while tasks.program_slug is parked (migration 0115). */
  marker: string;
}

export interface OnboardingState {
  programSlug: string;
  programName: string;
  tier: "internal";
  billing: "none";
  status: "provisioned" | "pending";
  starterTaskKeys: string[];
  source: "signup";
  updatedAt: string;
}

export interface SignupProvisioningResult {
  programSlug: string;
  programName: string;
  teamId: number | null;
  createdTeam: boolean;
  tier: "internal";
  /** "pending" whenever any step is incomplete (e.g. pre-migration). */
  status: "provisioned" | "pending";
  steps: {
    team: ProvisioningStepStatus;
    tenantConfig: ProvisioningStepStatus;
    programMembership: ProvisioningStepStatus;
    starterTasks: ProvisioningStepStatus;
    stateRecord: ProvisioningStepStatus;
  };
  starterTasksCreated: number;
  starterTasksTotal: number;
  errors: string[];
}

export interface SignupProvisioningStore {
  /** Idempotent: returns the user's existing owned team if there is one. */
  ensurePersonalTeam(input: { userId: number; name: string }): Promise<number>;
  ensureProgramMembership(input: {
    programSlug: string;
    userId: number;
    teamId: number | null;
    role: "owner" | "member";
  }): Promise<void>;
  /** Returns true when a new task row was created, false when deduped. */
  ensureStarterTask(input: {
    userId: number;
    programSlug: string;
    task: StarterTaskDef;
    dueAt: Date;
  }): Promise<boolean>;
  /**
   * Merge activation state into tenant_configs. Creates the row as
   * internal/free only when allowCreate (personal team). Returns
   * "absent" when no row exists and creation is not allowed.
   */
  upsertTenantActivation(input: {
    teamId: number;
    userId: number;
    allowCreate: boolean;
    merge: (existing: unknown) => Record<string, unknown>;
  }): Promise<"created" | "existing" | "absent">;
  recordState(input: { userId: number; result: SignupProvisioningResult }): Promise<void>;
}

/** Validate a raw program slug against the seed catalog. Null = unknown. */
export function normalizeProgramSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const slug = raw.trim().toLowerCase();
  if (!slug) return null;
  return seedProgram(slug)?.slug ?? null;
}

export function starterTasksForProgram(programSlug: string, programName: string): StarterTaskDef[] {
  const defs: Array<Omit<StarterTaskDef, "marker">> = [
    {
      key: "a2p-checklist",
      title: "Complete the A2P 10DLC checklist",
      description:
        `Register the brand and campaign for ${programName} texting (business details, website + privacy policy, opt-in/opt-out language) and confirm approval before sending. A2P approval is registration, not consent — when in doubt, escalate to a human and do not send.`,
      priority: "high",
      dueInDays: 3,
    },
    {
      key: "ai-training",
      title: "Complete your AI Training assignment",
      description:
        `Work through the AI Training modules for ${programName} (compliance, scripts, and supervised-send rules) and pass the check before handling live conversations.`,
      priority: "high",
      dueInDays: 7,
    },
    {
      key: "approve-scripts",
      title: `Review and approve your ${programName} scripts`,
      description:
        `Read the seeded ${programName} scripts, adjust them to your voice and market, and approve the final versions. Nothing goes out on unapproved scripts.`,
      priority: "medium",
      dueInDays: 5,
    },
    {
      key: "first-list-import",
      title: "Import your first list",
      description:
        `Bring your first ${programName} list into the CRM (CSV import), check the field mapping and dedupe report, and confirm the records landed in the right program.`,
      priority: "medium",
      dueInDays: 7,
    },
  ];
  return defs.map((d) => ({
    ...d,
    description: `${d.description}\n[onboarding:${programSlug}:${d.key}]`,
    marker: `[onboarding:${programSlug}:${d.key}]`,
  }));
}

/** Merge onboarding state into a tenant activation blob, preserving the
 *  existing activation steps / AI-assistant state. */
export function mergeOnboardingActivation(
  existing: unknown,
  onboarding: OnboardingState,
): Record<string, unknown> {
  const base: ActivationState = normalizeActivation(existing);
  return { ...base, onboarding };
}

function errorCode(e: any): string {
  return String(e?.code || e?.cause?.code || "");
}
function errorMessage(e: any): string {
  return String(e?.message || e?.cause?.message || e || "unknown error").slice(0, 300);
}
/** Postgres undefined_table / undefined_column: provisioning schema not
 *  migrated yet — a pending state, not a signup failure. */
export function isMissingSchemaError(e: any): boolean {
  const code = errorCode(e);
  if (code === "42P01" || code === "42703") return true;
  const msg = errorMessage(e).toLowerCase();
  return msg.includes("does not exist") && (msg.includes("relation") || msg.includes("column"));
}

export async function provisionSignupOnboarding(
  input: {
    userId: number;
    firstName?: string | null;
    lastName?: string | null;
    /** Team the user already joined (invite) or was assigned, if any. */
    teamId?: number | null;
    programSlug: unknown;
  },
  store: SignupProvisioningStore,
  opts: { now?: Date; logger?: Pick<Console, "warn" | "error"> } = {},
): Promise<SignupProvisioningResult | null> {
  const programSlug = normalizeProgramSlug(input.programSlug);
  if (!programSlug) return null;
  const program = seedProgram(programSlug)!;
  const now = opts.now ?? new Date();
  const logger = opts.logger ?? console;

  const result: SignupProvisioningResult = {
    programSlug,
    programName: program.name,
    teamId: input.teamId ?? null,
    createdTeam: false,
    tier: "internal",
    status: "pending",
    steps: {
      team: "skipped",
      tenantConfig: "skipped",
      programMembership: "skipped",
      starterTasks: "skipped",
      stateRecord: "skipped",
    },
    starterTasksCreated: 0,
    starterTasksTotal: 0,
    errors: [],
  };

  const runStep = async (
    step: keyof SignupProvisioningResult["steps"],
    fn: () => Promise<ProvisioningStepStatus>,
  ): Promise<void> => {
    try {
      result.steps[step] = await fn();
    } catch (e: any) {
      result.steps[step] = isMissingSchemaError(e) ? "pending" : "failed";
      const detail = `${step}: ${errorMessage(e)}`;
      result.errors.push(detail);
      logger.warn(`[Onboarding] signup provisioning ${detail} (userId=${input.userId} program=${programSlug})`);
    }
  };

  // 1. Team: existing/invite team wins; otherwise a personal workspace so
  //    the tenant config has a team to attach to.
  if (result.teamId) {
    result.steps.team = "done";
  } else {
    await runStep("team", async () => {
      const ownerName = [input.firstName, input.lastName].map((s) => String(s || "").trim()).filter(Boolean).join(" ");
      result.teamId = await store.ensurePersonalTeam({
        userId: input.userId,
        name: ownerName ? `${ownerName} — ${program.name}` : `${program.name} workspace`,
      });
      result.createdTeam = true;
      return "done";
    });
  }

  // 2. Program membership (owner of a personal workspace, else member).
  await runStep("programMembership", async () => {
    await store.ensureProgramMembership({
      programSlug,
      userId: input.userId,
      teamId: result.teamId,
      role: result.createdTeam ? "owner" : "member",
    });
    return "done";
  });

  // 3. Starter tasks, program-tagged and deduped by marker.
  const tasks = starterTasksForProgram(programSlug, program.name);
  result.starterTasksTotal = tasks.length;
  await runStep("starterTasks", async () => {
    let created = 0;
    for (const task of tasks) {
      const dueAt = new Date(now.getTime() + task.dueInDays * 24 * 60 * 60 * 1000);
      if (await store.ensureStarterTask({ userId: input.userId, programSlug, task, dueAt })) created++;
    }
    result.starterTasksCreated = created;
    return "done";
  });

  const incomplete = () =>
    Object.values(result.steps).some((s) => s === "pending" || s === "failed");

  // 4. Tenant config + activation/onboarding state. Runs after membership
  //    and tasks so the stored status reflects them; its own failure
  //    (pre-migration) leaves the step pending, recorded in step 5.
  if (result.teamId) {
    const teamId = result.teamId;
    await runStep("tenantConfig", async () => {
      const onboarding: OnboardingState = {
        programSlug,
        programName: program.name,
        tier: "internal",
        billing: "none",
        status: incomplete() ? "pending" : "provisioned",
        starterTaskKeys: tasks.map((t) => t.key),
        source: "signup",
        updatedAt: now.toISOString(),
      };
      const outcome = await store.upsertTenantActivation({
        teamId,
        userId: input.userId,
        allowCreate: result.createdTeam,
        merge: (existing) => mergeOnboardingActivation(existing, onboarding),
      });
      // Existing team with no tenant row: tier stays the team's decision
      // (fail-closed external) — tracked as pending, never silently flipped.
      return outcome === "absent" ? "pending" : "done";
    });
  } else {
    result.steps.tenantConfig = "pending";
  }

  result.status = incomplete() ? "pending" : "provisioned";

  // 5. Durable state record (also the pre-migration pending record).
  await runStep("stateRecord", async () => {
    await store.recordState({ userId: input.userId, result });
    return "done";
  });
  // A failed state record must not retroactively change the status the
  // record itself would have carried; surface it via steps/errors only.
  if (result.steps.stateRecord !== "done") result.status = "pending";

  return result;
}

// ── DB-backed store ────────────────────────────────────────────────────────

export type SqlExecutor = (query: SQL) => Promise<any>;

function rowsOf(r: any): any[] {
  return r?.rows ?? (Array.isArray(r) ? r : []);
}

export function createDbSignupProvisioningStore(execute: SqlExecutor): SignupProvisioningStore {
  return {
    async ensurePersonalTeam({ userId, name }) {
      const existing = rowsOf(
        await execute(sql`SELECT id FROM teams WHERE owner_id = ${userId} ORDER BY id LIMIT 1`),
      )[0];
      let teamId = existing?.id ? Number(existing.id) : null;
      if (!teamId) {
        const inviteCode = crypto.randomBytes(6).toString("hex");
        const created = rowsOf(
          await execute(sql`
            INSERT INTO teams (name, description, owner_id, invite_code, is_active)
            VALUES (${name}, ${"Personal workspace created at signup"}, ${userId}, ${inviteCode}, true)
            RETURNING id`),
        )[0];
        teamId = Number(created.id);
      }
      await execute(sql`
        INSERT INTO team_members (team_id, user_id, role, joined_at, status)
        SELECT ${teamId}, ${userId}, 'owner', now(), 'active'
        WHERE NOT EXISTS (
          SELECT 1 FROM team_members WHERE team_id = ${teamId} AND user_id = ${userId}
        )`);
      return teamId;
    },

    async ensureProgramMembership({ programSlug, userId, teamId, role }) {
      await execute(sql`
        INSERT INTO program_members (program_slug, user_id, team_id, role)
        VALUES (${programSlug}, ${userId}, ${teamId}, ${role})
        ON CONFLICT (program_slug, user_id) DO NOTHING`);
    },

    async ensureStarterTask({ userId, programSlug, task, dueAt }) {
      // Marker contains only [a-z0-9:-] plus brackets, so it is LIKE-safe.
      const pattern = `%${task.marker}%`;
      const insert = (withProgramSlug: boolean) =>
        withProgramSlug
          ? execute(sql`
              INSERT INTO tasks (title, program_slug, description, type, due_at, priority, status, assigned_to_user_id, created_by)
              SELECT ${task.title}, ${programSlug}, ${task.description}, 'onboarding', ${dueAt.toISOString()}, ${task.priority}, 'open', ${userId}, ${userId}
              WHERE NOT EXISTS (
                SELECT 1 FROM tasks WHERE assigned_to_user_id = ${userId} AND description LIKE ${pattern}
              )
              RETURNING id`)
          : execute(sql`
              INSERT INTO tasks (title, description, type, due_at, priority, status, assigned_to_user_id, created_by)
              SELECT ${task.title}, ${task.description}, 'onboarding', ${dueAt.toISOString()}, ${task.priority}, 'open', ${userId}, ${userId}
              WHERE NOT EXISTS (
                SELECT 1 FROM tasks WHERE assigned_to_user_id = ${userId} AND description LIKE ${pattern}
              )
              RETURNING id`);
      try {
        return rowsOf(await insert(true)).length > 0;
      } catch (e: any) {
        // tasks.program_slug is parked pre-migration (0115): retry without
        // the column; the description marker still program-tags the task.
        if (!isMissingSchemaError(e)) throw e;
        return rowsOf(await insert(false)).length > 0;
      }
    },

    async upsertTenantActivation({ teamId, userId, allowCreate, merge }) {
      const row = rowsOf(
        await execute(sql`SELECT activation FROM tenant_configs WHERE team_id = ${teamId} LIMIT 1`),
      )[0];
      if (row) {
        const activation = merge(row.activation);
        await execute(sql`
          UPDATE tenant_configs
          SET activation = ${JSON.stringify(activation)}::jsonb, updated_by = ${userId}, updated_at = now()
          WHERE team_id = ${teamId}`);
        return "existing";
      }
      if (!allowCreate) return "absent";
      const activation = merge(null);
      const inserted = rowsOf(
        await execute(sql`
          INSERT INTO tenant_configs (team_id, tier, branding, activation, updated_by)
          VALUES (${teamId}, 'internal', '{}'::jsonb, ${JSON.stringify(activation)}::jsonb, ${userId})
          ON CONFLICT (team_id) DO NOTHING
          RETURNING id`),
      );
      if (inserted.length > 0) return "created";
      // Lost a create race: merge into the row that now exists.
      const raced = rowsOf(
        await execute(sql`SELECT activation FROM tenant_configs WHERE team_id = ${teamId} LIMIT 1`),
      )[0];
      if (raced) {
        await execute(sql`
          UPDATE tenant_configs
          SET activation = ${JSON.stringify(merge(raced.activation))}::jsonb, updated_by = ${userId}, updated_at = now()
          WHERE team_id = ${teamId}`);
      }
      return "existing";
    },

    async recordState({ userId, result }) {
      await execute(sql`
        INSERT INTO global_activity_logs (user_id, action, description, metadata)
        VALUES (
          ${userId},
          'signup_onboarding_provisioning',
          ${`Program onboarding ${result.status} for ${result.programSlug}`},
          ${JSON.stringify({
            programSlug: result.programSlug,
            teamId: result.teamId,
            createdTeam: result.createdTeam,
            tier: result.tier,
            billing: "none",
            status: result.status,
            steps: result.steps,
            starterTasksCreated: result.starterTasksCreated,
            starterTasksTotal: result.starterTasksTotal,
            errors: result.errors,
          })}
        )`);
    },
  };
}

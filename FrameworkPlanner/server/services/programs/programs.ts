// Program persistence: seed catalog merged with DB rows (picker works
// pre-migration), snapshot clone config-only, wizard import inserts valid
// rows tagged to program and reports every rejection.
import { sql } from "drizzle-orm";
import { db } from "../../db.js";
import { SEED_PROGRAMS, cloneProgramConfig, parseWizardImportCsv, seedProgram, validateProgramConfig, type ProgramConfig } from "../../../shared/programs.js";

export async function listPrograms(teamId?: number | null): Promise<ProgramConfig[]> {
  const bySlug = new Map(SEED_PROGRAMS.map(p => [p.slug, p]));
  try {
    const res: any = await db.execute(sql`SELECT slug, name, config FROM programs WHERE team_id IS NULL OR team_id = ${teamId ?? null}`);
    for (const r of res?.rows || []) {
      const v = validateProgramConfig({ ...(r.config || {}), slug: r.slug, name: r.name });
      if (v.ok) bySlug.set(r.slug, v.program);
    }
  } catch { /* pre-migration: seed catalog only */ }
  return [...bySlug.values()];
}
export async function getProgram(slug: string, teamId?: number | null): Promise<ProgramConfig | null> {
  return (await listPrograms(teamId)).find(p => p.slug === slug) || seedProgram(slug);
}
export async function saveProgram(input: { program: ProgramConfig; teamId: number | null; userId: number; clonedFromSlug?: string }) {
  const p = input.program;
  await db.execute(sql`
    INSERT INTO programs (slug, team_id, name, config, cloned_from_slug, created_by)
    VALUES (${p.slug}, ${input.teamId}, ${p.name}, ${JSON.stringify(p)}::jsonb, ${input.clonedFromSlug || null}, ${input.userId})
    ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name, config=EXCLUDED.config, updated_at=NOW()`);
  await db.execute(sql`
    INSERT INTO program_members (program_slug, user_id, team_id, role)
    VALUES (${p.slug}, ${input.userId}, ${input.teamId}, 'owner')
    ON CONFLICT (program_slug, user_id) DO NOTHING`);
  return p;
}
export async function cloneProgram(input: { sourceSlug: string; name: string; slug?: string; teamId: number | null; userId: number }) {
  const source = await getProgram(input.sourceSlug, input.teamId);
  if (!source) throw new Error(`Source program "${input.sourceSlug}" not found`);
  const cloned = cloneProgramConfig(source, { name: input.name, slug: input.slug });
  if (await getProgram(cloned.slug, input.teamId)) throw new Error(`Program slug "${cloned.slug}" already exists`);
  return saveProgram({ program: cloned, teamId: input.teamId, userId: input.userId, clonedFromSlug: source.slug });
}
export async function wizardImport(input: { programSlug: string; csv: string; dryRun?: boolean }) {
  const parsed = parseWizardImportCsv(input.csv);
  let inserted = 0; const errors = [...parsed.rejected];
  if (!input.dryRun) {
    for (const [i, r] of parsed.accepted.entries()) {
      try {
        await db.execute(sql`
          INSERT INTO leads (address, city, state, zip_code, owner_name, owner_phone, owner_email, source, program_slug)
          VALUES (${r.address}, ${r.city || "Unknown"}, ${r.state || "FL"}, ${r.zipCode || "00000"}, ${r.ownerName}, ${r.ownerPhone}, ${r.ownerEmail}, 'setup-wizard-import', ${input.programSlug})`);
        inserted++;
      } catch (e: any) { errors.push({ line: i + 2, reason: `Insert failed: ${e?.message || "unknown"}` }); }
    }
  }
  return { programSlug: input.programSlug, dryRun: Boolean(input.dryRun), total: parsed.total,
    accepted: parsed.accepted.length, inserted, rejected: errors.length, errors };
}

/** Program memberships for a user (program_members). Empty = no explicit
 *  memberships recorded (seed-catalog legacy); callers decide policy. */
export async function listUserProgramMemberships(userId: number): Promise<string[]> {
  try {
    const res: any = await db.execute(sql`SELECT program_slug FROM program_members WHERE user_id = ${userId}`);
    return (res?.rows || []).map((r: any) => String(r.program_slug)).filter(Boolean);
  } catch { return []; }
}
export async function programHasMembers(slug: string): Promise<boolean> {
  try {
    const res: any = await db.execute(sql`SELECT 1 FROM program_members WHERE program_slug = ${slug} LIMIT 1`);
    return (res?.rows || []).length > 0;
  } catch { return false; }
}

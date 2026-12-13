import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { PROGRAM_BUILD_FORBIDDEN, SEED_PROGRAMS, canBuildPrograms, cloneProgramConfig, parseWizardImportCsv, programFeaturesForTier, seedProgram, validateProgramConfig } from "../shared/programs";

describe("multi-program sales tool (BMAD)", () => {
  it("seeds Benji's 8 programs with honest known pricing", () => {
    expect(SEED_PROGRAMS.map(p=>p.slug)).toEqual(["wholesaling","working-pros","solar","sofi-referrals","tech-devices","merchant-world","home-build","digital-services"]);
    expect(SEED_PROGRAMS.every(p=>p.monthlyPriceUsd===50 && p.aiAssistantIncluded)).toBe(true);
    expect(seedProgram("working-pros")!.commissionRule.rateLabel).toContain("$3");
    expect(seedProgram("tech-devices")!.offer).toContain("$45/hr");
    expect(seedProgram("digital-services")!.offer).toContain("$250");
    expect(seedProgram("merchant-world")!.commissionRule.rateLabel).toContain("10%");
  });
  it("snapshot clone copies config only, new slug, source unchanged", () => {
    const src = seedProgram("wholesaling")!;
    const clone = cloneProgramConfig(src, { name:"Wholesaling — Tampa" });
    expect(clone.slug).toBe("wholesaling-tampa");
    expect(clone.pipelineStages).toEqual(src.pipelineStages);
    expect((clone as any).leads).toBeUndefined();
    expect(src.slug).toBe("wholesaling");
    expect(()=>cloneProgramConfig(src,{name:"Wholesaling / Ocean Luxe",slug:"wholesaling"})).toThrow();
  });
  it("external tier blocks dialer/rvm/skip-trace per program, internal full", () => {
    const p = seedProgram("wholesaling")!;
    expect(programFeaturesForTier(p,"external").dialer).toBe(false);
    expect(programFeaturesForTier(p,"external").mailer).toBe(true);
    expect(programFeaturesForTier(p,"internal").dialer).toBe(true);
  });
  it("wizard import validates and reports counts, no silent failure", () => {
    const r = parseWizardImportCsv("address,city,state,zip,owner,phone,email\n1 Main St,Orlando,FL,32805,Kim,,kim@example.com\n,Orlando,FL,32805,No Addr,,\n2 Oak St,Orlando,FL,32805,Bad,,not-an-email");
    expect(r.total).toBe(3); expect(r.accepted).toHaveLength(1); expect(r.rejected).toHaveLength(2);
    expect(parseWizardImportCsv("city\nOrlando").rejected[0].reason).toContain("address");
  });
  it("validate rejects empty, defaults stages from seed", () => {
    expect(validateProgramConfig({}).ok).toBe(false);
    const v = validateProgramConfig({ slug:"solar", name:"Solar" });
    expect(v.ok && v.program.pipelineStages.length).toBeGreaterThan(3);
  });
});

describe("program-building access control (admins/super admins only)", () => {
  it("allows super admin, admin role, and team admin/owner", () => {
    expect(canBuildPrograms({ isSuperAdmin:true, role:"user" })).toBe(true);
    expect(canBuildPrograms({ isSuperAdmin:false, role:"admin" })).toBe(true);
    expect(canBuildPrograms({ role:"Admin" })).toBe(true);
    expect(canBuildPrograms({ role:"super_admin" })).toBe(true);
    expect(canBuildPrograms({ role:"user" }, "admin")).toBe(true);
    expect(canBuildPrograms({ role:"user" }, "owner")).toBe(true);
  });
  it("denies managers, members, viewers, agents and anonymous", () => {
    for (const role of ["manager","member","viewer","agent","team_leader","va","concierge","user","",null,undefined])
      expect(canBuildPrograms({ role } as any)).toBe(false);
    expect(canBuildPrograms({ role:"manager" }, "member")).toBe(false);
    expect(canBuildPrograms({ role:"user" }, "viewer")).toBe(false);
    expect(canBuildPrograms(null)).toBe(false);
    expect(canBuildPrograms(undefined)).toBe(false);
    expect(PROGRAM_BUILD_FORBIDDEN).toContain("admins or super admins");
  });
  it("server enforces builder on create/clone/edit, picker public, import member", () => {
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    // create, clone and edit all go through requireProgramBuilder (403 otherwise)
    expect(routes).toContain('app.post("/api/programs", async (req, res) => {\n    try { const ctx = await requireProgramBuilder(req, res)');
    expect(routes).toContain('app.post("/api/programs/:slug/clone", async (req, res) => {\n    try { const ctx = await requireProgramBuilder(req, res)');
    expect(routes).toContain('app.patch("/api/programs/:slug", async (req, res) => {\n    try { const ctx = await requireProgramBuilder(req, res)');
    expect(routes).toContain("res.status(403).json({ message: PROGRAM_BUILD_FORBIDDEN })");
    // public picker stays unauthenticated read-only
    expect(routes).toContain('app.get("/api/public/programs", async (_req, res)');
    // wizard import into an existing program stays member-level
    expect(routes).toContain('app.post("/api/programs/:slug/wizard/import", async (req, res) => {\n    try { const ctx = await requireActiveTeam(req, res, { minRole:"member" })');
    // GET /api/programs reports server verdict for UI gating
    expect(routes).toContain("canBuildPrograms: canBuildPrograms(user, membership?.role)");
  });
  it("UI gates builder controls, picker/switcher/import unchanged", () => {
    const ui = readFileSync(new URL("../client/src/pages/programs.tsx", import.meta.url), "utf8");
    expect(ui).toContain("canBuild ?");
    expect(ui).toContain("PROGRAM_BUILD_FORBIDDEN");
    expect(ui).toContain("Create program");
    expect(ui).toContain("Import valid rows");
    const sw = readFileSync(new URL("../client/src/components/layout/ProgramSwitcher.tsx", import.meta.url), "utf8");
    expect(sw).toContain("Active sales program");
    expect(sw).not.toContain("canBuildPrograms");
  });
});

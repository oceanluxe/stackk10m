import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { PROGRAM_BUILD_FORBIDDEN, SEED_PROGRAMS, canBuildPrograms, cloneProgramConfig, parseWizardImportCsv, programFeaturesForTier, seedProgram, validateProgramConfig } from "../shared/programs";

describe("multi-program sales tool (BMAD)", () => {
  it("seeds Benji's 9 programs with honest known pricing", () => {
    expect(SEED_PROGRAMS.map(p=>p.slug)).toEqual(["wholesaling","working-pros","solar","sofi-referrals","tech-devices","merchant-world","wear-goods","home-build","digital-services"]);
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

describe("15-point program definitions + switching scope", () => {
  it("every seed program answers all 15 points or marks TBD", async () => {
    const { PROGRAM_DEFINITION_POINTS, programDefinitionCompleteness } = await import("../shared/programs");
    expect(PROGRAM_DEFINITION_POINTS).toHaveLength(15);
    for (const p of SEED_PROGRAMS) {
      const c = programDefinitionCompleteness(p.definition);
      expect(c.total).toBe(15);
      expect(c.defined + c.draft + c.tbd).toBe(15);
      for (const pt of PROGRAM_DEFINITION_POINTS) {
        const s = p.definition[pt.key];
        expect(s.summary.length).toBeGreaterThan(3);
        if (s.status === "tbd") expect(s.summary.startsWith("TBD")).toBe(true);
      }
    }
    const w = programDefinitionCompleteness(seedProgram("wholesaling")!.definition);
    expect(w.answered).toBe(15);
    expect(seedProgram("wholesaling")!.scripts.every(s=>s.label.startsWith("DRAFT"))).toBe(true);
    expect(seedProgram("working-pros")!.definition.closedPaid.details.join(" ")).toContain("$3");
    expect(seedProgram("solar")!.definition.closedPaid.details.join(" ")).toContain("$16");
    expect(seedProgram("sofi-referrals")!.definition.offer.details.join(" ")).toContain("P2P not eligible");
    expect(seedProgram("merchant-world")!.definition.identity.details.join(" ")).toContain("never vendors");
  });
  it("validate preserves definition, price, scripts, commission from builder", () => {
    const v = validateProgramConfig({ slug:"solar", name:"Solar", monthlyPriceUsd:50,
      commissionRule:{closedDefinition:"Commission paid",payPath:"Partner",rateLabel:"Hourly + commission"},
      channels:["field_mode"], relasWeights:{absentee:5},
      scripts:[{key:"opener",label:"DRAFT Opener",body:"hi"}],
      definition:{ metrics:{status:"defined",summary:"Doors to paid",details:[]} } });
    expect(v.ok).toBe(true);
    if (v.ok) { expect(v.program.definition.metrics.summary).toContain("Doors");
      expect(v.program.relasWeights.absentee).toBe(5);
      expect(v.program.scripts[0].label).toContain("DRAFT"); }
  });
  it("list screens + server scope by active program, guard intact", () => {
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    expect(routes).toContain('programSlug: leadScope.garden ? undefined : (leadScope.program || undefined)');
    expect(routes).toContain('scopeByProgram(fetched || [], program)');
    expect(routes).toContain('programSlug: taskScope.garden ? undefined : (q as any).program');
    expect(routes).toContain("requireProgramBuilder");
    for (const f of ["leads.tsx","properties.tsx","tasks.tsx"]) {
      const ui = readFileSync(new URL(`../client/src/pages/${f}`, import.meta.url), "utf8");
      expect(ui).toContain("useActiveProgram");
      expect(ui).toContain("program");
    }
    const builder = readFileSync(new URL("../client/src/pages/programs.tsx", import.meta.url), "utf8");
    for (const label of ["15-point definition","RELAS weights","Commission / rate","Scripts","Channels","Monthly price"])
      expect(builder).toContain(label);
  });
});

describe("Phase A universal program framework", () => {
  it("labels come from program config for all 9 programs", async () => {
    const { programLabel, UNIVERSAL_PAGES } = await import("../shared/programs");
    expect(UNIVERSAL_PAGES).toContain("partners");
    for (const p of SEED_PROGRAMS) for (const page of UNIVERSAL_PAGES)
      expect(programLabel(p, page).length).toBeGreaterThan(2);
    expect(programLabel(seedProgram("wholesaling")!, "partners")).toBe("Buyers");
    expect(programLabel(seedProgram("working-pros")!, "partners")).toBe("Pros");
    expect(programLabel(seedProgram("merchant-world")!, "partners")).toBe("Merchants");
    expect(programLabel(seedProgram("wholesaling")!, "calculator")).toContain("MAO");
    expect(programLabel(seedProgram("sofi-referrals")!, "contacts")).toBe("Friends");
  });
  it("modules intersect program config with tier; payments placeholder off", async () => {
    const { moduleEnabledForProgram, programNavVisible, programNavLabel } = await import("../shared/programs");
    const w = seedProgram("wholesaling")!, sofi = seedProgram("sofi-referrals")!;
    expect(moduleEnabledForProgram(w, "internal", "field_capture")).toBe(true);
    expect(moduleEnabledForProgram(w, "external", "dialer")).toBe(false); // tier subset
    expect(moduleEnabledForProgram(sofi, "internal", "assets")).toBe(false);
    expect(moduleEnabledForProgram(sofi, "internal", "field_capture")).toBe(false);
    for (const p of SEED_PROGRAMS) expect(moduleEnabledForProgram(p, "internal", "payments")).toBe(false);
    expect(programNavVisible(sofi, "internal", "/field")).toBe(false);
    expect(programNavLabel(w, "/buyers", "Partners")).toBe("Buyers");
    expect(programNavLabel(seedProgram("home-build")!, "/buyers", "Partners")).toBe("Skilled Providers");
  });
  it("scoping filters by program, garden internal-only", async () => {
    const { scopeByProgram, canUseGardenView, ALL_PROGRAMS } = await import("../shared/programs");
    const rows = [{id:1,programSlug:"wholesaling"},{id:2,programSlug:"solar"},{id:3}];
    expect(scopeByProgram(rows, "wholesaling").map(r=>r.id)).toEqual([1,3]);
    expect(scopeByProgram(rows, "solar").map(r=>r.id)).toEqual([2]);
    expect(scopeByProgram(rows, ALL_PROGRAMS)).toHaveLength(3);
    expect(canUseGardenView("internal")).toBe(true);
    expect(canUseGardenView("external")).toBe(false);
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    const authz = readFileSync(new URL("../server/authz.ts", import.meta.url), "utf8");
    expect(routes + authz).toContain("GARDEN_INTERNAL_ONLY");
    expect(routes).toContain("gardenViewAvailable: canUseGardenView(config.tier)");
    for (const frag of ['scopeByProgram(rows as any, scope.program)','scopeByProgram(items as any, scope.program)','scopeByProgram(buyers as any, scope.program)','resolveProgramScope(req, res, user)'])
      expect(routes).toContain(frag);
    const sw = readFileSync(new URL("../client/src/components/layout/ProgramSwitcher.tsx", import.meta.url), "utf8");
    expect(sw).toContain("gardenViewAvailable");
    expect(sw).toContain("All programs (garden)");
  });
  it("custom fields: cap, def validation, value validation", async () => {
    const { validateCustomFieldDefs, validateCustomFieldValues, EXTERNAL_CUSTOM_FIELD_CAP } = await import("../shared/programs");
    const many = Array.from({length: EXTERNAL_CUSTOM_FIELD_CAP + 1}, (_,i)=>({entity:"lead",key:`f${i}`,label:`F${i}`,type:"text"}));
    expect(validateCustomFieldDefs(many, "external").ok).toBe(false);
    expect(validateCustomFieldDefs(many, "internal").ok).toBe(true);
    expect(validateCustomFieldDefs([{entity:"lead",key:"x",label:"X",type:"bogus"}], "internal").ok).toBe(false);
    expect(validateCustomFieldDefs([{entity:"lead",key:"x",label:"X",type:"text"},{entity:"lead",key:"x",label:"Y",type:"text"}], "internal").ok).toBe(false);
    const v = validateProgramConfig({ slug:"solar", name:"Solar", customFields:many }, { tier:"external" });
    expect(v.ok).toBe(false);
    const defs = seedProgram("sofi-referrals")!.customFields;
    // Intake-required SoFi fields are required:true (Dec 29, 2026): product
    // interest alone no longer validates; the full required set does.
    expect(validateCustomFieldValues(defs, "lead", { product_interest:"Banking" }).ok).toBe(false);
    expect(validateCustomFieldValues(defs, "lead", { product_interest:"Banking",
      direct_relationship_basis:"Friend", disclosure_given:true,
      existing_sofi_product_check:"None" }).ok).toBe(true);
    expect(validateCustomFieldValues(defs, "lead", { product_interest:"Nope" }).ok).toBe(false);
    expect(validateCustomFieldValues(defs, "lead", { unknown:1 }).ok).toBe(false);
    const mig = readFileSync(new URL("../migrations/parked-2026-12-15/0116_universal_program_phase_a.sql", import.meta.url), "utf8");
    for (const t of ["buyers","contracts","campaigns"]) expect(mig).toContain(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS program_slug`);
    expect(mig).toContain("custom_fields jsonb");
    const builder = readFileSync(new URL("../client/src/pages/programs.tsx", import.meta.url), "utf8");
    for (const label of ["Page/entity labels JSON","Modules JSON","Custom fields JSON"]) expect(builder).toContain(label);
    const sidebar = readFileSync(new URL("../client/src/components/layout/Sidebar.tsx", import.meta.url), "utf8");
    expect(sidebar).toContain("programNavVisible");
    expect(sidebar).toContain("programNavLabel");
  });
});

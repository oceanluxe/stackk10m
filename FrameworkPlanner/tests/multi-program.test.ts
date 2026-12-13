import { describe, expect, it } from "vitest";
import { SEED_PROGRAMS, cloneProgramConfig, parseWizardImportCsv, programFeaturesForTier, seedProgram, validateProgramConfig } from "../shared/programs";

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

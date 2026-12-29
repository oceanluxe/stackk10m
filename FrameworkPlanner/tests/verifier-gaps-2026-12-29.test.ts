// Verifier gaps 2026-12-29: fail-closed defaults across ProgramSwitcher,
// automations, e-sign Spanish, and AI Training persistence. Signup tier
// cases live in tests/signup-provisioning.test.ts.
import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import {
  NO_PROGRAMS_ASSIGNED_MESSAGE, SEED_PROGRAMS, gardenVisibleForCaller,
  resolveActiveProgramSlug, visibleProgramsForCaller,
} from "../shared/programs";
import {
  DEFAULT_AUTOMATION_ENABLED, buildAutomationPayload, emptyAutomationForm,
} from "../client/src/lib/automation-wizard";
import { ESIGN_SIGN_STRINGS, normalizeEsignLang } from "../shared/esign-sign-i18n";
import {
  ESIGN_CONSENT_TEXT, ESIGN_CONSENT_TEXT_ES, esignConsentTextForLanguage,
  normalizeEsignLanguage, signEnvelopeSchema,
} from "../server/esign/types";
import {
  AI_TRAINING_ACTIVITY_ACTION, aiTrainingExportJson,
  buildAiTrainingActivityPayload, parseAiTrainingActivity,
  scoreTest, trainingProgram,
} from "../shared/ai-training";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

describe("1) ProgramSwitcher fail closed", () => {
  it("non-admin with zero memberships sees NO programs; admin sees all", () => {
    expect(visibleProgramsForCaller({ programs: SEED_PROGRAMS, memberships: [], isAdmin: false }))
      .toEqual([]);
    expect(visibleProgramsForCaller({ programs: SEED_PROGRAMS, memberships: null, isAdmin: false }))
      .toEqual([]);
    expect(visibleProgramsForCaller({ programs: SEED_PROGRAMS, memberships: [], isAdmin: true }))
      .toHaveLength(SEED_PROGRAMS.length);
    expect(visibleProgramsForCaller({
      programs: SEED_PROGRAMS, memberships: ["solar", "bogus"], isAdmin: false,
    }).map((p) => p.slug)).toEqual(["solar"]);
  });
  it("garden hidden for zero-membership non-admin, shown for admin/member", () => {
    expect(gardenVisibleForCaller({ memberships: [], isAdmin: false, gardenViewAvailable: true }))
      .toBe(false);
    expect(gardenVisibleForCaller({ memberships: [], isAdmin: true, gardenViewAvailable: true }))
      .toBe(true);
    expect(gardenVisibleForCaller({ memberships: ["solar"], isAdmin: false, gardenViewAvailable: true }))
      .toBe(true);
    expect(gardenVisibleForCaller({ memberships: ["solar"], isAdmin: false, gardenViewAvailable: false }))
      .toBe(false);
  });
  it("stored slug is invalid/cleared for zero-membership non-admin", () => {
    const r = resolveActiveProgramSlug({
      stored: "solar", programs: SEED_PROGRAMS, memberships: [], isAdmin: false,
      gardenViewAvailable: true,
    });
    expect(r.valid).toBe(false);
    expect(r.cleared).toBe(true);
    expect(resolveActiveProgramSlug({
      stored: "all", programs: SEED_PROGRAMS, memberships: [], isAdmin: false,
      gardenViewAvailable: true,
    })).toMatchObject({ valid: false, cleared: true });
    expect(resolveActiveProgramSlug({
      stored: "solar", programs: SEED_PROGRAMS, memberships: ["solar"], isAdmin: false,
    })).toMatchObject({ slug: "solar", valid: true });
    expect(resolveActiveProgramSlug({
      stored: "solar", programs: SEED_PROGRAMS, memberships: [], isAdmin: true,
    })).toMatchObject({ slug: "solar", valid: true });
  });
  it("switcher renders empty/loading state, never the catalog by default", () => {
    const sw = read("../client/src/components/layout/ProgramSwitcher.tsx");
    expect(sw).toContain("visibleProgramsForCaller");
    expect(sw).toContain("NO_PROGRAMS_ASSIGNED_MESSAGE");
    expect(sw).toContain("programsLoaded");
    expect(sw).not.toContain("memberships.length > 0");
    expect(NO_PROGRAMS_ASSIGNED_MESSAGE).toContain("No programs assigned");
  });
});

describe("2) automations default disabled/draft", () => {
  it("form + payload default to disabled; only explicit true enables", () => {
    expect(DEFAULT_AUTOMATION_ENABLED).toBe(false);
    expect(emptyAutomationForm().enabled).toBe(false);
    const base = { name: "x", description: "", trigger: "lead.created", conditions: [], actions: [] };
    expect(buildAutomationPayload(base).enabled).toBe(false);
    expect(buildAutomationPayload({ ...base, enabled: false }).enabled).toBe(false);
    expect(buildAutomationPayload({ ...base, enabled: true }).enabled).toBe(true);
  });
  it("page, server create, and schema default are all draft-first", () => {
    const page = read("../client/src/pages/automations.tsx");
    expect(page).not.toContain("enabled: true");
    expect(page).toContain("emptyAutomationForm");
    expect(page).toContain("disabled draft");
    const routes = read("../server/routes.ts");
    expect(routes).toContain("enabled: base.enabled === true");
    const schema = read("../server/shared-schema.ts");
    const seg = schema.slice(schema.indexOf('pgTable("automations"'));
    expect(seg.slice(0, 500)).toContain('boolean("enabled").default(false)');
  });
});

describe("4) e-sign Spanish signer UI + recorded language", () => {
  it("EN/ES string tables are complete and parallel", () => {
    const en = Object.keys(ESIGN_SIGN_STRINGS.en).sort();
    const es = Object.keys(ESIGN_SIGN_STRINGS.es).sort();
    expect(es).toEqual(en);
    expect(Object.keys(ESIGN_SIGN_STRINGS.es.steps).sort())
      .toEqual(Object.keys(ESIGN_SIGN_STRINGS.en.steps).sort());
    expect(ESIGN_SIGN_STRINGS.en.languageToggle).toBe("Español");
    expect(ESIGN_SIGN_STRINGS.es.languageToggle).toBe("English");
    expect(ESIGN_SIGN_STRINGS.es.signDocument).toContain("Firmar");
    expect(normalizeEsignLang("es-MX")).toBe("es");
    expect(normalizeEsignLang("fr")).toBe("en");
    expect(normalizeEsignLang(undefined)).toBe("en");
  });
  it("consent text exists in both languages and is selected by language", () => {
    expect(ESIGN_CONSENT_TEXT).toContain("electronic");
    expect(ESIGN_CONSENT_TEXT_ES).toContain("electrónicas");
    expect(esignConsentTextForLanguage("es")).toBe(ESIGN_CONSENT_TEXT_ES);
    expect(esignConsentTextForLanguage("en")).toBe(ESIGN_CONSENT_TEXT);
    expect(normalizeEsignLanguage("ES")).toBe("es");
  });
  it("sign payload carries language; default en, es accepted, junk rejected", () => {
    const base = {
      signatureType: "typed", signatureText: "Jane Doe",
      legalName: "Jane Doe", consent: true,
    } as const;
    expect(signEnvelopeSchema.parse(base).language).toBe("en");
    expect(signEnvelopeSchema.parse({ ...base, language: "es" }).language).toBe("es");
    expect(signEnvelopeSchema.parse({ ...base, consentLanguage: "es" }).consentLanguage).toBe("es");
    expect(() => signEnvelopeSchema.parse({ ...base, language: "fr" })).toThrow();
  });
  it("page has toggle + sends language; server records it", () => {
    const page = read("../client/src/pages/esign-sign.tsx");
    expect(page).toContain("esign-lang-toggle");
    expect(page).toContain("ESIGN_SIGN_STRINGS");
    expect(page).toContain("consentLanguage: lang");
    expect(page).toContain("consentTexts");
    const env = read("../server/esign/envelopes.ts");
    expect(env).toContain("esignConsentTextForLanguage(consentLanguage)");
    expect(env).toContain("consentLanguage,");
    expect(env).toContain("meta.consentLanguage");
    const routes = read("../server/routes/esign.ts");
    expect(routes).toContain("req.query.lang");
    expect(routes).toContain("req.body?.language");
  });
});

describe("5) AI Training persistence via existing activity API", () => {
  const program = trainingProgram("wholesaling");
  const allCorrect = Object.fromEntries(program.test.map((q) => [q.id, q.correctIndex]));
  const result = scoreTest(program, allCorrect, "2026-12-29T12:00:00.000Z");

  it("payload uses the activity action with score facts only", () => {
    const p = buildAiTrainingActivityPayload(result, ["lists-relas", "lists-relas"]);
    expect(p.action).toBe(AI_TRAINING_ACTIVITY_ACTION);
    expect(p.description).toContain("100%");
    expect((p.metadata as any).aiTraining.viewedModuleIds).toEqual(["lists-relas"]);
    expect(JSON.stringify(p)).not.toContain("correctIndex");
  });
  it("parses newest own record; ignores other users/programs/junk", () => {
    const older = { ...result, scorePercent: 50, passed: false, takenAt: "2026-12-28T12:00:00.000Z" };
    const rows = [
      { action: AI_TRAINING_ACTIVITY_ACTION, userId: 9,
        metadataParsed: { aiTraining: { result, viewedModuleIds: ["a"] } } },
      { action: AI_TRAINING_ACTIVITY_ACTION, userId: 7,
        metadata: JSON.stringify({ aiTraining: { result: older, viewedModuleIds: [] } }) },
      { action: AI_TRAINING_ACTIVITY_ACTION, userId: 7,
        metadataParsed: { aiTraining: { result, viewedModuleIds: ["lists-relas"] } } },
      { action: "lead.created", userId: 7, metadataParsed: { aiTraining: { result } } },
      { action: AI_TRAINING_ACTIVITY_ACTION, userId: 7, metadata: "{not json" },
      null, "junk",
    ];
    const rec = parseAiTrainingActivity(rows, { userId: 7, programSlug: "wholesaling" });
    expect(rec?.result.scorePercent).toBe(100);
    expect(rec?.viewedModuleIds).toEqual(["lists-relas"]);
    expect(parseAiTrainingActivity(rows, { userId: 7, programSlug: "solar" })).toBeNull();
    expect(parseAiTrainingActivity("nope", { userId: 7, programSlug: "wholesaling" })).toBeNull();
  });
  it("export JSON round-trips the record", () => {
    const parsed = JSON.parse(aiTrainingExportJson({ result, viewedModuleIds: ["x"] }));
    expect(parsed.kind).toBe("luxe-ai-training-result");
    expect(parsed.result.passed).toBe(true);
  });
  it("page saves/loads via /api/activity fail-soft with export", () => {
    const page = read("../client/src/pages/ai-training.tsx");
    expect(page).toContain('apiRequest("POST", "/api/activity"');
    expect(page).toContain('apiRequest("GET", "/api/activity?limit=200")');
    expect(page).toContain("local-only");
    expect(page).toContain("ai-training-export");
    expect(page).toContain("localStorage.setItem(RESULT_KEY");
  });
});

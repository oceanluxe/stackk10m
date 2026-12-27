import { describe, it, expect } from "vitest";
import { TRAINING_PROGRAMS, trainingProgram, scoreTest, agentReadiness } from "../shared/ai-training";

const program = trainingProgram("wholesaling");
const allCorrect = Object.fromEntries(program.test.map((q) => [q.id, q.correctIndex]));

describe("AI training curriculum", () => {
  it("wholesaling pack covers the required modules", () => {
    const ids = program.modules.map((m) => m.id);
    for (const required of ["lists-relas", "scrub-dedupe", "a2p-compliance", "drip-health", "offers-terms", "follow-up-rapport", "buyers-jv-dispo", "closed-paid-escalation"]) {
      expect(ids).toContain(required);
    }
  });

  it("every module has lessons, do/don't, prompt pack, approval gate", () => {
    for (const m of program.modules) {
      expect(m.lessons.length).toBeGreaterThan(2);
      expect(m.doList.length).toBeGreaterThan(0);
      expect(m.dontList.length).toBeGreaterThan(0);
      expect(m.promptPack.length).toBeGreaterThan(50);
      expect(m.approvalGate.length).toBeGreaterThan(10);
    }
  });

  it("prompt packs encode human-approval guardrails", () => {
    const joined = program.modules.map((m) => m.promptPack.toLowerCase()).join(" ");
    expect(joined).toContain("human");
    expect(joined).toContain("escalate");
  });

  it("every test question maps to a real module with a valid answer key", () => {
    const moduleIds = new Set(program.modules.map((m) => m.id));
    for (const q of program.test) {
      expect(moduleIds.has(q.moduleId)).toBe(true);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThan(q.choices.length);
    }
    expect(program.test.filter((q) => q.critical).length).toBeGreaterThanOrEqual(4);
  });
});

describe("test-for-understanding scoring", () => {
  it("perfect score passes and certifies supervised readiness", () => {
    const r = scoreTest(program, allCorrect);
    expect(r.scorePercent).toBe(100);
    expect(r.passed).toBe(true);
    expect(agentReadiness(r, 8, 8)).toBe("certified-supervised");
  });

  it("a critical miss fails even above threshold", () => {
    const answers = { ...allCorrect };
    const critical = program.test.find((q) => q.critical)!;
    answers[critical.id] = (critical.correctIndex + 1) % critical.choices.length;
    const r = scoreTest(program, answers);
    expect(r.scorePercent).toBeGreaterThanOrEqual(program.passThreshold);
    expect(r.passed).toBe(false);
    expect(r.criticalMissed).toContain(critical.id);
    expect(agentReadiness(r, 8, 8)).toBe("remediation-required");
  });

  it("remediation points at missed modules", () => {
    const r = scoreTest(program, {});
    expect(r.passed).toBe(false);
    expect(r.remediation.length).toBeGreaterThan(0);
    for (const rem of r.remediation) expect(rem.moduleTitle.length).toBeGreaterThan(0);
  });

  it("readiness states progress untrained -> in-training", () => {
    expect(agentReadiness(null, 0, 8)).toBe("untrained");
    expect(agentReadiness(null, 3, 8)).toBe("in-training");
  });

  it("unknown program slug falls back to wholesaling pack", () => {
    expect(trainingProgram("solar").slug).toBe("wholesaling");
    expect(TRAINING_PROGRAMS.length).toBeGreaterThanOrEqual(1);
  });
});

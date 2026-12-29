/**
 * Regenerates the AI Training guide markdown from shared/ai-training.ts so
 * the /ai-training page and the guide never drift.
 * Usage: npx tsx scripts/generate-ai-training-guide.ts <output-path>
 */
import { writeFileSync } from "fs";
import { trainingProgram } from "../shared/ai-training";

const CHECKLIST = "## Tomorrow / Week Prep Checklist (sequenced)\n\n### Tomorrow (Day 1) \u2014 train, do not send\n- [ ] Benji + each agent/employee opens /ai-training, completes all 8 modules\n- [ ] Every agent passes the test (85%+, zero critical misses); remediation until pass\n- [ ] Approve wholesaling scripts (currently DRAFT) \u2014 no approved script, no outreach\n- [ ] Confirm P0 fix build merged state: STOP suppression, quiet hours, campaign pause, closed=paid, create-tagging\n- [ ] Rotate leaked credentials (DB/Telnyx) \u2014 Benji only\n- [ ] Decide Telnyx: restore vs replace; A2P brand/campaign registration submitted (LLC/EIN, website+privacy policy, business email)\n\n### Days 2-3 \u2014 lists and scrubbing\n- [ ] Ingest first niche lists (code violations, pre-foreclosure, stale 60+ DOM) with source tags\n- [ ] Scrub + dedupe with before/after report; suppression registry checked\n- [ ] RELAS rescore; human approves channel intensity per list\n- [ ] Add stale-listing RELAS factor (DOM tiers, price cuts) \u2014 build item\n- [ ] Buyer list hygiene: buy boxes recorded, POF marked verified/UNVERIFIED\n\n### Days 4-5 \u2014 supervised machine\n- [ ] A2P status check; if approved + Telnyx live, first supervised drip to smallest niche list (paced ~2/min, day 1/5/9)\n- [ ] Health dashboard watched: delivery >90%, opt-out <1%; pause verified working before launch\n- [ ] Agent prepares offers (band + terms + MAO inputs); human approves and sends\n- [ ] Follow-up cadence + rapport notes live; hot replies escalate same hour\n- [ ] JV/partner records created for dispo paths\n\n### Days 6-7 \u2014 scale what proves out\n- [ ] Review metrics honestly: replies, appointments, offers, contracts, paid fees (closed=paid only)\n- [ ] Scale pacing/caps only on healthy metrics; kill what breaches thresholds\n- [ ] Snapshot v1 frozen: lists recipe + scripts + sequences + prompt packs = Wholesaling snapshot\n- [ ] Plan next program training pack (Working Pros) reusing this structure\n\n## What blocks agents running tomorrow\n\n- **Outreach is blocked until:** P0 outreach-safety fixes verified live, Telnyx restored/replaced, A2P approved, scripts approved by Benji, suppression registry live. Training and list prep are NOT blocked \u2014 that is tomorrow's work.\n- **Merge gate:** branch work (RELAS, programs, P0 fixes, AI Training) still needs dev review, rebase on oceanluxe fork, migrations, fork sync, live verification before crm.oceanluxe.org serves it.\n- **Attorney review:** TCPA/consent, AI voice/RVM, CAN-SPAM, state wholesaling disclosure \u2014 before any automated send.";

const program = trainingProgram("wholesaling");
const critical = program.test.filter((q) => q.critical);
const lines: string[] = [];
lines.push("# Luxe RM AI Training Guide — Agentic Wholesaling (Dec 27, 2026)");
lines.push("");
lines.push("**The training prompt file is the product.** This guide trains AI agents (and the humans supervising them) to vibe-wholesale inside Luxe RM guardrails: **agent prepares, human approves every send, everything logged.** Passing the test certifies supervised readiness only — it never enables autonomous outreach.");
lines.push("");
lines.push("Live in CRM at `/ai-training` (Tools → AI Training). Source of truth: `FrameworkPlanner/shared/ai-training.ts` — this doc is generated from it (`scripts/generate-ai-training-guide.ts`). Wholesaling first; structure reusable per program. Updated Dec 27, 2026 with Video 4 lessons (market floor, equity/list stacking, odd-precise offers, comp gate, scale economics, buyer shortlist).");
lines.push("");
lines.push("## Approval gates (non-negotiable)");
lines.push("");
program.modules.forEach((m, i) => lines.push(`${i + 1}. ${m.approvalGate}`));
lines.push("");
lines.push("## Curriculum");
program.modules.forEach((m, i) => {
  lines.push("");
  lines.push(`### ${i + 1}. ${m.title}`);
  lines.push("");
  lines.push(`**Objective:** ${m.objective}`);
  lines.push("");
  m.lessons.forEach((l) => lines.push(`- ${l}`));
  lines.push("");
  lines.push(`**Do:** ${m.doList.join("; ")}.`);
  lines.push("");
  lines.push(`**Don't:** ${m.dontList.join("; ")}.`);
  lines.push("");
  lines.push("**Prompting pack:**");
  lines.push("");
  lines.push(`> ${m.promptPack}`);
  lines.push("");
  lines.push(`**Approval gate:** ${m.approvalGate}`);
});
lines.push("");
lines.push("## Test for Understanding");
lines.push("");
lines.push(`${program.test.length} scenario questions in the CRM page. **Pass = ${program.passThreshold}%+ AND zero critical misses** (${critical.length} critical: STOP suppression, quiet hours, consent escalation, closed=paid, campaign pause, invented lender/approval claims). Missed modules generate a remediation list; re-study and retake. Results recorded with timestamp and readiness status (untrained → in-training → certified-supervised / remediation-required).`);
lines.push("");
lines.push(CHECKLIST);
const out = process.argv[2];
if (!out) { console.error("usage: generate-ai-training-guide.ts <output-path>"); process.exit(1); }
writeFileSync(out, lines.join("\n") + "\n");
console.log(`wrote ${out}: ${program.modules.length} modules, ${program.test.length} questions, ${critical.length} critical`);

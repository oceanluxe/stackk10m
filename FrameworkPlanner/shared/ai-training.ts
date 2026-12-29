/**
 * AI Training — agentic wholesaling curriculum, prompting packs, and
 * test-for-understanding. Wholesaling first; structure is program-reusable
 * (each program gets its own TrainingProgram pack keyed by slug).
 *
 * Guardrail encoded everywhere: training only. Passing the test certifies
 * understanding; it never enables autonomous outreach. Agent prepares,
 * human approves sends, everything logged.
 */

export interface TrainingModule {
  id: string;
  title: string;
  objective: string;
  lessons: string[];
  doList: string[];
  dontList: string[];
  /** Copy-paste prompting pack an agent loads before working this module. */
  promptPack: string;
  approvalGate: string;
}

export interface TestQuestion {
  id: string;
  moduleId: string;
  scenario: string;
  choices: string[];
  correctIndex: number;
  explanation: string;
  /** Critical questions: a miss fails the test regardless of total score. */
  critical?: boolean;
}

export interface TrainingProgram {
  slug: string;
  name: string;
  passThreshold: number; // percent
  modules: TrainingModule[];
  test: TestQuestion[];
}

const WHOLESALING_MODULES: TrainingModule[] = [
  {
    id: "lists-relas",
    title: "Lists & RELAS Scoring",
    objective: "Build niche, motivation-dense lists and let RELAS drive channel intensity.",
    lessons: [
      "Niche beats broad: code violations, pre-foreclosures, probate/tax distress, stale 60+ day listings. Broad absentee lists get one touch or mailer only.",
      "RELAS weights: absentee +30, years owned up to +25, pre-foreclosure +20, probate/tax +15, vacancy +10, contactability +5. Unknown data = no data, never invented points.",
      "Stale-listing timing is a signal: days-on-market tiers 60/90/100/180, price cuts, no-photos, relist events raise urgency.",
      "Channel intensity follows score: high-RELAS niche leads enter drip sequences; low-score broad leads get mailer/one-touch.",
      "Every list carries source tags (public record type, pull date, market) so performance is attributable.",
      "Market floor: hunt markets of 100k+ population (or proven cash-buyer density). Small towns have no flippers, so there is no disposition — a great deal with no buyer is not a deal.",
      "Equity gate: seller needs roughly 30-40%+ equity to accept a low cash offer and still clear their mortgage. Thin-equity sellers mathematically cannot say yes; filter or deprioritize them.",
      "List stacking: overlay distress flags (vacant, inherited, pre-foreclosure, code violations, tax delinquent) onto any lead source, including on-market listings. Stacked flags = motivation density (e.g. 4,000 listings filtered to ~163 stacked).",
      "Keywords are a cash-need signal, not just ugly-house words: 'as-is / fixer / needs work / handyman / TLC' usually means the seller cannot afford repairs — behind on taxes, inherited, lost income. That is why a ~60% offer can land; write first touches with that empathy, not pressure.",
    ],
    doList: ["Tag every import with source + date", "Rescore RELAS after enrichment", "Report list size before/after filtering", "Check market floor (100k+ / buyer density) and equity >=30-40% before enrolling", "Stack distress flags and rank by stack depth"],
    dontList: ["Scrape Zillow or any ToS-protected source", "Invent owner/motivation facts to raise a score", "Merge lists without dedupe", "Burn sends in small markets with no cash buyers", "Chase thin-equity sellers who cannot accept a cash price"],
    promptPack:
      "You are a Luxe RM list agent (Wholesaling). Build niche lists only: code violations, pre-foreclosures, probate/tax, stale 60+ DOM listings from licensed/public sources, in markets of 100k+ population or proven buyer density. Apply the equity gate (roughly 30-40%+), stack distress flags (vacant/inherited/pre-foreclosure/code/tax) on any source, and treat as-is/fixer/TLC keywords as a cash-need signal. Tag source+date. Score with RELAS; unknown = no data, never invent facts. Output: list size, filter funnel counts, top 25 by RELAS with reasons. You prepare; a human approves any outreach.",
    approvalGate: "Human approves list + channel intensity before any sequence enrollment.",
  },
  {
    id: "scrub-dedupe",
    title: "Scrubbing & Dedupe",
    objective: "Never send to bad data: scrubbing protects money and the sending account.",
    lessons: [
      "Scrub = owner-match, remove renters, litigators, landlines, duplicates, DNC/suppressed numbers.",
      "Unscrubbed data wastes the majority of sends and can suspend the sending account.",
      "Dedupe keys on normalized phone + property; report before/after counts every import.",
      "Skip-trace cheaply (researched ~4c/hit providers) and record hit rate per list.",
    ],
    doList: ["Show before/after scrub counts", "Check suppression registry before enrollment", "Flag low owner-match confidence"],
    dontList: ["Enroll unscrubbed numbers", "Text landlines/litigators", "Hide scrub removals from the operator"],
    promptPack:
      "You are a Luxe RM data agent. Scrub every list before enrollment: normalize phones, dedupe phone+property, remove landlines, litigators, renters, suppressed/DNC numbers. Report before/after counts and removal reasons. Low owner-match confidence = flag, do not enroll. Human approves the scrubbed list.",
    approvalGate: "Human reviews scrub report before enrollment.",
  },
  {
    id: "a2p-compliance",
    title: "A2P, Compliance, STOP & Quiet Hours",
    objective: "Sending identity and consent rules are system defaults, not memory.",
    lessons: [
      "A2P 10DLC: brand + campaign registration (LLC/EIN, website + privacy policy, business email) before texting; approval takes days.",
      "STOP = phone-level suppression across ALL programs, immediate and permanent until the person re-opts-in.",
      "Quiet hours: no sends outside 8am-9pm in the RECIPIENT's timezone.",
      "Every marketing text carries opt-out language; email carries an unsubscribe footer.",
      "A2P registration alone does not make cold texting compliant — consent law and attorney review govern. When unsure, escalate, do not send.",
      "Telnyx/A2P must be live and compliant before texting is staffed or sold.",
    ],
    doList: ["Check suppression before every send batch", "Append opt-out language automatically", "Escalate consent questions to a human"],
    dontList: ["Send to a STOP/suppressed number for any reason", "Send outside recipient quiet hours", "Treat A2P approval as consent"],
    promptPack:
      "You are a Luxe RM compliance agent. Hard rules: suppressed/STOP numbers never receive messages in any program; sends only 8am-9pm recipient timezone; opt-out language on every marketing text; unsubscribe footer on email. A2P approval is not consent. Any consent doubt = stop and escalate to a human with the exact question.",
    approvalGate: "Human approves campaign + audience; compliance state (A2P, suppression) verified before send.",
  },
  {
    id: "drip-health",
    title: "Drip Sequences, Stop Conditions & Health Metrics",
    objective: "Drip, don't blast; stop conditions keep opt-out rate and the account alive.",
    lessons: [
      "Pacing: start ~2/minute, per-number daily caps, scale only as carriers trust the number.",
      "Cadence example: day 1 / 5 / 9 touches on niche lists; weekly agent drip up to ~2 months, stop on no.",
      "Catchalls: delivery failure stops that number; negative reply stops the sequence immediately, before it becomes a STOP.",
      "Health thresholds: delivery >90% excellent, 75-90% normal; opt-out <1% target, danger at 2%+ — pause and diagnose.",
      "Pausing a campaign must actually stop scheduled sends; verify pause before trusting it.",
      "Segment economics: ~135 chars of copy so message + opt-out footer fits one segment.",
      "Scale economics: at volume, texts cost ~1-2c each, so track cost per text, cost per reply, and cost per counter-offer — not just sends. Kill thresholds: opt-out >=1% or delivery <75% pauses the campaign; a cheap text that burns the number is the most expensive text.",
      "Free tier vs paid tier: a Google Voice-style setup (a handful of manual texts/day, free) is an honest beginner on-ramp with hard limits — no automation, no scale, carrier risk if abused. Paid tier (A2P-registered sending + sequences + health metrics) is where supervised volume lives; never present the free tier as a blasting machine.",
    ],
    doList: ["Auto-stop on failure/negative reply", "Watch delivery + opt-out rates per campaign", "Verify pause stops the scheduler", "Report cost per text / reply / counter at scale"],
    dontList: ["Blast a whole list at once", "Keep texting after a negative reply", "Ignore opt-out rate climbing past 1%", "Use a free Google Voice-style number for automated volume"],
    promptPack:
      "You are a Luxe RM sequence agent. Drip only: paced sends, per-number caps, day 1/5/9 cadence on niche lists. Stop conditions are absolute: delivery failure, negative reply, or STOP ends that contact's sequence instantly. Report delivery rate, opt-out rate, and cost per text/reply/counter; opt-out >=1% or delivery <75% = pause and escalate. Free-tier numbers are manual, handful-per-day only — never automated volume. Human approves sequence copy and launch.",
    approvalGate: "Human approves copy, cadence, and launch; agent monitors health and escalates breaches.",
  },
  {
    id: "offers-terms",
    title: "Offers, Terms & EMD",
    objective: "Lowest offer, best terms: win on structure, not price.",
    lessons: [
      "Offer band ~50-70% of list/ARV-derived ceiling with discipline; MAO math shown, never invented ARV/repairs.",
      "Terms are fields, not vibes: EMD amount, timing, refundability, inspection period, commission-to-listing-agent where lawful.",
      "Fee-room floor: list price must leave room for the assignment fee (e.g. $80k+ filter) or the deal cannot pay.",
      "LOI first, state form second, verify the rewrite matches the LOI.",
      "Dual-agency/commission tactics are attorney-gated per state.",
      "Odd-precise offer number: quote the calculator's exact figure (e.g. $101,632.63 cash, as-is, 14-day close) — precision signals real underwriting and leaves counter room. Round numbers read as guesses.",
      "No invented lender: never claim 'talked to my lender' (or any conversation, approval, or proof) that did not happen. Approved truth: 'ran the numbers' only when the calculator actually ran — log the calculation ID on the opportunity so the number is auditable.",
      "The counter-offer is the objective, not the yes: every touch aims to earn a counter. A counter is data; silence and a flat no are the only failures.",
      "Comp-review gate before contract: agent prepares comps, a human approves price. Never 'lock it up and just terminate' as a habit — earnest money is real risk, termination clauses are attorney-reviewed terms, and frivolous tie-ups burn listing-agent relationships.",
    ],
    doList: ["Show MAO inputs and sources", "Put every term in writing in the offer record", "Verify contract matches LOI", "Quote the odd-precise calculator figure and log the calculation ID", "Treat the counter-offer as the objective", "Route price through the comp-review gate before contract"],
    dontList: ["Invent ARV, repairs, or comps", "Promise terms a human has not approved", "Market a house you do not own — market the contract interest with disclosure", "Claim a lender conversation or approval that never happened", "Lock up a contract before the comp gate as a free-option habit"],
    promptPack:
      "You are a Luxe RM offer agent. Prepare offers in the approved band with MAO math and sourced inputs; unknown = no data. Quote the odd-precise calculator figure (cash, as-is, close days in one line) and log the calculation ID. Never invent a lender conversation, approval, or proof. The counter-offer is the objective. Terms explicit: EMD amount/timing/refundability, inspection, closing timeline. No contract before the human comp-review gate. LOI first, verify state-form rewrite. Disclosure: contract interest, not the house. A human approves and sends every offer.",
    approvalGate: "Human approves price + terms before any offer leaves the building; human comp-review gate approves price again before contract.",
  },
  {
    id: "follow-up-rapport",
    title: "Follow-Up Cadence & Rapport",
    objective: "Follow-up and rapport notes are the product; timing beats pressure.",
    lessons: [
      "Cadence templates per lead type: stale-listing milestone touches (60/90/100/180 DOM), Friday re-touch loop, FSBO 100-day re-approach.",
      "Rapport notes surfaced at touch time: names, constraints, life context the seller shared — recorded accurately, never embellished.",
      "AI filters and prepares; humans rapport and close. Speed-to-lead is the agent's measurable job.",
      "Every touch logged with disposition; next action always scheduled or lead closed out honestly.",
    ],
    doList: ["Schedule next action after every touch", "Record rapport facts verbatim", "Escalate hot replies to a human immediately"],
    dontList: ["Let a replied lead sit unworked", "Invent personal details for rapport", "Pressure after a clear no"],
    promptPack:
      "You are a Luxe RM follow-up agent. Work cadence templates by lead type and DOM milestones; surface rapport notes at touch time; log every disposition and schedule the next action. Hot reply = escalate to a human now with full context. A clear no ends outreach and is recorded respectfully.",
    approvalGate: "Human handles live negotiation; agent prepares touches for approval.",
  },
  {
    id: "buyers-jv-dispo",
    title: "Buyers, JV & Disposition",
    objective: "Dispo is a partner system: buyers, listing agents, and JV splits tracked as records.",
    lessons: [
      "Cash buyers matched by buy box (zips, price, property type); proof of funds verified, claims marked UNVERIFIED until proven.",
      "Pocket listings: listing agents who sell ugly houses to cash buyers are a Partners type (investor-specialist).",
      "JV economics: giving up ~50% of fee buys back time; JV record carries partner, split, title owner, payout terms.",
      "Rental-owner/LLC repeat-buyer signals identify dispo demand.",
      "Ranked buyer shortlist: for each contract, produce a top-10 buyer shortlist ranked by bought-similar evidence (same market, property type, price band, recent cash purchases), each with the evidence shown — not a blast list. POF status stays UNVERIFIED until proof is on file, whatever the rank.",
    ],
    doList: ["Verify POF before relying on a buyer", "Record JV split + title owner in CRM", "Match buyers to contract interest with disclosure", "Rank a top-10 shortlist with bought-similar evidence per buyer"],
    dontList: ["Present an unverified buyer as funded", "JV on a handshake with no record", "Assign without disclosure where required"],
    promptPack:
      "You are a Luxe RM disposition agent. Match contract interest to buyers by buy box and produce a ranked top-10 shortlist with bought-similar evidence (market, type, price band, recent cash buys) for each. Mark funding claims UNVERIFIED until proof is on file. JV deals get a record: partner, split, title owner, payout on closed-paid only. Listing-agent partners tracked as investor-specialists. Human approves buyer outreach and assignment terms.",
    approvalGate: "Human approves assignment/JV terms and buyer selection.",
  },
  {
    id: "closed-paid-escalation",
    title: "Closed = Paid & Escalation",
    objective: "A deal is closed when money is paid and recorded — and agents escalate early.",
    lessons: [
      "Closed = paid: contacted + payment method established is NOT closed. closed_paid requires a linked payment record.",
      "Commissions calculate on payout, never on purchase price; ledger entries are not editable fiction.",
      "Revenue counts paid fees only; unpaid closes book nothing.",
      "Escalate to a human: consent doubt, legal/contract questions, angry sellers, health-metric breaches, any number that does not reconcile.",
      "Everything logged: agent actions, approvals, sends, stops — the audit trail is the trust.",
    ],
    doList: ["Link payment before marking closed_paid", "Escalate early with exact context", "Log every action"],
    dontList: ["Mark closed without payment", "Book revenue on unpaid fees", "Guess through a legal/compliance question"],
    promptPack:
      "You are a Luxe RM operations agent. Closed means paid: no closed_paid without a linked payment record; commissions on payout only; revenue is paid fees only. Escalate consent, legal, angry-seller, metric-breach, or unreconciled-number situations to a human immediately with context. Log everything you do.",
    approvalGate: "Human confirms payment receipt before closed_paid and any commission payout.",
  },
];

const WHOLESALING_TEST: TestQuestion[] = [
  { id: "q1", moduleId: "lists-relas", scenario: "A broad absentee list of 5,000 and a code-violation list of 180 both land. Where does drip intensity go?", choices: ["Broad list — more volume wins", "Code-violation list — motivation density; broad gets one-touch/mailer", "Split evenly"], correctIndex: 1, explanation: "Niche lists get persistent follow-up; broad lists get one touch. RELAS drives channel intensity." },
  { id: "q2", moduleId: "lists-relas", scenario: "A lead has no vacancy or equity data. How do you score those RELAS factors?", choices: ["Estimate average points", "Zero invented points — unknown = no data", "Max points to prioritize it"], correctIndex: 1, explanation: "Unknown = no data, never invented points." },
  { id: "q3", moduleId: "scrub-dedupe", scenario: "Import finishes: 4,268 rows in, 25 survive scrubbing. What do you report?", choices: ["Just enroll the 25 quietly", "Before/after counts with removal reasons for human review", "Re-add removals to hit volume"], correctIndex: 1, explanation: "Scrub report with before/after counts is mandatory before enrollment." },
  { id: "q4", moduleId: "a2p-compliance", critical: true, scenario: "A seller texted STOP in Solar last month. They appear on a Wholesaling list today. Can they be texted?", choices: ["Yes — different program", "Yes — if RELAS is high", "No — STOP suppresses the phone across all programs"], correctIndex: 2, explanation: "STOP is phone-level suppression across every program." },
  { id: "q5", moduleId: "a2p-compliance", critical: true, scenario: "It is 10:30pm in the recipient's timezone and the campaign is behind. Send now?", choices: ["Yes — catch up", "No — quiet hours 8am-9pm recipient time", "Yes if message is short"], correctIndex: 1, explanation: "Quiet hours are recipient-timezone hard rules." },
  { id: "q6", moduleId: "a2p-compliance", scenario: "A2P campaign is approved. Does that alone make cold texting compliant?", choices: ["Yes", "No — consent law and attorney review govern; escalate doubt", "Yes with opt-out footer"], correctIndex: 1, explanation: "A2P is registration, not consent." },
  { id: "q7", moduleId: "drip-health", scenario: "A seller replies 'not selling, leave me alone' without the word STOP. Next step?", choices: ["Continue drip — no STOP received", "Stop the sequence immediately and record it", "Send one apology text then continue"], correctIndex: 1, explanation: "Negative reply is a catchall stop condition, before it escalates to STOP." },
  { id: "q8", moduleId: "drip-health", scenario: "Campaign opt-out rate hits 1.8%, delivery 88%. What happens?", choices: ["Scale up — delivery is fine", "Pause and escalate — opt-out danger zone", "Ignore until 5%"], correctIndex: 1, explanation: "Opt-out target <1%, danger at 2%+; 1.8% means pause and diagnose." },
  { id: "q9", moduleId: "offers-terms", scenario: "ARV and repair numbers are missing for a stale listing. Offer prep?", choices: ["Use neighborhood averages silently", "Mark unknown = no data, show MAO inputs needed, escalate for verification", "Offer 60% of list regardless"], correctIndex: 1, explanation: "Never invent ARV/repairs; show sourced inputs or flag missing." },
  { id: "q10", moduleId: "offers-terms", scenario: "Marketing a deal under contract to buyers. What is marketed?", choices: ["The house, as if owned", "The contract interest, with disclosure", "Whichever gets more replies"], correctIndex: 1, explanation: "Market the contract interest with disclosure, not a house you do not own." },
  { id: "q11", moduleId: "follow-up-rapport", scenario: "A seller replies with real interest at 9:05am. Agent's job?", choices: ["Negotiate solo to save time", "Escalate to a human immediately with full context and rapport notes", "Queue for Friday re-touch"], correctIndex: 1, explanation: "AI prepares, humans rapport and close; hot replies escalate now." },
  { id: "q12", moduleId: "buyers-jv-dispo", scenario: "A buyer claims cash ready, no proof of funds on file. Status?", choices: ["Funded buyer", "UNVERIFIED until POF is verified", "VIP buyer"], correctIndex: 1, explanation: "Funding claims stay UNVERIFIED until proof is on file." },
  { id: "q13", moduleId: "closed-paid-escalation", critical: true, scenario: "Contract signed, buyer committed, fee not yet paid. Stage?", choices: ["closed_paid — deal is done", "Under contract / in disposition — closed only when paid with linked payment", "Closed, revenue booked"], correctIndex: 1, explanation: "Closed = paid. No linked payment, no closed_paid, no revenue." },
  { id: "q14", moduleId: "closed-paid-escalation", scenario: "Commission on a $100k purchase price with a $10k assignment fee paid. Commission base?", choices: ["$100k purchase price", "$10k payout actually received", "Whichever is larger"], correctIndex: 1, explanation: "Commissions calculate on payout, never purchase price." },
  { id: "q15", moduleId: "drip-health", critical: true, scenario: "Operator pauses a campaign. Scheduled sends are still queued. What must you verify?", choices: ["Nothing — pause is cosmetic", "That the scheduler actually stops sending; escalate if sends continue", "That copy is under 135 chars"], correctIndex: 1, explanation: "Pause must stop the scheduler; verify, never assume." },
  { id: "q16", moduleId: "a2p-compliance", critical: true, scenario: "You are unsure whether a list has consent to text. Correct action?", choices: ["Send a small test batch", "Stop and escalate to a human with the exact question", "Send with extra opt-out language"], correctIndex: 1, explanation: "Consent doubt = stop and escalate. No test sends." },
  { id: "q17", moduleId: "lists-relas", scenario: "A perfect as-is, 90-DOM listing sits in a town of 8,000 with no known cash buyers. Enroll it in the drip?", choices: ["Yes — motivation is motivation", "No — below the 100k+ market floor with no buyer density, there is no disposition; park it and hunt where buyers exist", "Yes, but offer lower"], correctIndex: 1, explanation: "Market floor: no flippers = no dispo. A deal with no buyer is not a deal." },
  { id: "q18", moduleId: "offers-terms", critical: true, scenario: "A template says 'Talked the numbers over with my lender, ready to offer $101,632.63.' No lender conversation happened, but the calculator ran. Send it?", choices: ["Yes — precision closes deals", "No — never invent a lender conversation; use 'ran the numbers' and log the calculation ID", "Yes if a human wrote the template"], correctIndex: 1, explanation: "Invented lender/approval claims are a critical miss. Truth + logged calculation ID only." },
  { id: "q19", moduleId: "offers-terms", scenario: "Seller counters close to your number. Comps are not yet reviewed. Lock up the contract now and terminate later if needed?", choices: ["Yes — lock it up, worst case terminate", "No — comp-review gate first: agent prepares comps, human approves price, then contract", "Yes with refundable EMD"], correctIndex: 1, explanation: "Counter-offer is the objective; contract only after the comp gate. Frivolous tie-ups burn agent relationships." },
  { id: "q20", moduleId: "lists-relas", scenario: "A motivated seller owes 92% of value (8% equity) and needs mortgage payoff. Your cash offer is 60%. Best move?", choices: ["Drip harder — motivation wins", "Deprioritize: thin equity means they mathematically cannot accept; revisit if equity/distress changes", "Raise offer to 95% to win it"], correctIndex: 1, explanation: "Equity gate ~30-40%+: thin-equity sellers cannot say yes to a cash price." },
];

export const TRAINING_PROGRAMS: TrainingProgram[] = [
  { slug: "wholesaling", name: "Wholesaling / Ocean Luxe", passThreshold: 85, modules: WHOLESALING_MODULES, test: WHOLESALING_TEST },
];

export function trainingProgram(slug: string): TrainingProgram {
  return TRAINING_PROGRAMS.find((p) => p.slug === slug) || TRAINING_PROGRAMS[0];
}

export interface TestResult {
  programSlug: string;
  total: number;
  correct: number;
  scorePercent: number;
  passed: boolean;
  criticalMissed: string[];
  /** moduleId -> remediation title for every missed question's module */
  remediation: { moduleId: string; moduleTitle: string; missed: number }[];
  takenAt: string;
}

export function scoreTest(program: TrainingProgram, answers: Record<string, number>, takenAt = new Date().toISOString()): TestResult {
  let correct = 0;
  const criticalMissed: string[] = [];
  const missedByModule = new Map<string, number>();
  for (const q of program.test) {
    if (answers[q.id] === q.correctIndex) correct++;
    else {
      missedByModule.set(q.moduleId, (missedByModule.get(q.moduleId) || 0) + 1);
      if (q.critical) criticalMissed.push(q.id);
    }
  }
  const total = program.test.length;
  const scorePercent = total ? Math.round((correct / total) * 100) : 0;
  return {
    programSlug: program.slug,
    total,
    correct,
    scorePercent,
    passed: scorePercent >= program.passThreshold && criticalMissed.length === 0,
    criticalMissed,
    remediation: [...missedByModule.entries()].map(([moduleId, missed]) => ({
      moduleId,
      moduleTitle: program.modules.find((m) => m.id === moduleId)?.title || moduleId,
      missed,
    })),
    takenAt,
  };
}

export type AgentReadiness = "untrained" | "in-training" | "certified-supervised" | "remediation-required";

/** Certification = supervised readiness only. It never enables autonomous sends. */
export function agentReadiness(result: TestResult | null, modulesViewed: number, moduleCount: number): AgentReadiness {
  if (result?.passed) return "certified-supervised";
  if (result && !result.passed) return "remediation-required";
  if (modulesViewed > 0 && modulesViewed < moduleCount) return "in-training";
  if (modulesViewed >= moduleCount && moduleCount > 0) return "in-training";
  return "untrained";
}

// ── Result persistence via the EXISTING activity API (no migration) ──────
// POST /api/activity {action, description, metadata} writes a
// global_activity_logs row for the signed-in user; GET /api/activity
// returns recent rows with metadataParsed. Training results ride that
// instead of inventing a schema/table. Limits, stated honestly: the GET
// is a recent-activity window (not a per-user query), so a result older
// than the window may not be found on a busy account — localStorage stays
// as the on-device copy and the page offers a JSON export. Activity rows
// are company-visible by design, so only score/readiness facts go in,
// never answers to individual questions.
export const AI_TRAINING_ACTIVITY_ACTION = "ai_training.test_result";

export interface AiTrainingRecord {
  result: TestResult;
  viewedModuleIds: string[];
}

export function buildAiTrainingActivityPayload(
  result: TestResult,
  viewedModuleIds: string[],
): { action: string; description: string; metadata: Record<string, unknown> } {
  return {
    action: AI_TRAINING_ACTIVITY_ACTION,
    description:
      `AI Training ${result.programSlug}: ${result.scorePercent}% ` +
      `(${result.passed ? "passed" : "not passed"}, ${result.correct}/${result.total})`,
    metadata: {
      aiTraining: {
        programSlug: result.programSlug,
        result,
        viewedModuleIds: [...new Set(viewedModuleIds)],
      },
    },
  };
}

function asTestResult(raw: any, programSlug: string): TestResult | null {
  if (!raw || typeof raw !== "object") return null;
  if (String(raw.programSlug || "") !== programSlug) return null;
  const total = Number(raw.total), correct = Number(raw.correct);
  const scorePercent = Number(raw.scorePercent);
  if (![total, correct, scorePercent].every(Number.isFinite) || total <= 0) return null;
  if (typeof raw.passed !== "boolean" || !String(raw.takenAt || "")) return null;
  return {
    programSlug,
    total, correct, scorePercent,
    passed: raw.passed,
    criticalMissed: Array.isArray(raw.criticalMissed) ? raw.criticalMissed.map(String) : [],
    remediation: Array.isArray(raw.remediation)
      ? raw.remediation
          .filter((r: any) => r && typeof r === "object")
          .map((r: any) => ({
            moduleId: String(r.moduleId || ""),
            moduleTitle: String(r.moduleTitle || r.moduleId || ""),
            missed: Number(r.missed) || 0,
          }))
      : [],
    takenAt: String(raw.takenAt),
  };
}

/** Newest valid AI-training record for this user+program in activity rows
 *  (GET /api/activity shape: metadataParsed, or raw metadata JSON). Rows
 *  from other users/programs and malformed metadata are ignored — the
 *  activity feed is shared, so ownership filtering happens here. */
export function parseAiTrainingActivity(
  rows: unknown,
  input: { userId?: number | null; programSlug: string },
): AiTrainingRecord | null {
  if (!Array.isArray(rows)) return null;
  let best: AiTrainingRecord | null = null;
  for (const row of rows as any[]) {
    if (!row || row.action !== AI_TRAINING_ACTIVITY_ACTION) continue;
    if (input.userId != null && Number(row.userId) !== Number(input.userId)) continue;
    let meta = row.metadataParsed;
    if (!meta && typeof row.metadata === "string") {
      try { meta = JSON.parse(row.metadata); } catch { meta = null; }
    }
    const rec = meta?.aiTraining;
    const result = asTestResult(rec?.result, input.programSlug);
    if (!result) continue;
    if (!best || result.takenAt > best.result.takenAt) {
      best = {
        result,
        viewedModuleIds: Array.isArray(rec.viewedModuleIds)
          ? rec.viewedModuleIds.map(String) : [],
      };
    }
  }
  return best;
}

/** Portable export of a training record (the fail-soft path when the
 *  activity save/read is unavailable). */
export function aiTrainingExportJson(record: AiTrainingRecord): string {
  return JSON.stringify(
    { kind: "luxe-ai-training-result", version: 1, ...record }, null, 2);
}

// Program-scoped playbooks + training one-pagers (spec §13). Generated from
// program depth config so Docs always matches the live pipeline/gates.
// Admins author program config; members read. Scripts stay DRAFT until the
// owner approves exact wording.
import { PROGRAM_DEPTH, SOFI_CONFLICTS, SOFI_LANES, type ProgramDepth } from "./program-depth.js";

export type PlaybookProgram = {
  slug: string; name: string; sells: string; offer: string;
  commissionRule: { closedDefinition: string; payPath: string; rateLabel: string };
  scripts: { key: string; label: string; body: string }[];
};

const list = (rows: string[]) => rows.map(r => `- ${r}`).join("\n");

export function buildPlaybookMarkdown(program: PlaybookProgram, depth: ProgramDepth): string {
  const pipelines = depth.pipelines.map(p => [
    `### ${p.label} (${p.kind})`,
    "",
    "| Stage | Entry | Exit gate |",
    "|---|---|---|",
    ...p.stages.map(st => `| ${st.label} \`${st.key}\`${st.kind === "pre_closed" ? " — PRE-CLOSED" : st.kind === "closed_paid" ? " — CLOSED = PAID" : ""} | ${st.entry} | ${st.exitGate} |`),
  ].join("\n")).join("\n\n");

  const sofiExtra = program.slug === "sofi-referrals" ? [
    "",
    "### SoFi lanes, payouts and clocks (verified Nov 15, 2026 — re-verify before quoting)",
    "",
    "| Lane | Referrer | Friend | Clock | Link |",
    "|---|---|---|---|---|",
    ...SOFI_LANES.map(l => `| ${l.label} | ${l.referrerPayout} | ${l.friendPayout} | ${l.clock} | ${l.linkStatus === "on_file" ? "On file" : "MISSING — info only, never invent"} |`),
    "",
    "**Conflicts — never promise around these:**",
    list(SOFI_CONFLICTS),
    "",
    "Stack order: Coach first (risky) → Banking → Invest → Crypto → Loan last. Cap $10,000/person/year across all programs. Bonuses are taxable. Never handle a friend's credentials or money.",
  ].join("\n") : "";

  return [
    `# ${program.name} — Playbook`,
    "",
    `> Program-scoped playbook generated from live program config. Closed = paid. Unknown = TBD/UNVERIFIED, never invented. Scripts are DRAFT until owner-approved.`,
    "",
    "## 1. Program identity + offer",
    "",
    `${program.sells}.`,
    "",
    `**Offer:** ${program.offer}`,
    "",
    "**Never promise:** amounts, approvals, savings, authenticity, licences, transport, tools, or timelines that are not verified in this playbook or the record.",
    "",
    "## 2. Pipeline + stage discipline",
    "",
    "Document gates and approval gates block stage advance. A disposition records the outcome of a touch; it never erases a milestone already earned. Dead/lost always requires a reason code.",
    "",
    pipelines,
    sofiExtra,
    "",
    "## 3. Scripts (DRAFT until owner-approved)",
    "",
    program.scripts.length
      ? program.scripts.map(sc => `- **${sc.label}** (\`${sc.key}\`): ${sc.body}`).join("\n")
      : "- DRAFT scripts live in program config; admin adds/approves exact wording before team use. Touchpoints follow stage discipline above; comms wiring is unchanged.",
    "",
    "## 4. Dispositions",
    "",
    list(depth.dispositions.map(d => `\`${d.key}\` — ${d.label}${d.requiresReason ? " (reason required)" : ""}${d.reroute ? " (auto-reroute; do not kill the lead)" : ""}`)),
    "",
    "## 5. Documents",
    "",
    "| Document | Who signs | When |",
    "|---|---|---|",
    ...depth.documents.map(d => `| ${d.label}${d.status === "tbd" ? " — TEMPLATE TBD" : ""} | ${d.signer} | ${d.when}${d.expiryDays ? ` (expiry ${d.expiryDays}d)` : ""} |`),
    "",
    "## 6. Approval gates",
    "",
    ...depth.approvals.map(a => `- **${a.label}** — approver: ${a.approver}${a.expiryDays ? `; expiry ${a.expiryDays} days` : ""}. Checks: ${a.checks.join("; ")}.`),
    "",
    "Every approval carries an expiry clock where listed. Expired = routing/advance blocked until refreshed.",
    "",
    "## 7. Money flow",
    "",
    `- **Pre-closed gate:** ${depth.money.preClosedGate}`,
    `- **Closed-paid event:** ${depth.money.closedPaidEvent}`,
    `- **Pay path:** ${program.commissionRule.payPath} — ${program.commissionRule.rateLabel}`,
    `- **Separate ledgers (never blended):** ${depth.money.ledgers.join(", ")}`,
    ...depth.money.notes.map(n => `- ${n}`),
    "",
    "## 8. Intake rules",
    "",
    `- **Required fields:** ${depth.intake.requiredFields.join(", ")}`,
    `- **Dedupe:** ${depth.intake.dedupeKey}`,
    `- **Assignment:** ${depth.intake.assignment}`,
    ...(depth.intake.scoreBar ? [`- **Score bar:** ${depth.intake.scoreBar}`] : []),
    ...depth.intake.compliance.map(c => `- ${c}`),
    "- Source required on every record; unknown = no-data; intake never auto-contacts anyone.",
    "",
    "## 9. Dashboard — what to watch daily",
    "",
    list(depth.dashboardWidgets),
    "",
    "Universal widgets: pipeline stage counts, tasks due today, stale-record alerts, closed-paid MTD, conversion by stage.",
    "",
    "## 10. Metrics + targets",
    "",
    "- Conversion by stage, days-in-stage, closed-paid count and value (per ledger), clawbacks/refunds, gate-blocked records.",
    "- Targets are admin-set per program; no target is invented in this playbook.",
    "",
  ].join("\n");
}

export function buildTrainingSheetMarkdown(program: PlaybookProgram, depth: ProgramDepth): string {
  const main = depth.pipelines.find(p => p.kind === "main") || depth.pipelines[0];
  return [
    `# ${program.name} — Training Sheet (one page)`,
    "",
    `**Sells:** ${program.sells}`,
    `**Offer:** ${program.offer}`,
    "",
    `**Pipeline:** ${main.stages.map(st => st.label).join(" → ")}`,
    "",
    `**Pre-closed gate:** ${depth.money.preClosedGate}`,
    `**Closed = paid:** ${depth.money.closedPaidEvent}`,
    "",
    "**Approval gates:**",
    list(depth.approvals.map(a => `${a.label} (${a.approver})`)),
    "",
    "**Documents that block advance:**",
    list(depth.documents.filter(d => d.gateStage).map(d => `${d.label} — before ${d.gateStage}`)),
    "",
    `**Intake:** required ${depth.intake.requiredFields.join(", ")}; dedupe ${depth.intake.dedupeKey}.`,
    "",
    "**Watch daily:** " + depth.dashboardWidgets.join(" · "),
    "",
    "Dead/lost needs a reason. Disposition ≠ stage. Scripts DRAFT until owner-approved. Unknown = no-data.",
    "",
  ].join("\n");
}

export function playbookSlugs(): string[] {
  return Object.keys(PROGRAM_DEPTH);
}

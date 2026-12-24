# Luxe RM — The Journey

**Luxe RM is a multi-program sales operating system: one login, one set of universal pages, and a configuration per sales program that re-skins those pages for each business.**

> Status as of December 24, 2026. This page is a living history. Branch work is labelled as branch work — nothing here claims a feature is merged, deployed, or live unless it says so explicitly.

## Why Luxe RM exists

Sales work fails in the gaps between tools: leads in one place, scoring in a spreadsheet, contracts in a folder, follow-ups in someone's head. Luxe RM was built to close those gaps for a real wholesaling operation first — lead intake, scoring, underwriting, outreach lanes, contracts, buyer disposition, and a daily queue that tells an operator what to do next.

The second reason emerged from the first: the same gaps exist in every sales business. A trade-lead operation, a solar setter team, a referral program, and a merchant marketplace all need leads, a pipeline, partners, tasks, documents, a calculator, and proof that closed means paid. So Luxe RM is evolving from a wholesaler CRM into the foundation for selling across programs — with Wholesaling as the first, most complete program, not a hardcoded shape the rest must imitate.

The product direction is simple packaging: **$50/month per external program, white-label optional, AI assistant included and set up during activation, with a setup wizard where customers import their own leads.** Internal use across all programs is free. Fewer features, fewer bugs, one clean subset for customers and the full system internally.

## The journey

### Era 1 — A wholesaler CRM is born (November–December 2025)

The repository (`Karfearsw/stackk10m`, originally FrameworkPlanner / Stackk10m) begins November 26, 2025: initial commit, wholesale CRM branding, a black/white/red theme, calculator and timesheet pages, and live data replacing mock data. Within days it gains contract generation and LOI modules, authentication and session management, employee signup, settings, buyer management with communications and deal assignment, and a dashboard with revenue metrics.

December 2025 hardens deployment: Vercel configuration and routing, CI/CD, Docker, health checks, and monitoring. The stack settles as React + Vite + Tailwind/shadcn on the client, Express + Drizzle ORM on the server, PostgreSQL (Neon) for persistence, session auth with 2FA support.

### Era 2 — Breadth: every workflow surface (2026)

Through 2026 the CRM grows its full surface area: Leads, Opportunities, Property Playground (underwriting), Campaigns, RVM, Field Mode, Phone/Dialer, Buyers, Contracts and Contract Generator, Analytics, Calculator, Dashboard, Calendar, Tasks, Today, Timesheet, Notifications, Contacts, Automations, and Settings. A master PRD (`crm-luxe-master-prd.md`) names the thesis that still governs the project: *evolve from a collection of useful pages into a unified operating system* — one record with many linked objects, explainable automation, action over display, data trust first.

Two naming decisions from this era matter. **FlipStackk is the free content/traffic funnel; Luxe RM is the public CRM** — "The Wholesaler CRM — Leads • Dials • Deals • Contracts" at crm.oceanluxe.org. And production deploys from the **oceanluxe fork** of the repository, which makes fork-sync a permanent part of every merge.

### Era 3 — Real data at scale: the PURSUE pipeline and Orlando (fall–December 2026)

The CRM stops being a demo when real lead volume lands in it. A Michigan enrichment run produces **8,881 enriched records and 1,694 unique PURSUE leads** (October 2026), all matched into the CRM, with underwriting spreads and an operating assignment-fee target of $10,000. That volume exposes the real bottlenecks: bulk notes, dedupe, scoring that must explain itself, and counts that must agree everywhere.

In December 2026, virtual driving-for-dollars in Orlando adds roughly a hundred Street View distress candidates as Opportunities (O-41 onward), each flagged unverified until visited in person. County-record verification, deal math (ARV, repairs, MAO), and offer letters follow for the strongest candidates. The lesson is permanent: **unknown is "no data," never an invented value** — in scoring, in contracts, and in every screen.

### Era 4 — Contracts get real: PDF, e-sign, skip trace (December 9–11, 2026)

Research replaces mock features. Conclusions: **Documenso** (open-source, self-hostable) is the e-sign path; real PDFs are generated with AcroForm fields and signature/initial anchors; skip trace has no free open-source option, so it is a paid provider decision, not a mock that fabricates contact data. An assignment-contract prototype proves the document flow end to end — correct parties (assignor, assignee, seller as reference), assignment fee at closing, marketing-the-contract disclosure, earnest, inspection, and Florida-law clauses — marked sample-only pending attorney review.

### Era 5 — The audit and the automation build (December 12, 2026)

A full code audit plus a live read-only audit reconcile what the CRM claims against what it does. The headline finding: **RELAS** (Real Estate Lead Assessment System) exists as an engine but is starved and orphaned — nothing computes the score, and the UI shows hardcoded reasons. The dialer is not working (telephony account suspended), campaigns exist but are unconfigured, and several settings screens report "Ready" for features that are off.

The response is a six-slice automation build plan, executed on branch `feature/relas-wiring`:

1. **RELAS wiring** — derive scoring inputs from record data (absentee, years owned, distress, contactability), extend the engine, write scores back with real reasons and confidence. Unknown factors show as no data; municipal owners are excluded, not scored.
2. **Single-source financials** — ARV, repairs, fee, and MAO live on the Opportunity; Playground and Contract Generator read and write that one record. Contract merge stops inventing values and fails loudly on unknown fields.
3. **Daily queue and truthful counts** — deduped follow-ups, auto-created dated tasks on stage change, one source for every count, working search.
4. **AI enrichment foundation** — evidence-backed proposals with source, date, and confidence; a human review queue; approval before anything touches outreach. The AI assistant researches and drafts; it never sends without approval.
5. **Mailer** — offer-letter PDF generation, opportunity enrollment, follow-up cadence, and manual sent-marking. The system prepares and tracks mail; a human sends it. Driving-for-dollars capture is mapped as the next field lane, after photo upload is fixed.
6. **Truthful settings** — a feature reports ready only when it is actually configured and probed. Tenant tiers land with it: internal free/full, external $50 clean subset, white-label branding, activation including AI assistant setup.

Seven gap-closure commits follow: truthful-counts UI, backfill/dedupe/reschedule jobs (dry-run first), enrichment review and runner, mailer PDF/enrollment, tenant enforcement, strict contract preview, and photo-upload validation with storage fallback.

### Era 6 — From CRM to multi-program sales tool (December 12–13, 2026)

The product idea widens: a public page before sign-in listing sales programs, one sign-in, and a program switcher inside. Research (GoHighLevel sub-accounts and snapshots are the closest comp; HubSpot portals and Salesforce orgs supply the switcher pattern) is compiled BMAD-style — Analysis, Planning, Solutioning, Implementation, QA gate — before code.

Built on the branch:

- **Program model** — a program is a workspace configuration: pipeline stages, scripts, offer, commission rule, RELAS weights, channels, features. Records are tagged by program; existing data defaults to Wholesaling.
- **Eight seed programs** — Wholesaling / Ocean Luxe, Working Pros, Solar, SoFi Referrals, Tech & Devices, Merchant World / Wear & Goods, Home & Build, Digital Services — each with honest known configuration only; unknowns are marked TBD, never invented.
- **Public program picker** (`/programs`) — program cards at $50/month with white-label and AI assistant included, no fabricated proof.
- **Snapshot cloning** — copy a program's configuration into a new program or customer workspace. Config only, never contacts.
- **Setup wizard** — pick program, branding, import your own leads with validation counts and rejection reasons, AI assistant setup, activation checklist.
- **Admin-only program building** — only admins and super admins can create, clone, or edit programs, enforced on the server. Members switch programs and import leads; they do not build programs.
- **The 15-point program definition** — every program must answer fifteen questions (identity, offer, closed-equals-paid, lead source, scoring, pipeline, scripts, channels, automations, documents, fulfilment, metrics, AI context, access, package) before it is a program rather than an idea with a pipeline. Wholesaling answers 15/15 and is the template the others are defined against.

### Era 7 — The universal program framework (December 14–17, 2026)

One design question remains: pages like Buyers, Playground, and Properties are wholesaling-shaped — how do other programs use them? The framework answer, after four research passes (GoHighLevel, HubSpot/Salesforce, Pipedrive, Airtable/Notion/Monday):

> **Stop building pages per business. One set of universal pages over one universal record model; each program is a configuration — labels, fields, stages, scripts, scoring, modules on/off — that re-skins those same pages. If a label is business-specific, it comes from config; if it is in code, it is a bug.**

Switching programs does exactly three things: queries filter to the active program, labels/fields/stages re-render from its config, and modules toggle per program and tier. An internal-only **garden view** aggregates across all programs.

- **Phase A — Config-driven labels, fields, modules (built, branch).** Program configuration is a typed contract; a module registry (dialer, field capture, listings, calculator, assets, documents, payments) composes navigation per program and tier. Partners renders as "Buyers" in Wholesaling, "Pros" in Working Pros, "Merchants" in Merchant World. Dashboard, partners, documents, and campaigns are program-scoped. Admin-defined custom fields land with an external-package cap. Garden view is internal-only, enforced server-side.
- **Phase B — Opportunity/Asset split (built, branch).** The deal (Opportunity) separates from the thing (Asset: house, device, listing, roof, project). Additive migration, dry-run-first backfill with a reconciliation report, legacy table untouched, new read path behind a feature flag that defaults to legacy behaviour.
- **Phase C — Partners (built, branch).** Buyers become the universal Partner entity (cash buyer, pro, solar partner, supplier, merchant, skilled provider, contractor, platform) with the buy box preserved losslessly as wholesaling's partner fields. Buyer matching reads wholesaling cash-buyer partners with exact legacy scoring parity. Flag-gated cutover, dry-run backfill, same safety pattern as Phase B.

## Architecture today

- **Client:** React + Vite + Tailwind/shadcn, TanStack Query, wouter routing. Navigation is composed from tenant tier ∩ program modules; labels resolve from program configuration.
- **Server:** Express REST API, session auth with role-based access (admin, super admin, member roles), Drizzle ORM over PostgreSQL.
- **Domain contracts:** shared TypeScript types for programs, program definitions, opportunities/assets, and partners — one contract between config, API, and UI.
- **Scoring:** RELAS engine with derived inputs, weighted factors, confidence, and human-readable reasons. Unknown factors are no data, not zero-value guesses.
- **Automation:** trigger/action engine (tasks, notifications, webhooks, tags, stage changes), campaign scheduler, enrichment proposal/review flow, mailer enrollment with manual send-marking.
- **Safety pattern for every migration:** additive and idempotent, dry-run first with counts reconciliation, legacy data untouched, feature-flagged cutover, spot-check known records before retiring legacy reads.

## Programs

| Program | Sells | Closed = paid |
|---|---|---|
| Wholesaling / Ocean Luxe | Assigned wholesale contracts | Assignment fee received at closing |
| Working Pros | Homeowner-to-pro job leads | Residual per active pro |
| Solar | Solar appointments/installs | Partner commission paid |
| SoFi Referrals | Banking/invest referral stack | Referral bonus paid |
| Tech & Devices | Repair and device sales | Customer payment received |
| Merchant World / Wear & Goods | Merchant marketplace sales | Payout released |
| Home & Build | Trade job matching | Job paid / affiliate bonus |
| Digital Services | Web and digital services | Client payment received |

Terms not yet defined for a program are marked TBD in its configuration. A program is only sold as a package when its 15-point definition is complete.

## Honest status

| Capability | Status |
|---|---|
| Wholesaler CRM core (leads, pipeline, buyers, contracts, tasks, campaigns) | Built; live version is the oceanluxe fork build |
| RELAS scoring wiring, single-source financials, truthful counts | Built on `feature/relas-wiring`; not merged/deployed |
| AI enrichment foundation (proposals, review queue) | Built on branch; automated research runner is manual/pluggable, not autonomous |
| Mailer (PDF, enrollment, cadence, manual marking) | Built on branch; system never mails — a human sends |
| Tenant tiers, white-label, activation | Built on branch; no $50 billing collection yet |
| Multi-program picker, switcher, snapshots, setup wizard | Built on branch |
| Admin-only program building | Built on branch, server-enforced |
| Universal framework Phases A–C | Built on branch, flag-gated |
| Phases D–F (Calculator engine, Documents + Payments, Metrics) | Planned |
| Documenso e-sign, attorney template review | Researched/prototyped; not integrated |
| Dialer / compliant SMS | Blocked on telephony account; not presented as working |
| Driving-for-dollars field capture | Mapped; capture form and map not built |

## Roadmap

1. **Merge gate (before anything above is called live):** rebase `feature/relas-wiring` against the oceanluxe fork, dev review, run migrations 0072–0080 with the deploy, backfill dry-runs with counts reconciliation and spot-checks, fork-sync, then verify live in the browser. Built, pushed, merged, deployed, and live are five different states.
2. **Phase D — Calculator engine.** Playground math becomes per-program formula configuration (MAO, job quote, repair quote, merchant margin, project quote), with formula-parity tests against current underwriting.
3. **Phase E — Documents + Payments.** Contracts and documents unify under Documents with program templates; a Payments page over the commission ledger enforces closed-equals-paid — no linked payment, no closed.
4. **Phase F — Metrics + garden rollup.** Dashboard widgets driven by each program's metric definitions; full internal all-programs view.
5. **Product direction:** the $50/month external package with setup wizard and AI assistant activation, white-label option, billing collection, Documenso e-sign after attorney review, telephony restoration as its own decision, and field capture for driving-for-dollars.

## How we work on Luxe RM

- **BMAD for major features:** Analysis (research compiled first), Planning (stories with acceptance criteria), Solutioning (architecture decisions recorded), Implementation, QA gate (typecheck, build, targeted tests, full suite) before push.
- **Real software articulation, no AI slop:** precise domain naming, typed contracts, no placeholder code presented as real, clean core plus an honest remainder list over sloppy completeness.
- **Closed = paid.** Contacted is not closed; contracted is not closed. Money received is closed.
- **Unknown = no data.** Never invent a score, a price, a term, a contact, or a deadline. TBD is an acceptable answer; fabrication is not.
- **No outreach without approval.** The system researches, scores, drafts, and queues. A human sends.
- **Admins build programs.** Members run them.
- **One thing at a time,** in phase order, each phase shippable without breaking the live wholesaling operation.

## Key references

- Repository: https://github.com/Karfearsw/stackk10m
- Active branch: `feature/relas-wiring` (RELAS, automation slices, multi-program, universal framework Phases A–C)
- BMAD multi-program doc: `FrameworkPlanner/docs/bmad-multi-program-sales-tool-2026-12-12.md`
- 15-point audit: `FrameworkPlanner/docs/program-15-point-audit-2026-12-13.md`
- Master PRD: `crm-luxe-master-prd.md`
- Program configuration: `FrameworkPlanner/shared/programs.ts`, `FrameworkPlanner/shared/program-definitions.ts`

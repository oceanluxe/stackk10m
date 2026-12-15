# Luxe RM 15-point program audit — Dec 13, 2026
Branch feature/relas-wiring. Template: luxe-rm-program-definition-template-2026-12-13.md.
Modules audited in code: dashboard, leads, opportunities (properties), playground, buyers, contracts, contract-generator, campaigns/mailer, tasks, automations, enrichment-review, dialer, phone, settings/flags, field capture, programs/picker/wizard/switcher, scripts.

## Wholesaling vs 15 points
| # | Point | State | Evidence / gap filled |
|---|---|---|---|
|1|Identity|Present|Seed program + picker card; definition identity added in shared/program-definitions.ts|
|2|Offer|Present|Offer + fee target in seed/definition; MAO persisted Slice 2|
|3|Closed=paid|Present|commissionRule + definition; 70/30 founding, JV/affiliate, never closed unpaid|
|4|Lead source|Partial|Import/wizard, radars external to CRM, dedupe address+ZIP in definition; radar intake not in CRM UI|
|5|RELAS|Present|Engine+derive+write-back Slice 1; weights now editable in builder; municipal excluded|
|6|Pipeline|Partial→filled|Stages existed; exit/stale/cadence rules added to definition; stage-change follow-up exists|
|7|Scripts|Partial→filled|Scripts page + 1 seed script; DRAFT qualification/offer/objection/disposition/voicemail scripts added, marked DRAFT|
|8|Channels|Present|Mailer manual-only, campaigns SMS/email, field, contracts; stop rules in definition; dialer account-blocked|
|9|Automations|Present|Engine+triggers, follow-up, mailer sequence, truthful counts, daily queue helpers|
|10|Contracts|Partial|Templates, strict merge, PDF, preview; Documenso e-sign + attorney review still gates, not built|
|11|Fulfilment|Partial|Definition added; title-company checklist TBD, no fulfilment module|
|12|Metrics|Partial→filled|Truthful counts/pipeline value exist; metric definitions+targets added; per-program metrics dashboard not built|
|13|AI context|Partial→filled|Enrichment proposals/review/apply exist; AI research runner manual/no-op, definition added|
|14|Access|Present|Tenant tiers, external subset, admin/super-admin-only program building 44f8548|
|15|Package|Partial|Picker $50, wizard import, activation checklist; no billing collection, branding/AI steps link to Settings|

## Other programs
Working Pros, Solar, SoFi Referrals, Tech & Devices, Merchant World, Home & Build, Digital Services each seeded with all 15 definition sections in shared/program-definitions.ts. Known facts only; unknowns status=tbd with explicit TBD summary (e.g. Working Pros contracts, Solar partner terms/scripts approval, Tech repair terms, Merchant agreement, Home & Build job agreement, Digital service agreement).

## Switching
program_slug on leads/properties/tasks (migration 0077, default wholesaling). Switcher persists + emits luxe-program-change. Now: GET /api/leads?program=, /api/opportunities?program=, /api/tasks?program= filter server-side; leads/opportunities/tasks screens pass active program and refetch on switch. Dashboard/buyers/contracts/campaigns not yet program-scoped.

## Remaining
Rebase oceanluxe fork, dev review, migrations 0072-0077 with deploy, backfill dry-run, live browser verification, Documenso+attorney, billing, AI research runner, per-program metrics dashboard, fulfilment module.

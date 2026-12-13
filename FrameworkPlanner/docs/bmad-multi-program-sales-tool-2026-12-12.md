# BMAD — Luxe RM multi-program sales tool (Dec 12, 2026)

## 1. Analysis
Research compiled: GoHighLevel sub-accounts (one login, many isolated workspaces), Snapshots (clone config, not contacts), white-label/SaaS mode ($97–$497/mo comps, index-sourced Dec 12, re-verify externally); HubSpot portal / Salesforce org switcher (one identity, switch without re-login); Benji's Discord servers as lived model. Existing code to intertwine, not duplicate: shared/tenant.ts (tier internal free/full vs external $50 subset, branding, activation incl. AI assistant step, NAV/API feature gating), tenant-store persistence, RELAS engine+derive, enrichment proposals/review, mailer channel, campaigns, crm/import-export (CSV/XLSX, dedupe, jobs), automations triggers, truthful counts. Gap: no program concept anywhere; leads/properties/tasks unscoped; no public pre-sign-in page; no setup wizard; no snapshot clone.

## 2. Planning — stories
S1 Program model + seed 8 programs (Wholesaling, Working Pros, Solar, SoFi, Tech & Devices, Merchant World, Home & Build, Digital Services) honest config only.
S2 Public picker before sign-in (/programs) cards $50/mo white-label AI included, no fake proof.
S3 Switcher inside app; records tagged program_slug, existing default wholesaling, filters accept ?program=.
S4 Snapshot clone config-only into new program.
S5 Setup wizard: pick program/package → branding → import own CSV (validate+counts) → AI assistant state → activation checklist.
S6 Packages: external clean subset / internal full per program via existing tenant tier.

## 3. Solutioning
One codebase, program = workspace config row (programs + program_members), config jsonb (stages/scripts/offer/commission/relasWeights/channels/features). Records get nullable program_slug default 'wholesaling' — additive, no breakage. Public catalog served from shared/programs.ts seed merged with DB rows, so picker works pre-migration. Import reuses validation shape of crm import; wizard import endpoint validates rows and reports accepted/rejected, inserts only valid leads tagged to program. Clone copies config, never contacts. Closed=paid per program pay path stored in commission rule. No billing collection.

## 4. Implementation
See commits on feature/relas-wiring. Migration 0077 idempotent.

## 5. QA gate
Typecheck, build, targeted program tests, full suite (pre-existing: db-unavailable-503, dev007-dev008-regression). Acceptance: seed catalog 8, clone config-only, wizard import counts, external tier blocks dialer per program, existing records default wholesaling.

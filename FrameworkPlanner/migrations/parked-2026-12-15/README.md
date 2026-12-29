# Parked migrations — 2026-12-15 CRM merge

These 8 migrations (0110-0117, formerly relas 0072-0079) are PARKED.
Production Vercel has AUTO_APPLY_MIGRATIONS=true, so any .sql file in
../migrations/ auto-applies to the production DB at build time.
Benji approved the code merge Dec 15, 2026 with data steps parked.

To apply later (with explicit approval): move these files back to
../migrations/ and deploy, or POST /api/admin/migrate after moving.
Order matters: 0110 -> 0117. Backfill dry-run first, fixtures only.

## 0118 — Deep programs + inventory (Dec 16, 2026, also PARKED)

`0118_deep_programs_inventory.sql` adds inventory_items persistence,
docs program_slug columns, program_stage_events, and intake/pipeline
indexes. Code does not require it (depth/inventory/playbooks are shared
config; counts read existing columns). Apply only with explicit owner
approval, after 0110-0117, dry-run first.

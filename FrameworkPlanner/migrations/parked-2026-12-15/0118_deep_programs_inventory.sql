-- 0118 Deep programs + sales + inventory (Dec 16, 2026) — PARKED.
-- Production AUTO_APPLY_MIGRATIONS=true: this file lives in
-- migrations/parked-2026-12-15/ on purpose and must NOT be moved into
-- migrations/ without explicit owner approval (same rule as 0110-0117).
-- Code works pre-migration: program depth + inventory seed + playbooks are
-- config in shared/; counts read existing leads/properties columns.
-- This migration only adds persistence for inventory markups/items,
-- program-scoped docs, and stage-gate evidence when owner approves.

CREATE TABLE IF NOT EXISTS inventory_items (
  id serial PRIMARY KEY,
  sku varchar(120) NOT NULL UNIQUE,
  program_slug varchar(60) NOT NULL DEFAULT 'tech-devices',
  name text NOT NULL,
  category varchar(20) NOT NULL,
  model varchar(160) NOT NULL,
  supplier varchar(120) NOT NULL DEFAULT 'Logical Wireless',
  cost_low_usd numeric(12,2),
  cost_high_usd numeric(12,2),
  price_type varchar(60) NOT NULL,
  account_cost_verified boolean NOT NULL DEFAULT false,
  part_cost_verified boolean,
  source_url text,
  date_checked date,
  stock_state varchar(40) NOT NULL DEFAULT 'dropship_supplier',
  quantity_held integer NOT NULL DEFAULT 0,
  retail_markup_percent numeric(8,2),
  notes text,
  created_at timestamp DEFAULT now(),
  updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_items_program_idx ON inventory_items (program_slug, category);

-- Program-scoped playbook/docs (spec section 13). Existing wholesaling docs
-- re-home under 'wholesaling' when this is applied; generated playbooks in
-- shared/program-playbooks.ts remain the source until then.
ALTER TABLE docs_categories ADD COLUMN IF NOT EXISTS program_slug varchar(60);
ALTER TABLE docs_pages ADD COLUMN IF NOT EXISTS program_slug varchar(60);
CREATE INDEX IF NOT EXISTS docs_pages_program_idx ON docs_pages (program_slug);

-- Stage-gate evidence trail (documents/approvals/payment evidence per move).
CREATE TABLE IF NOT EXISTS program_stage_events (
  id serial PRIMARY KEY,
  program_slug varchar(60) NOT NULL,
  entity_type varchar(40) NOT NULL,
  entity_id integer NOT NULL,
  from_stage varchar(80),
  to_stage varchar(80) NOT NULL,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id integer,
  created_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS program_stage_events_entity_idx
  ON program_stage_events (program_slug, entity_type, entity_id);

-- Intake dedupe is already keyed on leads.dedupe_key
-- ('intake:<program>:<source>:<externalId>'); make the lookup fast.
CREATE INDEX IF NOT EXISTS leads_dedupe_key_idx ON leads (dedupe_key);
CREATE INDEX IF NOT EXISTS leads_program_status_idx ON leads (program_slug, status);
CREATE INDEX IF NOT EXISTS properties_program_stage_idx ON properties (program_slug, stage);

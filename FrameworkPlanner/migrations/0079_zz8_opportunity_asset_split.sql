-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- Phase B universal framework (Dec 14, 2026): Opportunity/Asset split.
-- Additive/idempotent. Legacy properties is NOT altered or dropped; it stays
-- read-only during transition. Backfill is a separate dry-run-first step
-- keyed on legacy_property_id (unique = idempotent re-runs).
CREATE TABLE IF NOT EXISTS opportunities (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  legacy_property_id integer UNIQUE,
  program_slug varchar(60) NOT NULL DEFAULT 'wholesaling',
  title varchar(400) NOT NULL,
  stage varchar(50) NOT NULL DEFAULT 'lead',
  status varchar(30) NOT NULL DEFAULT 'active',
  lead_id integer, contact_id integer, partner_id integer, assigned_to integer,
  value_usd decimal(12,2), fee_usd decimal(12,2),
  score integer, score_confidence decimal(4,2), score_reasons jsonb,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  financials jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text, next_action_at timestamp, stage_changed_at timestamp,
  created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assets (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  legacy_property_id integer UNIQUE,
  program_slug varchar(60) NOT NULL DEFAULT 'wholesaling',
  type varchar(30) NOT NULL DEFAULT 'generic',
  label varchar(400) NOT NULL,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
);
CREATE TABLE IF NOT EXISTS opportunity_assets (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  opportunity_id integer NOT NULL REFERENCES opportunities(id) ON DELETE CASCADE,
  asset_id integer NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  role varchar(30) NOT NULL DEFAULT 'primary',
  created_at timestamp DEFAULT now(),
  UNIQUE (opportunity_id, asset_id)
);
CREATE INDEX IF NOT EXISTS opportunities_program_slug_idx ON opportunities (program_slug);
CREATE INDEX IF NOT EXISTS opportunities_stage_idx ON opportunities (stage);
CREATE INDEX IF NOT EXISTS assets_program_slug_idx ON assets (program_slug);
CREATE INDEX IF NOT EXISTS assets_type_idx ON assets (type);

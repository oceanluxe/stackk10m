-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- Gap 5 (Dec 12, 2026): tenant / white-label config per team — tier
-- (internal full vs external $50 subset), branding, activation checklist
-- state incl. AI assistant setup step (state only; no external account
-- creation). One codebase, config-driven. Idempotent; creates no data.
CREATE TABLE IF NOT EXISTS tenant_configs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  team_id integer NOT NULL UNIQUE,
  tier varchar(20) NOT NULL DEFAULT 'internal' CHECK (tier IN ('internal','external')),
  branding jsonb NOT NULL DEFAULT '{}'::jsonb,
  activation jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

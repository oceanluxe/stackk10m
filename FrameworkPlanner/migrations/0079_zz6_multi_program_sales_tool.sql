-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- BMAD multi-program sales tool (Dec 12, 2026): programs = sales workspaces
-- on tenant foundation. Additive/idempotent; existing records default to
-- wholesaling; no data deleted, no contacts copied by snapshot clone.
CREATE TABLE IF NOT EXISTS programs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug varchar(60) NOT NULL UNIQUE,
  team_id integer,
  name varchar(120) NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_template boolean NOT NULL DEFAULT false,
  cloned_from_slug varchar(60),
  created_by integer,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS program_members (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  program_slug varchar(60) NOT NULL,
  user_id integer NOT NULL,
  team_id integer,
  role varchar(20) NOT NULL DEFAULT 'member',
  created_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (program_slug, user_id)
);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
ALTER TABLE properties ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
CREATE INDEX IF NOT EXISTS leads_program_slug_idx ON leads (program_slug);
CREATE INDEX IF NOT EXISTS properties_program_slug_idx ON properties (program_slug);
CREATE INDEX IF NOT EXISTS tasks_program_slug_idx ON tasks (program_slug);

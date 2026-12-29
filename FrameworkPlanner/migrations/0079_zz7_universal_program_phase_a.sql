-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- Phase A universal program framework (Dec 14, 2026): scope remaining
-- entities by program + admin-defined custom fields storage.
-- Additive/idempotent; existing rows default to wholesaling, untouched.
ALTER TABLE buyers ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX IF NOT EXISTS buyers_program_slug_idx ON buyers (program_slug);
CREATE INDEX IF NOT EXISTS contracts_program_slug_idx ON contracts (program_slug);
CREATE INDEX IF NOT EXISTS campaigns_program_slug_idx ON campaigns (program_slug);

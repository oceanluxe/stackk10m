-- P0 slice 2 (Dec 27, 2026): authorization hardening. Additive/idempotent.
-- 1) Tenant tier resolution is now fail-closed (no row = external). Seed every
--    EXISTING team as internal so current Ocean Luxe teams keep their access;
--    teams created after this migration get no row and resolve external
--    until a platform super-admin provisions their tier.
INSERT INTO tenant_configs (team_id, tier)
SELECT id, 'internal' FROM teams
ON CONFLICT (team_id) DO NOTHING;

-- 2) Team isolation columns on core tables (nullable; enforcement today is
--    owner/program based in the API guard — these columns let a follow-up
--    backfill pin every row to a team without another schema change).
ALTER TABLE leads     ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE buyers    ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE contacts  ADD COLUMN IF NOT EXISTS team_id integer;
CREATE INDEX IF NOT EXISTS leads_team_id_idx      ON leads (team_id);
CREATE INDEX IF NOT EXISTS properties_team_id_idx ON properties (team_id);
CREATE INDEX IF NOT EXISTS buyers_team_id_idx     ON buyers (team_id);
CREATE INDEX IF NOT EXISTS contracts_team_id_idx  ON contracts (team_id);
CREATE INDEX IF NOT EXISTS contacts_team_id_idx   ON contacts (team_id);

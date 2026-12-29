-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- 0072: RELAS wiring (Slice 1, Dec 12, 2026).
-- leads.relas_score already exists; add confidence/reasons/scored-at.
-- properties (opportunities) gain the full RELAS field set.
-- No backfill here: scoring runs on create/update; existing rows are
-- backfilled by a separate dry-run-first job, no outreach triggered.

ALTER TABLE leads ADD COLUMN IF NOT EXISTS relas_confidence DECIMAL(4,2);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS relas_reasons JSONB;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS relas_scored_at TIMESTAMP;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS relas_score INTEGER;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS relas_confidence DECIMAL(4,2);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS relas_reasons JSONB;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS relas_scored_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_leads_relas_score ON leads (relas_score);
CREATE INDEX IF NOT EXISTS idx_properties_relas_score ON properties (relas_score);

-- Teams B+E (Dec 27, 2026): lead intake zero duplicates. Additive/idempotent.
--
-- Canonical identity: dedupe_key = 'v2:<program>:addr:<normalized street>|<city>|<state>|<zip5>'
-- (server/services/intake/dedupe.ts). One property = one record per program.
--
-- Partial unique indexes only cover v2 keys, so existing legacy/null keys
-- cannot block this migration. Every create/update path stamps v2 keys
-- (storage choke point), legacy rows are found by candidate lookup and
-- stamped on merge, and the merge tooling (GET /api/leads/duplicates,
-- POST /api/leads/merge, opportunity equivalents) cleans pre-existing
-- duplicate groups. Once a row carries a v2 key, no second row in the
-- same program can ever carry it — concurrent creates/imports lose with
-- 23505 / ON CONFLICT DO NOTHING and merge into the winner instead.

CREATE UNIQUE INDEX IF NOT EXISTS leads_program_dedupe_v2_uidx
  ON leads (program_slug, dedupe_key)
  WHERE dedupe_key LIKE 'v2:%';

CREATE UNIQUE INDEX IF NOT EXISTS properties_program_dedupe_v2_uidx
  ON properties (program_slug, dedupe_key)
  WHERE dedupe_key LIKE 'v2:%';

-- Candidate-lookup support for legacy rows (ZIP5 + house number / APN).
CREATE INDEX IF NOT EXISTS leads_program_zip_idx ON leads (program_slug, zip_code);
CREATE INDEX IF NOT EXISTS properties_program_zip_idx ON properties (program_slug, zip_code);
CREATE INDEX IF NOT EXISTS properties_apn_idx ON properties (apn) WHERE apn IS NOT NULL;
CREATE INDEX IF NOT EXISTS leads_dedupe_key_idx ON leads (dedupe_key);
CREATE INDEX IF NOT EXISTS properties_dedupe_key_idx ON properties (dedupe_key);

-- One opportunity per source lead. Guarded: only created when no existing
-- duplicates would violate it; re-running this migration after the merge
-- tooling cleans duplicates installs the constraint. Until then the
-- application-level checks (convert + cron + address dedupe) hold the line.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM properties
    WHERE source_lead_id IS NOT NULL
    GROUP BY source_lead_id HAVING COUNT(*) > 1
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS properties_source_lead_uidx
      ON properties (source_lead_id)
      WHERE source_lead_id IS NOT NULL;
  END IF;
END $$;

-- Contact/buyer v2 keys (email/phone identity) get the same protection.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'contacts' AND column_name = 'dedupe_key') THEN
    CREATE UNIQUE INDEX IF NOT EXISTS contacts_dedupe_v2_uidx
      ON contacts (dedupe_key) WHERE dedupe_key LIKE 'v2:%';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_name = 'buyers' AND column_name = 'dedupe_key') THEN
    CREATE UNIQUE INDEX IF NOT EXISTS buyers_dedupe_v2_uidx
      ON buyers (dedupe_key) WHERE dedupe_key LIKE 'v2:%';
  END IF;
END $$;

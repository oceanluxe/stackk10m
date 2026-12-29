-- P0 slice 5 (Dec 27, 2026): outreach safety. Additive/idempotent.
-- Phone/email-level suppression registry: an opt-out suppresses the
-- DESTINATION (normalized phone key / lowercased email) across every
-- program, lead, contact, and buyer row — duplicate rows, re-imports, and
-- mismatched client-supplied IDs cannot resurrect contactability.
-- program_slug NULL = all programs (the only scope written today).
CREATE TABLE IF NOT EXISTS contact_suppressions (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  channel varchar(10) NOT NULL CHECK (channel IN ('phone', 'email')),
  destination_key varchar(255) NOT NULL,
  destination_raw varchar(255),
  reason varchar(100) NOT NULL DEFAULT 'opt_out',
  source varchar(50) NOT NULL DEFAULT 'manual',
  keyword varchar(50),
  program_slug varchar(60),
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  UNIQUE (channel, destination_key)
);
CREATE INDEX IF NOT EXISTS contact_suppressions_channel_key_idx
  ON contact_suppressions (channel, destination_key);

-- Contacts could not be flagged do-not-email at all (audit C-P0-4).
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS do_not_email boolean NOT NULL DEFAULT false;

-- Backfill the registry from existing per-row DNC/opt-out flags so a
-- suppression survives deletion/re-import of the row that carried it.
-- US numbers normalize to the last 10 digits (same key the API checks).
INSERT INTO contact_suppressions (channel, destination_key, destination_raw, reason, source)
SELECT 'phone',
       right(regexp_replace(owner_phone, '\D', '', 'g'), 10),
       owner_phone, 'do_not_contact', 'backfill_lead_flag'
FROM leads
WHERE (do_not_call OR do_not_text)
  AND length(regexp_replace(COALESCE(owner_phone, ''), '\D', '', 'g')) >= 10
ON CONFLICT (channel, destination_key) DO NOTHING;

INSERT INTO contact_suppressions (channel, destination_key, destination_raw, reason, source)
SELECT 'phone',
       right(regexp_replace(phone, '\D', '', 'g'), 10),
       phone, 'do_not_contact', 'backfill_contact_flag'
FROM contacts
WHERE (do_not_call OR do_not_text)
  AND length(regexp_replace(COALESCE(phone, ''), '\D', '', 'g')) >= 10
ON CONFLICT (channel, destination_key) DO NOTHING;

INSERT INTO contact_suppressions (channel, destination_key, destination_raw, reason, source)
SELECT 'phone',
       right(regexp_replace(phone, '\D', '', 'g'), 10),
       phone, 'do_not_contact', 'backfill_buyer_flag'
FROM buyers
WHERE do_not_call
  AND length(regexp_replace(COALESCE(phone, ''), '\D', '', 'g')) >= 10
ON CONFLICT (channel, destination_key) DO NOTHING;

INSERT INTO contact_suppressions (channel, destination_key, destination_raw, reason, source)
SELECT 'email', lower(trim(owner_email)), owner_email, 'do_not_email', 'backfill_lead_flag'
FROM leads
WHERE do_not_email AND COALESCE(trim(owner_email), '') <> ''
ON CONFLICT (channel, destination_key) DO NOTHING;

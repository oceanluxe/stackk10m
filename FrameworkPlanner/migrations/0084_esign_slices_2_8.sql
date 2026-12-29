-- E-sign slices 2-8 (Dec 27, 2026): self-built, no third-party e-sign.
-- Additive/idempotent. MUST run before deploying the matching code:
-- drizzle selects the new columns, so code-first deploy would break
-- contract/envelope reads until this migration lands.
--
-- ATTORNEY REVIEW FLAGS (not legal advice): consent + Spanish consent
-- wording, certificate contents, retention period for signed PDFs /
-- certificates / audit events, witness/notary needs by document type,
-- and any "legally binding / compliant / tamper-proof" marketing claim.

-- Slice 2: ownership for authz scoping (contracts.team_id may already
-- exist from 0081; contract_documents/envelopes gain owner+team).
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS signing_mode varchar(20) NOT NULL DEFAULT 'parallel';
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS document_hash varchar(64);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS sealed_pdf_hash varchar(64);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS certificate_json text;

ALTER TABLE contract_documents ADD COLUMN IF NOT EXISTS owner_user_id integer;
ALTER TABLE contract_documents ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE contract_documents ADD COLUMN IF NOT EXISTS document_hash varchar(64);
-- Backfill document owner from created_by when it holds a numeric user id.
UPDATE contract_documents
SET owner_user_id = created_by::integer
WHERE owner_user_id IS NULL AND created_by ~ '^[0-9]+$';

ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS owner_user_id integer;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS team_id integer;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS access_code_hash text;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS cc_emails text;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS document_hash varchar(64);
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS sealed_pdf_hash varchar(64);
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS certificate_json text;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS vault_document_id integer;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS reminder_count integer DEFAULT 0;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS last_reminder_at timestamp;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS voided_at timestamp;
ALTER TABLE contract_envelopes ADD COLUMN IF NOT EXISTS voided_reason text;
UPDATE contract_envelopes e
SET owner_user_id = d.owner_user_id, team_id = d.team_id
FROM contract_documents d
WHERE e.document_id = d.id AND e.owner_user_id IS NULL;

-- Slice 5/7: signer signature material (compose final artifact from all
-- parties), access code, field values, approver timestamp.
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS access_code_hash text;
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS signature_type varchar(20);
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS signature_text varchar(255);
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS signature_image_base64 text;
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS initials_text varchar(20);
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS field_values_json text;
ALTER TABLE contract_signers ADD COLUMN IF NOT EXISTS approved_at timestamp;

-- Slice 5: field placement model on contract_fields (legacy merge rows
-- keep field_type='merge').
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS signer_id integer;
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS field_type varchar(30) NOT NULL DEFAULT 'merge';
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS page integer;
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS x double precision;
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS y double precision;
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS width double precision;
ALTER TABLE contract_fields ADD COLUMN IF NOT EXISTS height double precision;
ALTER TABLE contract_templates ADD COLUMN IF NOT EXISTS fields_json text;

-- Slice 3: audit hash chain + append-only enforcement. Historical rows
-- keep NULL hashes (skipped by chain verification, never trusted).
ALTER TABLE contract_events ADD COLUMN IF NOT EXISTS signer_id integer;
ALTER TABLE contract_events ADD COLUMN IF NOT EXISTS prev_hash varchar(64);
ALTER TABLE contract_events ADD COLUMN IF NOT EXISTS event_hash varchar(64);
CREATE INDEX IF NOT EXISTS contract_events_contract_id_id_idx
  ON contract_events (contract_id, id);

CREATE OR REPLACE FUNCTION esign_contract_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'contract_events is append-only (e-sign audit trail)';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS contract_events_append_only ON contract_events;
CREATE TRIGGER contract_events_append_only
  BEFORE UPDATE OR DELETE ON contract_events
  FOR EACH ROW EXECUTE FUNCTION esign_contract_events_append_only();

-- Slice 8: webhooks + API keys. Webhook signing secrets are derived from
-- ESIGN_WEBHOOK_SECRET at send time and never stored; API keys are stored
-- only as sha256 hashes.
CREATE TABLE IF NOT EXISTS esign_webhook_subscriptions (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_user_id integer NOT NULL,
  team_id integer,
  url varchar(1000) NOT NULL,
  events text NOT NULL DEFAULT '[]',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp DEFAULT NOW(),
  updated_at timestamp DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS esign_webhook_deliveries (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  subscription_id integer NOT NULL,
  event_type varchar(60) NOT NULL,
  payload_json text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  next_attempt_at timestamp,
  created_at timestamp DEFAULT NOW(),
  updated_at timestamp DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS esign_webhook_deliveries_due_idx
  ON esign_webhook_deliveries (status, next_attempt_at);
CREATE TABLE IF NOT EXISTS esign_api_keys (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  owner_user_id integer NOT NULL,
  team_id integer,
  name varchar(120) NOT NULL,
  key_hash varchar(64) NOT NULL,
  key_prefix varchar(24) NOT NULL,
  scopes text NOT NULL DEFAULT 'read',
  last_used_at timestamp,
  revoked_at timestamp,
  created_at timestamp DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS esign_api_keys_key_hash_idx
  ON esign_api_keys (key_hash);

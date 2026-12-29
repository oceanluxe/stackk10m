-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- Gap 4 (Dec 12, 2026): mailer enrollments keyed to opportunity (source lead
-- optional), offer-letter PDF attachment refs, manual sent/returned/replied
-- tracking. Manual send only — nothing here sends mail. Idempotent.
ALTER TABLE campaign_enrollments ALTER COLUMN lead_id DROP NOT NULL;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS opportunity_id integer;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS owner_name varchar(255);
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS mailing_address text;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS property_address text;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS offer_price decimal(12,2);
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS pdf_document_id integer;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS pdf_storage_key text;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS pdf_sha256 varchar(64);
-- Base64 fallback only when document-vault storage is unavailable at queue
-- time, so the generated letter is never lost. Vault storage is preferred.
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS pdf_base64 text;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS marked_at timestamp;
ALTER TABLE campaign_enrollments ADD COLUMN IF NOT EXISTS mark_note text;

ALTER TABLE campaign_deliveries ALTER COLUMN lead_id DROP NOT NULL;
ALTER TABLE campaign_deliveries ADD COLUMN IF NOT EXISTS opportunity_id integer;

CREATE INDEX IF NOT EXISTS campaign_enrollments_opportunity_idx
  ON campaign_enrollments (opportunity_id);
CREATE INDEX IF NOT EXISTS campaign_deliveries_opportunity_idx
  ON campaign_deliveries (opportunity_id);

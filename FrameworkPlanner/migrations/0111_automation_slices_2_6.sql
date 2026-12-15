-- Slices 2-6 (Dec 12, 2026): opportunity single-source financials, AI enrichment
-- fields + provenance, mailer delivery tracking. Idempotent; no backfill, no sends.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS owner_mailing_address varchar(255);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS owner_mailing_city varchar(100);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS owner_mailing_state varchar(2);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS owner_mailing_zip varchar(10);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS last_sale_date date;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS last_sale_price decimal(12,2);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS owner_type varchar(50);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS enrichment_provenance jsonb;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_name varchar(255);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_mailing_address varchar(255);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_mailing_city varchar(100);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_mailing_state varchar(2);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_mailing_zip varchar(10);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS last_sale_date date;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS last_sale_price decimal(12,2);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS owner_type varchar(50);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS enrichment_provenance jsonb;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS assignment_fee decimal(12,2);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS mao decimal(12,2);
ALTER TABLE properties ADD COLUMN IF NOT EXISTS offer_price decimal(12,2);

ALTER TABLE campaign_deliveries ADD COLUMN IF NOT EXISTS scheduled_for timestamp;
ALTER TABLE campaign_deliveries ADD COLUMN IF NOT EXISTS returned_reason text;
ALTER TABLE campaign_deliveries ADD COLUMN IF NOT EXISTS replied_at timestamp;
-- campaign_steps.channel is varchar(10): 'mail' fits, no change needed.

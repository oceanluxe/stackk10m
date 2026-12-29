-- Phase C universal framework (Dec 17, 2026): Partners.
-- Additive/idempotent. New partners table rather than extending buyers in
-- place: buyers columns are wholesaling-shaped (buy box, proof of funds) and
-- legacy FKs (buyer_profiles, deal_assignments, buyer_communications) point
-- at buyers. Parallel table + legacy_buyer_id mirrors the Phase B
-- Opportunity/Asset split; legacy buyers is NOT altered or dropped and
-- legacy reads keep working. Backfill is a separate dry-run-first step
-- keyed on legacy_buyer_id (unique = idempotent re-runs). Buy box is
-- preserved losslessly in attributes.buyBox (+ buyerProfile when present);
-- scalar buy-box fields mirror into custom_fields.
-- opportunities.partner_id (Phase B) references partners.id by convention;
-- no FK yet so pre-cutover rows with null/legacy values cannot break deploy.
CREATE TABLE IF NOT EXISTS partners (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  legacy_buyer_id integer UNIQUE,
  program_slug varchar(60) NOT NULL DEFAULT 'wholesaling',
  type varchar(30) NOT NULL DEFAULT 'generic',
  name varchar(255) NOT NULL,
  company varchar(255),
  email varchar(255),
  phone varchar(50),
  status varchar(50) NOT NULL DEFAULT 'active',
  tags text[] NOT NULL DEFAULT '{}',
  notes text,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_contact_at timestamp,
  created_at timestamp DEFAULT now(), updated_at timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partners_program_slug_idx ON partners (program_slug);
CREATE INDEX IF NOT EXISTS partners_type_idx ON partners (type);
CREATE INDEX IF NOT EXISTS partners_status_idx ON partners (status);
CREATE INDEX IF NOT EXISTS opportunities_partner_id_idx ON opportunities (partner_id);

-- P0 slice 3 (Dec 27, 2026): money truth. Additive/idempotent.
-- 1) payments: internal record of money actually received. Closed = paid is
--    enforced server-side against a linked payment/payout row (amount > 0).
--    Internal recording only; no external billing. API exposes no
--    PATCH/DELETE for payment rows (paid history is immutable).
CREATE TABLE IF NOT EXISTS payments (
  id integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  program_slug varchar(60) NOT NULL DEFAULT 'wholesaling',
  opportunity_id integer,
  universal_opportunity_id integer,
  lead_id integer,
  contract_id integer,
  contract_document_id integer,
  deal_assignment_id integer,
  amount decimal(12,2) NOT NULL CHECK (amount > 0),
  paid_at timestamptz NOT NULL DEFAULT NOW(),
  recorded_by integer,
  method varchar(50),
  reference varchar(255),
  notes text,
  created_at timestamptz DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payments_opportunity_id_idx ON payments (opportunity_id);
CREATE INDEX IF NOT EXISTS payments_universal_opportunity_id_idx ON payments (universal_opportunity_id);
CREATE INDEX IF NOT EXISTS payments_lead_id_idx ON payments (lead_id);
CREATE INDEX IF NOT EXISTS payments_contract_id_idx ON payments (contract_id);
CREATE INDEX IF NOT EXISTS payments_contract_document_id_idx ON payments (contract_document_id);
CREATE INDEX IF NOT EXISTS payments_deal_assignment_id_idx ON payments (deal_assignment_id);
CREATE INDEX IF NOT EXISTS payments_program_slug_paid_at_idx ON payments (program_slug, paid_at);

-- 2) Ledger rows carry their program so revenue can be scoped truthfully.
--    Existing rows default to wholesaling (the only program that could mint
--    ledger rows before create-tagging landed in slice 4).
ALTER TABLE deal_assignments ADD COLUMN IF NOT EXISTS program_slug varchar(60) NOT NULL DEFAULT 'wholesaling';
CREATE INDEX IF NOT EXISTS deal_assignments_program_slug_idx ON deal_assignments (program_slug);
CREATE INDEX IF NOT EXISTS deal_assignments_payout_idx ON deal_assignments (payout_received, payout_amount);

-- Restored Dec 29, 2026: dropped by merge rename-detection (was 0072-0079 on relas-wiring); renumbered to run before 0080_universal_partners. Idempotent.
-- Gap 3 (Dec 12, 2026): AI enrichment proposal persistence + review queue.
-- Proposals are evidence-backed (source + confidence required), labelled
-- AI-sourced when proposed by the AI assistant, and only applied to the
-- record after a human verifies (verify -> enrichment apply -> RELAS rescore).
-- Idempotent; creates no data, sends nothing.
CREATE TABLE IF NOT EXISTS enrichment_proposals (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entity_type varchar(20) NOT NULL CHECK (entity_type IN ('opportunity', 'lead')),
  entity_id integer NOT NULL,
  field varchar(50) NOT NULL,
  proposed_value text NOT NULL,
  current_value text,
  source varchar(255) NOT NULL,
  source_url text,
  confidence decimal(4,3) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  proposed_by varchar(30) NOT NULL DEFAULT 'ai_assistant' CHECK (proposed_by IN ('ai_assistant', 'human')),
  ai_sourced boolean NOT NULL DEFAULT true,
  retrieved_at timestamp NOT NULL DEFAULT now(),
  reviewed_by integer,
  reviewed_at timestamp,
  review_note text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS enrichment_proposals_status_idx
  ON enrichment_proposals (status, created_at);
CREATE INDEX IF NOT EXISTS enrichment_proposals_entity_idx
  ON enrichment_proposals (entity_type, entity_id, status);
-- One pending proposal per entity+field+value: runner reruns dedupe here.
CREATE UNIQUE INDEX IF NOT EXISTS enrichment_proposals_pending_unique_idx
  ON enrichment_proposals (entity_type, entity_id, field, proposed_value)
  WHERE status = 'pending';

# Self-built e-sign (slices 1-8) — operator notes

No third-party e-sign API, embed, or per-document fee. Own code +
open-source `pdf-lib` + Node `crypto` only. Two stores share the rules in
`server/services/esign/core.ts`:

- **Store A** — `contracts` → multi-recipient `contract_signers`,
  public page `/sign/signer/:token`.
- **Store B** — `contract_documents` → single-signer `contract_envelopes`,
  public page `/sign/:token`, plus bulk send (one envelope per recipient).

## Deploy order (important)

1. Run migration `migrations/0084_esign_slices_2_8.sql` **before** deploying
   the matching code — Drizzle selects the new columns, so code-first breaks
   contract/envelope reads.
2. Set env: `FEATURE_ESIGN=true` for regular users (admin/manager/owner
   bypass), `APP_URL` (emailed links), `RESEND_API_KEY` + `RESEND_FROM`.
3. Optional: `ESIGN_WEBHOOK_SECRET` (required to create webhook
   subscriptions; subscription secrets are derived from it and shown once —
   rotating it invalidates every subscription secret).
4. Optional: `ESIGN_SEALING_PRIVATE_KEY` (Ed25519 PEM) — detached-signs the
   sealed-PDF sha256 on the certificate record.

## What "sealed" means here (honest limits)

- The signed PDF is a paginated re-render of the exact text presented,
  with every party's signature stamp, placed fields, and a Certificate of
  Completion as the final page(s).
- Tamper-evident, not tamper-proof: `documentHash` (sha256 of presented
  title+text) and `sealedPdfHash` (sha256 of the final PDF) are stored and
  the sealed hash is emailed to all parties with the PDF attached. Any
  later alteration breaks the hash match.
- Audit events are hash-chained (`prev_hash`/`event_hash`) and
  `contract_events` is append-only at the DB layer (trigger in 0084).
  Envelope audit entries chain inside `audit_json`.
- This is **not** PAdES/QES and there is no QTSP, SMS OTP, KBA, or gov-ID
  proofing. Authentication is emailed-link possession, optionally plus a
  sender-set access code (scrypt-hashed, rate-limited, never emailed).
- Field coordinates are page fractions stamped on the re-rendered PDF;
  because text reflows, a field's page can differ from a print layout.
  Anchor tokens (`{{SIG_seller}}`, `{{INIT_buyer}}`, `{{DATE_1}}`,
  `{{TEXT_notes}}`, `{{CHECK_agree}}`) stamp in place in the text and are
  the more reliable placement for text documents.

## Attorney-review flags (not legal advice)

Before marketing or relying on this for real deals, a Florida attorney
(multi-state if sold nationally) must review:

1. Consent/disclosure wording (EN + ES) and ESIGN consumer-disclosure needs.
2. Certificate of Completion contents and evidentiary sufficiency.
3. Witness/notary requirements by document type (assignment vs PSA vs
   deed-adjacent), and any seeded template content.
4. Retention period/form for signed PDFs, certificates, and audit events.
5. Whether link + optional access code attribution is enough per deal type.
6. Marketing claims — no "legally binding", "court-admissible",
   "ESIGN/UETA compliant", or "tamper-proof" language until reviewed.

## API surface (slice 8)

- Webhooks: `GET/POST /api/esign/webhooks`, `PATCH/DELETE /api/esign/webhooks/:id`,
  `GET /api/esign/webhooks/:id/deliveries`, `POST /api/esign/webhooks/:id/test`.
  Events: `esign.sent|viewed|signed|approved|completed|declined|voided|expired|reminded|corrected`.
  Header `X-Luxe-Esign-Signature: t=<unix>,v1=<HMAC-SHA256 of "<t>.<body>">`.
  Deliveries retry with backoff, max 5 attempts, hourly sweep.
- API keys: `GET/POST /api/esign/api-keys`, `DELETE /api/esign/api-keys/:id`
  (raw key shown once, sha256 stored). Read API with `X-Api-Key`:
  `GET /api/esign/v1/contracts/:id`, `GET /api/esign/v1/envelopes/:id`.
- Bulk: `POST /api/esign/bulk-send` `{contractDocumentId, recipients:[{name,email,accessCode?}], expiresInDays?, accessCode?, ccEmails?}` (max 100).

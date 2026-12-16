# Luxe RM CRM — Deep Programs + Sales + Inventory (Dec 16, 2026)

CRM only (Karfearsw/stackk10m). Built from
`luxe-rm-pipeline-spec-2026-12-15.md`, `sofi-program-expansion-2026-12-15.md`,
`home-build-digital-update-2026-12-15.md`, and
`tech-devices-inventory-prices-2026-12-15.csv`. Branch
`feature/programs-deep-inventory` off main `4814b6b`. No merge without owner tap.
Migrations 0110–0117 stay parked; new 0118 is parked beside them.

## What landed

- **Nine programs** (Merchant World / Wear & Goods split): Wholesaling,
  Working Pros, Solar, SoFi Referrals, Tech & Devices, Merchant World,
  Wear & Goods, Home & Build, Digital Services.
- **Deep config** (`shared/program-depth.ts`): per-program pipelines
  (main + partner onboarding / solar fulfillment / dropship / development
  DRAFT track / 8 SoFi lanes) with entry/exit rules, dispositions,
  documents, approval gates, intake rules, dashboard widgets, money rules
  with separate ledgers. Closed = paid; pre-closed gate named per program.
- **Gate enforcement**: `validateStageAdvance` — document/approval gates
  block stage advance, dead requires reason, closed_paid requires payment
  evidence. Wired into universal opportunity PATCH, legacy opportunity
  PATCH program-stage moves, and `POST /api/programs/:slug/stage-check`.
  Wholesaling investor approval = buy-box + buyer MAO (ARV×70%−repairs,
  fee out of MAO) + POF ≤30d + buyer EMD.
- **Module matrix** (spec §10) extended with campaigns/enrichment/inventory;
  enforced in nav (UI) and API (`requireProgramModule`: assets, contracts,
  campaigns, inventory). Payments stays off everywhere (Phase E).
  Only admins/super admins build programs or set inventory markup (403).
- **Sales read path**: `GET /api/programs/:slug/pipeline` and
  `GET /api/programs/pipeline-summary?program=all|<slug>` return real
  lead/opportunity counts mapped onto program stages, unmapped legacy
  stages explicit. Dashboard panel + per-program board columns
  (non-wholesaling programs board on their own stages).
- **Intake wiring**: `POST /api/intake/leads` for radars (lxrm_ API key or
  session): per-program required-field validation, dedupe
  `intake:<program>:<source>:<externalId>`, shared lead ID returned,
  never auto-contacts. Discord remains the notification layer; radars
  still need to be pointed at this endpoint (owner/ops step).
- **SoFi**: 8 sub-pipelines with payout/clock/qualification/clawback per
  lane; Banking Standard $75/$100 + Additional $100/$300 as separate lines
  (totals $175/$375, boosted $400); Coach points, Crypto SOFID, Invest
  stock claw + missing link flagged; loan lanes 120d+90d+30d.
  `GET /api/programs/sofi/lanes`, `POST /api/programs/sofi/banking-estimate`.
- **Tech & Devices inventory** (`shared/inventory.ts` + seed): 255 seeded
  items (102 public-listed device/part prices, 153 screen-replacement
  service comps), each with SKU, cost range, source URL, date checked
  2026-12-15, dropship stock state (0 held), owner-set markup field
  (null until set). 6 UNVERIFIED rows flagged, not seeded. Repair quote =
  $45/hr labor + part by model; incomplete until part cost owner-supplied.
  UI at `/inventory` (Tech & Devices only), API `/api/inventory*`.
- **Playbooks**: generated per program from live config (10 sections) +
  training one-pager; Docs defaults to active program, garden sees all.
  `GET /api/docs/playbooks`, `GET /api/docs/playbooks/:slug`.
- **Mobile**: inventory/dashboard panel/docs playbook/programs page use
  wrapping layouts, ≥44px targets, fluid padding/grid — designed for 390px.
  Not yet verified on a real device / live browser.

## Honesty lines

- Inventory prices are PUBLIC list, not confirmed account cost. Bare
  screen-part cost is login/quote-walled. Owner-supplied list is in
  `OWNER_SUPPLIED_PRICE_LIST` (account cost, screen part by model, markup
  rule, shipping, catalog scope, 4 flagged item prices).
- SoFi amounts verified Nov 15, 2026 — re-verify before quoting.
  Coach+Banking first-product conflict: never promise both.
- Digital: $50 deposit / $250 full build ($250 total to confirm);
  AI receptionist + content pricing OPEN.
- Home & Build development track is DRAFT/TBD placeholder; 10 owner
  questions open. No partners/capital/licensing invented.
- Template documents marked TBD need owner/attorney approval before use.
- Payments module still Phase E: pre-closed gates recorded as evidence.

## Owner steps

1. Review branch, merge tap when ready (then fork sync oceanluxe/stackk10m
   + live check — merged ≠ live).
2. Decide spec open items (solar partner/comp, Working Pros money path,
   merchant hold clock/commission base, tech diagnostic fee/deposit/
   warranty, digital $250-total + AI/content pricing, development track).
3. Supply Logical Wireless account/screen-part prices + markup rule;
   set markups in Inventory (admin only).
4. Point radars at `POST /api/intake/leads` with an lxrm_ API key
   (Discord dual-write; shared lead ID = returned leadId).
5. Supply SoFi Invest link (+ loan links) from app; re-verify SoFi terms.
6. Migrations 0110–0118 + backfill remain parked pending explicit approval.

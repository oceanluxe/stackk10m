// Deep program configuration (Dec 16, 2026) — built from
// luxe-rm-pipeline-spec-2026-12-15.md + sofi-program-expansion-2026-12-15.md
// + home-build-digital-update-2026-12-15.md. A program is configuration:
// stages with entry/exit rules, dispositions, documents, approval gates,
// intake rules, dashboard composition and money rules live here, not in
// page code. Closed = paid in every program. Unknown = TBD/UNVERIFIED,
// never invented. Document/approval gates block stage advance.

export type StageKind = "open" | "pre_closed" | "closed_paid" | "terminal";
export type StageDef = {
  key: string; label: string; entry: string; exitGate: string;
  kind?: StageKind; staleDays?: number;
  /** Document keys that must exist before ENTERING this stage. */
  requiresDocuments?: string[];
  /** Approval-gate keys that must pass before ENTERING this stage. */
  requiresApprovals?: string[];
};
export type SubPipeline = {
  key: string; label: string;
  kind: "main" | "partner" | "fulfillment" | "sub";
  stages: StageDef[];
};
export type DispositionDef = { key: string; label: string; requiresReason?: boolean; reroute?: boolean };
export type DocumentDef = {
  key: string; label: string; signer: string; when: string;
  gateStage?: string; expiryDays?: number; status?: "defined" | "tbd";
};
export type ApprovalGate = {
  key: string; label: string; approver: string; checks: string[]; expiryDays?: number;
};
export type IntakeRules = {
  requiredFields: string[]; dedupeKey: string; assignment: string;
  compliance: string[]; scoreBar?: string;
};
export type MoneyRules = {
  preClosedGate: string; closedPaidEvent: string;
  /** Separate ledgers — never blended into one closed number. */
  ledgers: string[]; notes: string[];
};
export type ProgramDepth = {
  slug: string;
  pipelines: SubPipeline[];
  dispositions: DispositionDef[];
  documents: DocumentDef[];
  approvals: ApprovalGate[];
  intake: IntakeRules;
  dashboardWidgets: string[];
  money: MoneyRules;
  /** Legacy stage/status values mapped onto this program's main stages. */
  legacyStageMap: Record<string, string>;
};

const s = (key: string, label: string, entry: string, exitGate: string, extra: Partial<StageDef> = {}): StageDef =>
  ({ key, label, entry, exitGate, kind: "open", ...extra });
const dead = (label = "Dead"): StageDef =>
  s("dead", label, "Any stage; reason code mandatory", "Terminal", { kind: "terminal" });
const dispo = (...rows: Array<string | [string, string]>): DispositionDef[] =>
  rows.map(r => Array.isArray(r)
    ? { key: r[0], label: r[1], requiresReason: /dead|lost|rejected|failed|declined|cancel/i.test(r[0]) }
    : { key: r, label: r.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase()), requiresReason: /dead|lost|rejected|failed|declined|cancel/i.test(r) });

export const PROGRAM_DEPTH: Record<string, ProgramDepth> = {
  "wholesaling": {
    slug: "wholesaling",
    pipelines: [
      { key: "seller", label: "Seller pipeline", kind: "main", stages: [
        s("lead", "Lead", "Intake (virtual driving, county/distress list, radar, import); RELAS scored", "Verified phone or mailer sent", { staleDays: 7 }),
        s("contacted", "Contacted", "First real conversation or reply", "Motivation / timeline / condition / price captured", { staleDays: 7 }),
        s("qualified", "Qualified", "RELAS ≥50 worked first, 25–49 nurture; motivation confirmed", "Offer made with MAO math documented"),
        s("negotiating", "Negotiating", "Offer presented", "Price + terms agreed verbally"),
        s("under_contract", "Under Contract", "Signed assignable PSA with investor disclosure + wholesaler EMD to title", "Title opened, buyer marketing starts", { requiresDocuments: ["psa", "emd_receipt_wholesaler"] }),
        s("disposition", "Disposition", "Deal broadcast to buyer list", "Buyer approved + assignment signed", { requiresApprovals: ["investor_approval"] }),
        s("pre_closed", "Pre-Closed", "Assignment signed + buyer EMD at title + proof of funds verified", "Closing scheduled", { kind: "pre_closed", requiresDocuments: ["assignment_agreement"], requiresApprovals: ["investor_approval"] }),
        s("closed_paid", "Closed-Paid", "Assignment fee disbursed by title at closing", "Terminal — closed = paid", { kind: "closed_paid" }),
        dead(),
      ]},
      { key: "cash_buyers", label: "Cash buyer registration", kind: "partner", stages: [
        s("registered", "Registered", "Buyer registration submitted", "Buy-box captured"),
        s("buy_box_captured", "Buy-Box Captured", "Markets, price band, property type, close timeline recorded", "POF verified"),
        s("pof_verified", "POF Verified", "Proof of funds dated ≤30 days, in signing entity name, covers price+costs, independently verified", "Active buyer", { requiresDocuments: ["buyer_registration_pof"], requiresApprovals: ["pof_verification"] }),
        s("active_buyer", "Active Buyer", "POF current", "Receives deals; POF expiry blocks disposition"),
        s("pof_expired", "POF Expired", "POF older than 30 days", "Blocked from disposition until refreshed", { kind: "terminal" }),
      ]},
    ],
    dispositions: dispo("no_answer", "callback_requested", "not_interested", "price_too_high", "already_sold", "wrong_owner", "do_not_contact", "nurture",
      ["pass_price", "Buyer pass — price"], ["pass_repairs", "Buyer pass — repairs"], ["pass_area", "Buyer pass — area"],
      "offer_submitted", "offer_expected", "pof_failed", "emd_not_deposited", "retrade", "fell_through"),
    documents: [
      { key: "loi", label: "LOI (optional)", signer: "Seller + Ocean Luxe", when: "Before PSA, price discovery" },
      { key: "psa", label: "PSA (assignable, investor/assignment disclosure)", signer: "Seller + Ocean Luxe", when: "Under Contract entry", gateStage: "under_contract" },
      { key: "emd_receipt_wholesaler", label: "EMD receipt (wholesaler)", signer: "Title company issues", when: "With PSA", gateStage: "under_contract" },
      { key: "buyer_registration_pof", label: "Buyer registration + proof of funds", signer: "Buyer", when: "Before receiving deals", expiryDays: 30 },
      { key: "nda_disclosure", label: "NDA / contract-interest disclosure", signer: "Buyer", when: "Before address/details released" },
      { key: "jv_agreement", label: "JV agreement (split, roles, non-circumvention, paid via title)", signer: "JV partners", when: "Before marketing a JV deal" },
      { key: "assignment_agreement", label: "Assignment agreement (fee, deposit, assumption, EMD reimbursement)", signer: "Buyer + Ocean Luxe", when: "Pre-closed; copy to title same day", gateStage: "pre_closed" },
      { key: "addenda", label: "Addenda (extension, price change)", signer: "All parties", when: "As needed" },
      { key: "closing_disclosure", label: "Closing disclosure / settlement statement", signer: "Title", when: "Closing" },
    ],
    approvals: [
      { key: "seller_price_terms", label: "Seller approves price/terms (PSA)", approver: "Seller", checks: ["Price agreed", "Terms agreed", "Assignment/investor disclosure understood"] },
      { key: "investor_approval", label: "Investor/buyer approves the deal", approver: "Cash buyer", checks: [
        "Buy-box fit (market, price band, property type, close timeline)",
        "Buyer MAO works: buyer MAO = ARV × 70% − repairs",
        "Max seller price = ARV × buyer% − repairs − assignment fee (fee comes out of buyer MAO, not on top)",
        "Proof of funds verified (≤30 days, signing entity, covers price+costs)",
        "Buyer EMD deposited at title (non-refundable, credited at closing)"] , expiryDays: 30 },
      { key: "pof_verification", label: "POF verification", approver: "Admin", checks: ["Dated ≤30 days", "In signing entity name", "Covers price + costs", "Independently verified"], expiryDays: 30 },
      { key: "admin_jv_fee_floor", label: "Admin approves JV splits / fee below floor", approver: "Admin", checks: ["Split documented", "Fee at or above floor or exception approved"] },
      { key: "title_clear", label: "Title approves clear title", approver: "Title company", checks: ["Clear title confirmed"] },
    ],
    intake: { requiredFields: ["address", "city", "state", "zipCode", "ownerName"], dedupeKey: "address+ZIP (409 on duplicate)",
      assignment: "Round-robin when team dials", scoreBar: "RELAS auto-score on create (absentee +30, years owned 25/15/5, pre-foreclosure +20, probate/tax +15, vacancy +10)",
      compliance: ["Municipal/government owners excluded", "Enrichment finds owner/mailing/sale date/occupancy or marks no-data", "No outreach without approval; mailer first for absentee", "Knock only after permit check", "Stop on reply/opt-out/returned mail/contract"] },
    dashboardWidgets: ["RELAS queue (≥50 first)", "Stale-stage alerts (7d early stages)", "Mailer sequence due (+21/+45)", "Contracts expiring", "Disposition board (buyer offers per deal)", "POF-expiry list", "Closed-paid fees MTD", "Avg fee / days-to-close"],
    money: { preClosedGate: "Assignment signed + buyer EMD at title + POF verified", closedPaidEvent: "Assignment fee disbursed by title at closing",
      ledgers: ["assignment_fees"], notes: ["Wholesaler EMD $500–$2,500 norm → title", "Buyer EMD $2,500–$5,000 norm, non-refundable, credited at closing", "Founding agents 70/30 through Dec 31, 2026", "Double-close fallback: transactional funding ~0.75–2% of A–B price + two closing-cost sets", "Attorney-review gate before real use of templates"] },
    legacyStageMap: { new: "lead", active: "lead", negotiation: "negotiating", in_disposition: "disposition", reserved: "pre_closed", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead", pending: "disposition", withdrawn: "dead" },
  },

  "working-pros": {
    slug: "working-pros",
    pipelines: [
      { key: "jobs", label: "Job lead pipeline", kind: "main", stages: [
        s("new", "New", "Radar intake, score ≥60, five-point quality test passed", "Contacted", { staleDays: 7 }),
        s("contacted", "Contacted", "Reply-first human contact", "Quoted with price/scope"),
        s("quoted", "Quoted", "Price + scope given", "Quote accepted + date + payment method established"),
        s("booked", "Booked (pre-closed)", "Quote accepted + date + payment method established", "Job completed", { kind: "pre_closed" }),
        s("completed", "Completed", "Work done, homeowner confirms", "Job payment cleared"),
        s("closed_paid", "Closed-Paid", "Job payment cleared", "Terminal — closed = paid", { kind: "closed_paid" }),
        dead(),
      ]},
      { key: "pro_onboarding", label: "Pro onboarding", kind: "partner", stages: [
        s("applied", "Applied", "Pro application", "Vetting started"),
        s("vetting", "Vetting", "Identity, trade, service area, license/COI where applicable, background consent", "Agreement + W-9", { requiresApprovals: ["pro_vetting"] }),
        s("agreement_w9", "Agreement + W-9", "Pro agreement/ICA signed, W-9 collected", "Active/routable", { requiresDocuments: ["pro_agreement", "w9"] }),
        s("active_routable", "Active / Routable", "Vetted, agreement + W-9 on file, license/COI current", "Receives routed leads"),
        s("suspended", "Suspended", "License/COI/membership expired", "Routing blocked until refreshed", { kind: "terminal" }),
      ]},
    ],
    dispositions: [
      { key: "pro_no_response", label: "Pro no-response (auto-reroute, don't kill lead)", reroute: true },
      ...dispo("homeowner_ghosted", "price_too_high", "hired_elsewhere", "job_cancelled", "pro_no_show", "homeowner_no_show", "payment_failed", "dispute_comeback", "license_expired", "insurance_expired", "membership_lapsed", "vetting_failed"),
    ],
    documents: [
      { key: "pro_agreement", label: "Pro agreement / ICA", signer: "Pro", when: "Before first routed lead", gateStage: "agreement_w9", status: "tbd" },
      { key: "w9", label: "W-9", signer: "Pro", when: "Before first payment", gateStage: "agreement_w9" },
      { key: "license_coi", label: "License / COI uploads with expiry", signer: "Pro provides", when: "Vetting; expiry blocks routing" },
      { key: "background_consent", label: "Background-check consent", signer: "Pro", when: "Vetting" },
      { key: "job_terms", label: "Job terms (scope/price/date)", signer: "Homeowner + Pro", when: "Booked" },
      { key: "invoice", label: "Invoice", signer: "Pro/platform", when: "Completed" },
    ],
    approvals: [
      { key: "pro_vetting", label: "Pro vetting gate", approver: "Admin", checks: ["Business principal checked", "Individual entering the home checked", "License/COI current where applicable", "Annual recheck scheduled"], expiryDays: 365 },
      { key: "homeowner_quote", label: "Homeowner approves quote", approver: "Homeowner", checks: ["Price + scope accepted", "Date set", "Payment method established"] },
      { key: "affiliate_payout", label: "Admin approves affiliate payout", approver: "Admin", checks: ["30-day hold matured", "Membership still active"] },
    ],
    intake: { requiredFields: ["source", "trade", "serviceArea", "permalink"], dedupeKey: "post ID",
      assignment: "Trade + area match; Discord routing: all #v2-intake, RI/MA #hs-hot-leads, state + source channels (never collapse)",
      scoreBar: "Radar score ≥60; five-point test: hiring intent, residential, exactly one of 15 canonical trades, current need, traceable permalink",
      compliance: ["Labor-demand counts only for specific employer + specific job", "Platform funnels, job seekers, spam excluded", "Reply-first, human sends, Reply Radar 15/day cap, 7-day expiry", "Shared lead ID across Discord copies = proposed ledger, not yet approved"] },
    dashboardWidgets: ["Leads today by source/state", "Unrouted aging", "Pro response time", "Booked / completed / paid", "Memberships active + residuals pending/matured", "Vetting queue + expiries"],
    money: { preClosedGate: "Booked: quote accepted + date + payment method established", closedPaidEvent: "Job payment cleared",
      ledgers: ["job_revenue", "pro_memberships", "affiliate_residuals"], notes: ["Pro membership $9.99/mo list, collected regardless of job outcome", "$3/mo affiliate residual per pro: pending → matured (30-day hold) → paid → clawed back on cancel/refund", "Membership revenue is a separate ledger from job closed-paid", "Homeowner pays pro vs platform collects = open decision"] },
    legacyStageMap: { lead: "new", contacted: "contacted", negotiating: "quoted", under_contract: "booked", in_disposition: "booked", reserved: "booked", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "solar": {
    slug: "solar",
    pipelines: [
      { key: "sales", label: "Solar sales pipeline", kind: "main", stages: [
        s("door_lead", "Door / Lead", "Door knock, referral, or import in assigned territory", "Contacted + qualifying started", { staleDays: 7 }),
        s("contacted_qualifying", "Contacted–Qualifying", "Homeowner conversation", "Qualification gate passed + appointment set", { requiresApprovals: ["solar_qualification"] }),
        s("appointment_set", "Qualified–Appointment Set", "Date/time/address set, decision-makers identified", "Confirmed"),
        s("confirmed", "Confirmed", "Appointment confirmed", "Sat with decision-makers present"),
        s("sat", "Sat", "Decision-makers present", "Proposal presented"),
        s("proposal", "Proposal", "Proposal + utility bill captured", "Contract signed"),
        s("contract_signed", "Contract Signed", "Purchase/lease/PPA signed + cancellation notice given", "Financing approved / NTP", { requiresDocuments: ["solar_agreement", "cancellation_notice", "utility_bill"] }),
        s("financing_approved", "Financing Approved / NTP (pre-closed)", "Financing approved + payment method established", "Fulfillment project record created", { kind: "pre_closed", requiresApprovals: ["financing_approval"] }),
        s("closed_paid", "Closed-Paid", "Commission actually paid by partner (milestone TBD by partner plan)", "Terminal — signed ≠ paid", { kind: "closed_paid" }),
        dead(),
      ]},
      { key: "fulfillment", label: "Fulfillment (separate project record after signing)", kind: "fulfillment", stages: [
        s("site_survey", "Site Survey", "Contract signed", "Survey passed"),
        s("final_design", "Final Design", "Survey complete", "Design final"),
        s("permit", "Permit Submitted/Approved", "Plan set complete", "Permit approved by AHJ", { requiresApprovals: ["permit_approval"] }),
        s("interconnection", "Interconnection", "Application signed by utility account holder", "Utility agreement executed (unsigned = no PTO)", { requiresDocuments: ["interconnection_agreement"] }),
        s("install", "Install", "Permit + interconnection ready", "Install complete"),
        s("inspection", "Inspection", "Install complete", "Inspection sign-off"),
        // PTO is fulfillment completion, NOT closed-paid: commission paid
        // is the sales pipeline's closed_paid event and may land before,
        // at, or after PTO per partner plan. kind stays "open" so stage
        // advance never demands payment evidence and counts never read
        // PTO as closed-paid.
        s("pto", "PTO", "Inspection passed", "Permission to operate letter received; commission paid is tracked separately on the sales pipeline", { kind: "open" }),
        dead("Fulfillment Dead"),
      ]},
    ],
    dispositions: dispo("no_answer", "not_home", "callback", "wrong_party", "invalid", "duplicate", "dnc", "not_interested", "nurture",
      "disqualified_renter", "disqualified_small_bill", "disqualified_bad_roof", "disqualified_credit", "disqualified_area",
      "cancelled", "reschedule", "no_show", "single_decision_maker", "credit_fail", "stipulation_pending", "cooling_off_cancel",
      "survey_fail", "permit_correction", "inspection_fail", "partial_paid", "clawback"),
    documents: [
      { key: "utility_bill", label: "Utility bill (full PDF; account-holder name decides interconnection signer)", signer: "Homeowner provides", when: "Proposal", gateStage: "contract_signed" },
      { key: "proposal_doc", label: "Proposal", signer: "Partner", when: "Proposal stage" },
      { key: "solar_agreement", label: "Purchase / lease / PPA agreement", signer: "Homeowner + partner", when: "Contract Signed", gateStage: "contract_signed" },
      { key: "loan_docs", label: "Loan docs", signer: "Homeowner + lender", when: "Financing" },
      { key: "cancellation_notice", label: "2-copy cancellation notice (FTC Cooling-Off Rule, 3 business days signed at home)", signer: "Partner provides", when: "At signing", gateStage: "contract_signed" },
      { key: "id_ownership", label: "ID / ownership proof", signer: "Homeowner provides", when: "Qualification" },
      { key: "survey_report", label: "Survey report", signer: "Partner", when: "Fulfillment" },
      { key: "permit_doc", label: "Permit (contractor of record signs)", signer: "Contractor of record", when: "Fulfillment" },
      { key: "interconnection_agreement", label: "Interconnection application + agreement (utility account holder signs)", signer: "Utility account holder", when: "Before PTO", gateStage: "interconnection" },
      { key: "hoa_approval", label: "HOA approval", signer: "HOA", when: "Where applicable" },
      { key: "pto_letter", label: "PTO letter", signer: "Utility", when: "Fulfillment end" },
      { key: "partner_agreement", label: "Solar partner agreement", signer: "Partner + Ocean Luxe", when: "Before selling", status: "tbd" },
    ],
    approvals: [
      { key: "solar_qualification", label: "Qualification gate (admin-configured thresholds, never hardcoded)", approver: "Setter/closer per partner script", checks: ["Homeowner/title confirmed", "Both decision-makers", "Bill floor (commonly $80–$120, VARIABLE by partner/state/utility)", "Roof 10–15+ years life", "Credit ~650+ loan / ~620+ lease / ~600+ PPA (VARIABLE)"] },
      { key: "financing_approval", label: "Financing approval", approver: "Lender", checks: ["Credit approved", "Stipulations cleared"] },
      { key: "permit_approval", label: "Permit approval", approver: "AHJ", checks: ["Plan set approved"] },
      { key: "interconnection_approval", label: "Interconnection approval", approver: "Utility", checks: ["Account holder signed", "Agreement executed"] },
    ],
    intake: { requiredFields: ["homeownerName", "address", "utility", "monthlyBill"], dedupeKey: "address+phone",
      assignment: "Territory assignment (rule TBD)", compliance: ["No-soliciting/permit rules per locality", "Call/text only consented", "Partner-approved script required before use", "Never invent savings or eligibility claims"] },
    dashboardWidgets: ["Doors/contacts today", "Appointments set / sat rate", "Proposals out", "Signed-not-funded aging", "Fulfillment board (survey→PTO)", "Commission earned vs paid vs clawback exposure"],
    money: { preClosedGate: "Contract signed + financing approved + payment method established", closedPaidEvent: "Commission actually paid by partner",
      ledgers: ["solar_commissions"], notes: ["Pay bar hourly + commission ($20 target / $16 floor, never commission-only)", "Commission milestone patterns: 30–50% at signing, rest at install/PTO; setter $100–$300/deal, closer $0.20–$0.50/W norms", "Clawback windows 90–180 days post-install in sources; ledger carries clawback_exposure_until", "Contract-to-activation runs 60–150 days; signed ≠ paid"] },
    legacyStageMap: { lead: "door_lead", new: "door_lead", contacted: "contacted_qualifying", negotiating: "proposal", under_contract: "contract_signed", in_disposition: "financing_approved", reserved: "financing_approved", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "sofi-referrals": {
    slug: "sofi-referrals",
    pipelines: [], // filled from SOFI_SUB_PIPELINES below
    dispositions: dispo("started_not_funded", "funded_p2p_ineligible", "funded_fednow_ineligible", "window_expired", "not_first_product", "self_referral_blocked", "existing_customer", "clawback", "opted_out"),
    documents: [
      { key: "disclosure_record", label: "Disclosure record (exact text, channel, date, recipient) — hard gate before link shared", signer: "Referrer records", when: "Before link shared", gateStage: "link_shared" },
      { key: "terms_snapshot", label: "SoFi terms snapshot with date", signer: "System records", when: "At qualification; re-verify before quoting" },
    ],
    approvals: [
      { key: "sofi_eligibility", label: "SoFi approves eligibility/payout", approver: "SoFi", checks: ["Program terms met", "Referrer account in good standing at payout", "No self-referral / compensated referee / mass email / paid ads"] },
    ],
    intake: { requiredFields: ["friendName", "directRelationshipBasis", "productFit", "disclosureGiven", "existingSofiProductCheck"], dedupeKey: "person + sub-pipeline (one bonus per product per friend; loan types deduped separately)",
      assignment: "Warm/direct contacts only", compliance: ["Disclosure recorded before link shared (FTC Endorsement Guides)", "No mass email/paid ads; stop on opt-out", "Never handle friend credentials or money; never fund their account", "Intake never promises an amount — estimate + re-verify line only"] },
    dashboardWidgets: ["Cap meter ($10,000/yr program-wide)", "Closed-paid MTD/YTD by sub-pipeline and currency (never blended)", "Pending payout by due date", "Expiring clocks sorted (25d Banking / 60d Coach / 90d Invest / 30d Crypto / 120d+90d Loans)", "Stack completion per friend + conflict flags", "Started→qualified→paid conversion per lane", "Clawbacks open", "Disclosure-missing blocks (always zero)", "Terms-snapshot age warning"],
    money: { preClosedGate: "Per lane (funded/activated/purchased/disbursed + eligible channel confirmed)", closedPaidEvent: "Bonus actually credited by SoFi (per lane, per currency)",
      ledgers: ["sofi_cash", "sofi_points", "sofi_sofid", "sofi_stock"], notes: ["Cap $10,000/person/calendar year across ALL programs", "Taxable; 1099 reporting per program", "Cash / points / SOFID / stock never summed into one closed number", "Clawback: closed_paid → clawed_back with reason; paid records never deleted"] },
    legacyStageMap: { lead: "lead", new: "lead", contacted: "qualified", negotiating: "link_shared", under_contract: "registered", in_disposition: "funded", reserved: "funded", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "tech-devices": {
    slug: "tech-devices",
    pipelines: [
      { key: "repair", label: "Repair ticket pipeline", kind: "main", stages: [
        s("inquiry", "Inquiry", "Device model + issue + contact captured", "Quoted with model + price", { staleDays: 3 }),
        s("quoted", "Quoted", "Model + price quoted (screen by model, labor $45/hr)", "Booked"),
        s("booked", "Booked", "Appointment set", "Customer approves quote + payment method/deposit"),
        s("approved_deposit", "Approved + Deposit (pre-closed)", "Customer approved quote; payment method/deposit established — hard gate, nothing opened before approval", "Parts in hand or repair started", { kind: "pre_closed", requiresDocuments: ["repair_authorization"], requiresApprovals: ["customer_quote_approval"] }),
        s("waiting_parts", "Waiting Parts", "Part ordered from supplier (no inventory held)", "Part received"),
        s("in_repair", "In Repair", "Device opened after approval", "Repair complete"),
        s("qc_test", "QC Test", "Repair complete", "Device tested and passing"),
        s("ready", "Ready", "QC passed, customer notified", "Pickup + payment captured"),
        s("closed_paid", "Closed-Paid", "Pickup + payment captured", "Warranty window", { kind: "closed_paid", requiresDocuments: ["invoice_warranty", "pickup_signature"] }),
        s("warranty", "Warranty Window", "Closed-paid", "Warranty expires (duration = open decision)"),
        dead(),
      ]},
      { key: "dropship", label: "Dropship device order", kind: "sub", stages: [
        s("order", "Order", "Customer order placed", "Payment captured/held"),
        s("payment_held", "Payment Captured/Held (pre-closed)", "Customer payment captured or held", "Supplier order placed", { kind: "pre_closed" }),
        s("supplier_ordered", "Supplier Order Placed", "Benji pays supplier before platform settlement (cash-at-risk point)", "Shipped with tracking"),
        s("shipped", "Shipped", "Tracking recorded", "Delivered"),
        s("delivered", "Delivered", "Buyer received device", "Settlement released"),
        s("closed_paid", "Closed-Paid", "Settlement released", "Terminal — closed = paid", { kind: "closed_paid" }),
        dead(),
      ]},
    ],
    dispositions: dispo("declined_quote", "unrepairable", "part_unavailable", "no_show_pickup", "warranty_return", "chargeback", "supplier_out_of_stock", "brand_authorization_rejection", "return_refund"),
    documents: [
      { key: "intake_form", label: "Intake form (IMEI/serial, condition photos; passcode never plain-text on ticket, deleted at pickup)", signer: "Customer + tech", when: "Booked" },
      { key: "repair_authorization", label: "Repair authorization / liability waiver", signer: "Customer", when: "Before device opened", gateStage: "approved_deposit", status: "tbd" },
      { key: "parts_labor_disclosure", label: "Parts/labor disclosure (OEM vs aftermarket)", signer: "Customer acknowledges", when: "Quote approval" },
      { key: "quote_doc", label: "Quote (model + price)", signer: "Tech issues", when: "Quoted" },
      { key: "invoice_warranty", label: "Invoice + warranty terms", signer: "Tech issues", when: "Pickup", gateStage: "closed_paid" },
      { key: "pickup_signature", label: "Pickup signature", signer: "Customer", when: "Pickup", gateStage: "closed_paid" },
      { key: "brand_loa", label: "Brand authorization letter chain (second-level LOA from Logical Wireless if authorized distributor)", signer: "Logical Wireless / brand", when: "TikTok Shop listing gate", status: "tbd" },
    ],
    approvals: [
      { key: "customer_quote_approval", label: "Customer approves quote before work", approver: "Customer", checks: ["Model + price approved", "Deposit = parts cost at approval (recommended; open decision)", "Parts/labor disclosure acknowledged"] },
      { key: "supplier_availability", label: "Supplier confirms part/device availability", approver: "Logical Wireless", checks: ["Part/device in stock at supplier", "Price confirmed (account cost UNVERIFIED until owner confirms)"] },
      { key: "platform_brand_auth", label: "Platform approves brand/category authorization", approver: "TikTok Shop", checks: ["LOA chain on file", "Listing within 100-listing probation cap"] },
    ],
    intake: { requiredFields: ["deviceModel", "issue", "contact"], dedupeKey: "post ID (radar)",
      assignment: "Manual until repair radar webhook wired (cron disabled — webhook URL not retrieved)",
      scoreBar: "Radar demand-only, score ≥60 (Orlando Craigslist gigs+wanted; Facebook/Nextdoor not built)",
      compliance: ["Unsupported model/no part = disqualify until supplier confirms", "Screen priced by model, never flat", "Florida unclaimed-device/storage law check needed (UNVERIFIED)"] },
    dashboardWidgets: ["Tickets by stage", "Waiting-parts aging", "Ready-not-picked-up", "Avg ticket", "Device orders + settlement pending", "TikTok listing cap usage", "Inventory: verified public-list vs flagged prices"],
    money: { preClosedGate: "Repair: quote approved + payment method/deposit. Dropship: payment captured/held", closedPaidEvent: "Repair: pickup + payment captured. Dropship: settlement released",
      ledgers: ["repair_revenue", "device_margin"], notes: ["Labor $45/hr; screen part by model (part cost UNVERIFIED — login/quote-walled)", "No inventory held; dropship via Logical Wireless", "Diagnostic-fee model = open decision", "Card holds expire — don't rely on long holds"] },
    legacyStageMap: { lead: "inquiry", new: "inquiry", contacted: "quoted", negotiating: "quoted", under_contract: "approved_deposit", in_disposition: "in_repair", reserved: "ready", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "merchant-world": {
    slug: "merchant-world",
    pipelines: [
      { key: "merchant_onboarding", label: "Merchant onboarding", kind: "partner", stages: [
        s("application", "Application", "Merchant candidate confirmed by admin", "KYC/KYB started"),
        s("kyc_kyb", "KYC/KYB Identity Verification", "Identity documents submitted", "Verified (INFORM Consumers Act at 200 sales + $5,000, 10-day collect/verify)"),
        s("tax_payout_setup", "Tax + Payout Setup", "W-9 collected before first payout", "Vetting approval", { requiresDocuments: ["w9_merchant"] }),
        s("vetting_approval", "Vetting Approval", "Legitimacy, inventory/photos, pricing, fulfilment ability, counterfeit/brand risk checked", "First listing", { requiresApprovals: ["merchant_approval"] }),
        s("first_listing", "First Listing", "Listing submitted with photos/price/authenticity evidence", "Listing approved + live", { requiresApprovals: ["listing_approval"] }),
        s("listing_live", "Listing Live", "Listing approved", "First order (activation)"),
        s("active_ranked", "Active / Ranked", "First order completed", "Rank sets payout hold 7→5→3 days"),
        s("rejected", "Rejected", "Vetting failed / counterfeit risk", "Terminal, reason required", { kind: "terminal" }),
      ]},
      { key: "orders", label: "Order pipeline", kind: "main", stages: [
        s("placed", "Placed", "Buyer order placed", "Payment captured/held"),
        s("payment_held", "Payment Captured/Held (pre-closed)", "Buyer payment held escrow-style", "Merchant accepted", { kind: "pre_closed" }),
        s("merchant_accepted", "Merchant Accepted", "Merchant confirms fulfilment", "Shipped with tracking"),
        s("shipped", "Shipped", "Tracking recorded", "Delivered"),
        s("delivered", "Delivered", "Buyer received item", "Buyer confirmation / dispute window clears"),
        s("dispute_window", "Confirmation / Dispute Window", "Delivered", "Window clear, no dispute"),
        s("rank_hold", "Rank Hold (7/5/3d)", "Dispute window clear", "Hold clock expires (start point = open decision)"),
        s("closed_paid", "Closed-Paid (Payout Released)", "Payout released minus 10% commission", "Terminal — closed = paid", { kind: "closed_paid", requiresApprovals: ["payout_release"] }),
        dead(),
      ]},
    ],
    dispositions: dispo("merchant_rejected", "listing_rejected", "order_cancelled", "refund", "chargeback", "counterfeit_flag", "merchant_unresponsive", "tracking_invalid"),
    documents: [
      { key: "merchant_agreement", label: "Merchant agreement + commission terms", signer: "Merchant + Ocean Luxe", when: "Onboarding", status: "tbd" },
      { key: "w9_merchant", label: "W-9", signer: "Merchant", when: "Before first payout", gateStage: "tax_payout_setup" },
      { key: "inform_verification", label: "INFORM Consumers Act verification record", signer: "Platform collects", when: "200 sales + $5,000 threshold" },
      { key: "brand_authorization", label: "Brand authorization letters (trademark owner / 1st / 2nd level chain)", signer: "Brand / authorized seller", when: "Where platform requires" },
      { key: "payout_statement", label: "Payout statement", signer: "Platform issues", when: "Payout released" },
    ],
    approvals: [
      { key: "merchant_approval", label: "Merchant approval gate", approver: "Admin", checks: ["Legitimacy verified", "Inventory/photos real", "Pricing sane", "Fulfilment ability", "Counterfeit/brand risk clear"] },
      { key: "listing_approval", label: "Listing approval", approver: "Admin", checks: ["Photos", "Price", "Authenticity evidence"] },
      { key: "payout_release", label: "Payout release approval", approver: "Admin/system", checks: ["Dispute window clear", "Rank hold expired", "10% commission deducted"] },
    ],
    intake: { requiredFields: ["merchantIdentity", "category", "inventoryPhotos", "pricing", "fulfilmentMethod"], dedupeKey: "merchant identity",
      assignment: "Admin-confirmed merchant candidates before onboarding",
      compliance: ["Sellers are Merchants, never vendors", "Counterfeit/unauthorized-brand risk = reject", "Content calendar drives buyer intake (@karfearbst)"] },
    dashboardWidgets: ["Merchants by onboarding stage", "Listings live", "Orders in hold (release dates)", "GMV + commission MTD", "Disputes open", "Payout queue"],
    money: { preClosedGate: "Payment captured/held", closedPaidEvent: "Payout released to merchant (minus 10%)",
      ledgers: ["marketplace_gmv", "marketplace_commission", "merchant_payouts"], notes: ["10% commission default", "Payout hold 7→5→3 days by rank", "Hold-clock start + commission base (item vs item+shipping) = open decisions", "1099-K reporting >$20,000 AND >200 transactions (2025–2026)"] },
    legacyStageMap: { lead: "placed", new: "placed", contacted: "placed", negotiating: "placed", under_contract: "payment_held", in_disposition: "shipped", reserved: "rank_hold", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "wear-goods": {
    slug: "wear-goods",
    pipelines: [
      { key: "orders", label: "Wear & Goods order pipeline (authentication + grading hard stages)", kind: "main", stages: [
        s("listed", "Content / Listing", "Condition grade required (DS / VNDS / 9-10; deadstock includes box/label condition) + photos/size/price/authenticity evidence", "Buyer inquiry/offer", { requiresApprovals: ["listing_approval_wear"] }),
        s("buyer_offer", "Buyer Inquiry / Offer", "Bid/ask or DM negotiation", "Payment captured/held"),
        s("payment_held", "Payment Captured/Held (pre-closed)", "Buyer payment held", "Merchant ships to authenticator", { kind: "pre_closed" }),
        s("to_authenticator", "Merchant Ships to Authenticator", "Item in transit to authentication", "Authentication verdict"),
        s("authentication", "Authentication Pass/Fail", "Authenticator inspects (fail = no forward, no payout, strike)", "Pass → ship to buyer", { requiresApprovals: ["authentication_approval"], requiresDocuments: ["authentication_record"] }),
        s("ship_to_buyer", "Ship to Buyer", "Authentication passed", "Delivered"),
        s("delivered", "Delivered", "Buyer received item", "Confirmation/dispute window clears"),
        s("rank_hold", "Rank Hold (7/5/3d)", "Dispute window clear", "Hold expires (start: authentication pass vs buyer confirmation = open decision)"),
        s("closed_paid", "Closed-Paid (Payout Released)", "Payout released minus commission", "Terminal — closed = paid", { kind: "closed_paid" }),
        dead(),
      ]},
      { key: "merchant_onboarding", label: "Merchant onboarding (shared with Merchant World)", kind: "partner", stages: [
        s("application", "Application", "Merchant candidate confirmed by admin", "Vetting"),
        s("vetting_approval", "Vetting Approval", "Legitimacy + authenticity risk checked", "First listing", { requiresApprovals: ["merchant_approval_wear"] }),
        s("active_ranked", "Active / Ranked", "Listings live, orders completing", "Rank sets payout hold"),
        s("rejected", "Rejected", "Vetting failed", "Terminal, reason required", { kind: "terminal" }),
      ]},
    ],
    dispositions: dispo("authentication_failed", "grade_disputed", "buyer_ghosted", "price_disagreement", "sold_elsewhere", "refund", "chargeback"),
    documents: [
      { key: "merchant_agreement_wear", label: "Merchant agreement (shared with Merchant World)", signer: "Merchant + Ocean Luxe", when: "Onboarding", status: "tbd" },
      { key: "authentication_record", label: "Authentication record per item", signer: "Authenticator", when: "Authentication stage", gateStage: "authentication" },
      { key: "grade_disclosure", label: "Condition-grade disclosure", signer: "Merchant", when: "Listing" },
      { key: "shipping_record", label: "Shipping/tracking record", signer: "Merchant/platform", when: "Each shipment leg" },
      { key: "payout_statement_wear", label: "Payout statement", signer: "Platform issues", when: "Payout released" },
    ],
    approvals: [
      { key: "merchant_approval_wear", label: "Merchant approval (shared gate)", approver: "Admin", checks: ["Legitimacy", "Authenticity risk clear"] },
      { key: "authentication_approval", label: "Authentication approval per item", approver: "Authenticator", checks: ["Authentic", "Grade matches listing", "Box/label condition for deadstock"] },
      { key: "listing_approval_wear", label: "Listing approval (grade + photos)", approver: "Admin", checks: ["Grade vocabulary used (DS/VNDS/9-10)", "Photos complete", "Authenticity evidence"] },
    ],
    intake: { requiredFields: ["photos", "size", "grade", "price", "authenticityEvidence"], dedupeKey: "merchant + item",
      assignment: "Wear & Goods radar lined up, not live (needs channel + webhook + merchant candidates confirmed)",
      compliance: ["No authenticity claims beyond merchant/authenticator evidence", "Instagram BST today has no escrow/authentication/buyer protection — Luxe RM fills that gap", "Authenticate at listing vs after sale = open decision (recommendation: after sale for DS, at listing for used/high-value)"] },
    dashboardWidgets: ["Listings by grade/category", "Authentication queue + pass rate", "Orders in transit/hold", "Sell-through rate", "Commission MTD"],
    money: { preClosedGate: "Payment captured/held", closedPaidEvent: "Payout released after authentication + delivery + hold",
      ledgers: ["wear_gmv", "wear_commission", "wear_payouts"], notes: ["Same hold/commission as Merchant World (10%, 7→5→3d)", "Authentication fail = no forward, no payout, strike"] },
    legacyStageMap: { lead: "listed", new: "listed", contacted: "buyer_offer", negotiating: "buyer_offer", under_contract: "payment_held", in_disposition: "authentication", reserved: "rank_hold", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "home-build": {
    slug: "home-build",
    pipelines: [
      { key: "jobs", label: "Job pipeline", kind: "main", stages: [
        s("job_lead", "Job Lead", "Radar intake, one canonical trade, residential, current, traceable", "Matched to named provider", { staleDays: 7 }),
        s("matched", "Matched", "Named provider (trade + area match)", "Quoted"),
        s("quoted", "Quoted", "Scope/price quoted", "Scheduled with date + payment method"),
        s("scheduled", "Scheduled (pre-closed)", "Date + payment method established", "Job completed", { kind: "pre_closed" }),
        s("completed", "Completed", "Work done, homeowner confirms", "Job paid"),
        s("closed_paid", "Closed-Paid", "Job paid; affiliate bonus paid on job-paid event if routed", "Terminal — closed = paid", { kind: "closed_paid" }),
        dead(),
      ]},
      { key: "provider_onboarding", label: "Provider onboarding", kind: "partner", stages: [
        s("applied", "Applied", "Provider application", "Vetting"),
        s("vetting", "Vetting", "Trade, area, license/insurance where required, tools/transport verified — never claimed unverified", "Agreement + W-9", { requiresApprovals: ["provider_vetting"] }),
        s("agreement_w9", "Agreement + W-9", "Provider agreement/ICA signed, W-9 before first payment", "Active/routable", { requiresDocuments: ["provider_agreement", "w9_provider"] }),
        s("active_routable", "Active / Routable", "Vetted + current license/insurance", "Receives matched jobs"),
        s("suspended", "Suspended", "License/insurance expired", "Routing blocked until refreshed", { kind: "terminal" }),
      ]},
      { key: "development", label: "Development track (DRAFT/TBD placeholder — alongside trades, does not replace it)", kind: "sub", stages: [
        s("sourcing", "Sourcing / Lead", "Parcel/building/land opportunity identified; commercial vs residential tagged", "Site basics captured (address/parcel, zoning UNVERIFIED until checked, size, asking price, seller/owner)"),
        s("screening", "Screening", "Lead vs TBD buy-box (geography, size, price band — all TBD)", "Go/no-go recorded with reason"),
        s("feasibility", "Feasibility / Underwriting", "Screening go", "Feasibility pack complete; figures marked ESTIMATE/UNVERIFIED until sourced", { requiresApprovals: ["dev_feasibility_go"] }),
        s("site_control", "Control / Site Control", "Feasibility approved", "Signed control document (PSA/option — form TBD) + earnest terms + expiry clock", { requiresApprovals: ["dev_site_control"] }),
        s("approvals_entitlements", "Approvals / Entitlements", "Site controlled", "Zoning/permits/lender/partner approvals obtained or waived in writing (which apply = TBD per deal)"),
        s("capital_closing", "Capital / Closing", "Approvals in hand", "Financing closed / capital committed in writing (source TBD); site closing complete", { requiresApprovals: ["dev_capital_commitment"] }),
        s("build", "Build", "Capital + permits + insurance + GC contract verified", "Completion / certificate of occupancy recorded; change orders approved in writing", { requiresApprovals: ["dev_build_start"] }),
        s("disposition_dev", "Disposition", "Build complete (or pre-sale/pre-lease if chosen)", "Sale closed / lease signed / refinance closed (form TBD)", { requiresApprovals: ["dev_disposition"] }),
        s("closed_paid", "Closed-Paid", "Money actually received (proceeds/fee/profit share disbursed)", "Terminal — signed contract ≠ closed", { kind: "closed_paid" }),
        s("dead", "Dead / Parked", "Any stage; reason code mandatory", "Terminal", { kind: "terminal" }),
      ]},
    ],
    dispositions: dispo("no_provider_match", "provider_declined", "homeowner_ghosted", "price_too_high", "job_cancelled", "no_show", "dispute_comeback", "unsafe_unlicensed_required", "feasibility_fail", "approvals_denied", "capital_gap", "parked_awaiting_tbd"),
    documents: [
      { key: "provider_agreement", label: "Provider agreement / ICA", signer: "Provider", when: "Before first matched job", gateStage: "agreement_w9", status: "tbd" },
      { key: "w9_provider", label: "W-9", signer: "Provider", when: "Before first payment", gateStage: "agreement_w9" },
      { key: "license_coi_provider", label: "License/COI with expiry", signer: "Provider provides", when: "Vetting; expiry blocks routing" },
      { key: "job_agreement", label: "Job agreement (scope/price/date)", signer: "Homeowner + provider", when: "Scheduled" },
      { key: "invoice_home", label: "Invoice", signer: "Provider/platform", when: "Completed" },
      { key: "affiliate_bonus_terms", label: "Affiliate bonus terms in writing", signer: "Routing parties", when: "Before routing" },
      { key: "dev_loi_psa", label: "Development LOI / PSA / option (TBD template)", signer: "TBD", when: "Site control", status: "tbd" },
      { key: "dev_jv_lender_gc", label: "Development JV / lender / GC contracts (TBD — no partner, lender, or licensing on file)", signer: "TBD", when: "Before capital/build", status: "tbd" },
    ],
    approvals: [
      { key: "provider_vetting", label: "Provider vetting gate", approver: "Admin", checks: ["Trade + area verified", "License/insurance where required", "Tools/transport verified, never claimed unverified"] },
      { key: "homeowner_quote_home", label: "Homeowner approves quote", approver: "Homeowner", checks: ["Scope/price accepted", "Date set", "Payment method established"] },
      { key: "affiliate_split", label: "Admin approves affiliate split", approver: "Admin", checks: ["Bonus agreed before routing", "Paid on job-paid event, never on booking"] },
      { key: "dev_feasibility_go", label: "G1 Feasibility go/no-go (development)", approver: "Benji (admin)", checks: ["Before any money or signature"] },
      { key: "dev_site_control", label: "G2 Site control (development)", approver: "Benji (admin)", checks: ["Price/terms approved before PSA/option signing"] },
      { key: "dev_capital_commitment", label: "G3 Capital commitment (development)", approver: "Funder (TBD)", checks: ["Written commitment; no build start on verbal capital"] },
      { key: "dev_build_start", label: "G4 Build start (development)", approver: "Benji (admin)", checks: ["Permits + insurance + GC contract verified in file"] },
      { key: "dev_disposition", label: "G6 Disposition (development)", approver: "Benji (+ partner/lender if applicable, TBD)", checks: ["Sale/lease/refi terms approved"] },
    ],
    intake: { requiredFields: ["scope", "trade", "area", "timeline", "budget"], dedupeKey: "post ID",
      assignment: "Trade + area match before routing",
      scoreBar: "Same radar quality test as Working Pros (one of 15 canonical trades, residential, current, traceable)",
      compliance: ["Unsafe/unlicensed-required work disqualified until verified provider", "Development track: no partners/capital/licensing invented — 10 owner questions open"] },
    dashboardWidgets: ["Jobs by trade/area", "Unmatched aging", "Scheduled this week", "Completed-paid MTD", "Affiliate bonuses pending", "Provider expiries", "Development track by stage (DRAFT/TBD)"],
    money: { preClosedGate: "Scheduled: date + payment method established", closedPaidEvent: "Job paid (affiliate bonus on job-paid event)",
      ledgers: ["home_job_revenue", "affiliate_bonuses", "development_proceeds"], notes: ["Homeowner pays provider vs platform = open decision (shared with Working Pros)", "Development money flow is placeholder only — no figures invented"] },
    legacyStageMap: { lead: "job_lead", new: "job_lead", contacted: "matched", negotiating: "quoted", under_contract: "scheduled", in_disposition: "scheduled", reserved: "scheduled", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },

  "digital-services": {
    slug: "digital-services",
    pipelines: [
      { key: "projects", label: "Projects pipeline (website $50 deposit / $250 full build; AI receptionist + content pricing OPEN)", kind: "main", stages: [
        s("lead", "Lead", "Business on list / referral; source recorded", "Decision-maker identified", { staleDays: 14 }),
        s("contacted_qualifying", "Contacted–Qualifying", "BANT: budget/authority/need/timeline; current web presence confirmed, not assumed", "Discovery / proposal"),
        s("discovery", "Discovery", "Need + scope explored (website / AI receptionist / content)", "Proposal sent"),
        s("proposal_sent", "Proposal Sent", "Scope + price + validity window (e.g. 30 days)", "Agreement signed"),
        s("agreement_signed", "Accepted / Agreement Signed", "Short-form service agreement signed; decision-maker signs/pays", "Deposit received", { requiresDocuments: ["service_agreement", "sow"] }),
        s("deposit_paid", "Deposit Paid (pre-closed)", "$50 deposit received for website build (payment method established + deposit cleared) — no build before deposit", "Delivery", { kind: "pre_closed" }),
        s("delivery", "Delivery", "Draft/revisions; client assets in (logo/copy/photos/domain)", "Client sign-off or deemed acceptance after review window (TBD)"),
        s("acceptance", "Acceptance Sign-Off", "Client approves draft", "Final payment ($200 balance on $250 website; confirm $250 is total — decision D1)"),
        s("closed_paid", "Closed-Paid (Final Paid)", "Final payment cleared — no launch/file/domain release before final payment; ownership transfers on full payment", "Launch", { kind: "closed_paid" }),
        s("launched_retainer", "Launched → Retainer/Upsell", "Site live; separate recurring record (hosting/content/AI receptionist — pricing TBD)", "Retainer active or churn"),
        dead(),
      ]},
    ],
    dispositions: dispo("gatekeeper_owner_not_in", "no_budget", "no_authority", "no_need", "discovery_no_show", "proposal_declined_price", "proposal_declined_timing", "proposal_declined_competitor", "ghosted", "proposal_expired", "deposit_failed", "assets_blocked", "scope_creep_change_order", "approval_overdue", "final_overdue", "retainer_churn"),
    documents: [
      { key: "proposal_doc_digital", label: "Proposal (validity window)", signer: "Ocean Luxe issues", when: "Proposal Sent" },
      { key: "service_agreement", label: "Short-form service agreement (payment/IP/liability/termination)", signer: "Client decision-maker + Ocean Luxe", when: "Before deposit/build", gateStage: "agreement_signed", status: "tbd" },
      { key: "sow", label: "SOW per service (deliverables, out-of-scope, schedule, revision rounds, acceptance window, client dependencies)", signer: "Both parties", when: "Agreement", gateStage: "agreement_signed", status: "tbd" },
      { key: "deposit_invoice", label: "Deposit invoice ($50 website)", signer: "Ocean Luxe issues", when: "Agreement signed" },
      { key: "final_invoice", label: "Final invoice ($200 balance on $250 website)", signer: "Ocean Luxe issues", when: "Acceptance" },
      { key: "intake_checklist", label: "Intake checklist (logo/copy/photos/domain access)", signer: "Client provides", when: "Delivery" },
      { key: "change_order", label: "Change order", signer: "Both parties", when: "Scope change" },
      { key: "acceptance_signoff", label: "Acceptance / deemed-acceptance sign-off", signer: "Client", when: "Before final payment" },
      { key: "retainer_addendum", label: "Retainer addendum (pricing TBD)", signer: "Both parties", when: "Post-launch", status: "tbd" },
      { key: "handoff_doc", label: "Handoff doc", signer: "Ocean Luxe", when: "Launch" },
    ],
    approvals: [
      { key: "decision_maker_signs", label: "Decision-maker signs/pays (champion ≠ economic buyer)", approver: "Client decision-maker", checks: ["Authority confirmed", "Agreement signed", "Deposit paid before build"] },
      { key: "pricing_exception", label: "Pricing/terms exceptions", approver: "Admin only", checks: ["Exception documented"] },
      { key: "client_draft_approval", label: "Client approves draft", approver: "Client", checks: ["Sign-off or deemed acceptance after review window", "No launch before final payment"] },
    ],
    intake: { requiredFields: ["businessName", "decisionMaker", "currentWebPresence", "need", "budgetSignal"], dedupeKey: "business+phone",
      assignment: "57-business cold-call pack baseline; human calls; import ≠ outreach approval",
      compliance: ["Demo claims must match real demo", "Stop on opt-out", "AI receptionist + content pricing OPEN — no approved price on file, never quote invented prices"] },
    dashboardWidgets: ["Proposals out + expiry", "Deposits pending", "Delivery board (assets-blocked flagged)", "Acceptance overdue", "Final payments due", "Retainer MRR"],
    money: { preClosedGate: "Agreement signed + $50 deposit received (website)", closedPaidEvent: "Final payment cleared ($200 balance; $250 total to confirm)",
      ledgers: ["digital_project_revenue", "digital_retainers"], notes: ["Website: $50 deposit / $250 full build (supersedes earlier 50/50 $125/$125)", "AI receptionist + content creation pricing OPEN (proposals on file are UNVERIFIED as owner price)", "Invoices Net 14–30; late fee/suspension in agreement (state-law variable)"] },
    legacyStageMap: { lead: "lead", new: "lead", contacted: "contacted_qualifying", negotiating: "proposal_sent", under_contract: "agreement_signed", in_disposition: "delivery", reserved: "acceptance", sold: "closed_paid", closed: "closed_paid", lost: "dead", voided: "dead" },
  },
};

// ── SoFi sub-pipelines (8 lanes, separate ledger per lane) ──────────────────
// Amounts verified Nov 15, 2026 from SoFi Official Rules (Oct 19, 2026;
// Bank/Invest terms eff. Nov 12, 2026). Re-verify before quoting.
// Banking $75/$175/$375 is a tiered TOTAL paid in two separate lines:
// Standard $75 (or $100 boosted) + Additional $100/$300 after 90-day hold.
export type SofiLane = {
  key: string; label: string; currency: "cash" | "points" | "SOFID" | "stock";
  referrerPayout: string; friendPayout: string;
  clock: string; qualification: string[]; clawback: string;
  linkStatus: "on_file" | "missing_info_only";
  pipeline: SubPipeline;
};
const sofiStages = (extra: StageDef[]): StageDef[] => [
  s("lead", "Lead", "Warm/direct contact identified", "Qualified"),
  s("qualified", "Qualified", "Direct relationship, first-product/eligibility check, disclosure recorded", "Link shared", { requiresDocuments: ["disclosure_record"] }),
  s("link_shared", "Link Shared", "Disclosure given before click; unique lane link shared", "Registered/enrolled via link", { requiresDocuments: ["disclosure_record"] }),
  ...extra,
  s("closed_paid", "Closed-Paid", "Bonus actually credited by SoFi", "Clawback watch", { kind: "closed_paid" }),
  s("clawed_back", "Clawed Back", "SoFi reclaims bonus (terms violation / account closed)", "Terminal with reason; record never deleted", { kind: "terminal" }),
  dead(),
];
export const SOFI_LANES: SofiLane[] = [
  { key: "banking", label: "Banking — Checking & Savings", currency: "cash",
    referrerPayout: "Standard $75 ($100 if SoFi Plus / Eligible Direct Deposit / $5,000+ Qualifying Deposits at friend registration) + Additional $100 (friend deposits $5,000–$24,999) / $300 ($25,000+) — paid separately, Additional after 90-day hold. Totals $175 / $375 at $75 base; boosted ceiling $400.",
    friendPayout: "$25 Standard + same Additional tier + $50 SoFi Plus bonus (friend only, subscribe $10/mo within 25 days). Friend max $375.",
    clock: "25-calendar-day deposit window starting day after registration via link; 90-day Additional balance hold after window. Payout ≤7 business days after validation, ≤74 days after qualifying activities; Standard and Additional earned/paid separately.",
    qualification: ["Friend opens Checking & Savings as FIRST SoFi product via Banking link", "Deposit ≥$10 terms minimum ($50 advised to satisfy older UI) via eligible channels only: ACH from linked bank, direct deposit, instant debit, cash, mobile check, wire", "P2P (Venmo/PayPal/Zelle/Cash App/Apple Cash) + FedNow INELIGIBLE", "Additional: tier balance maintained ≥ tier minimum for 90 days; below $5,000 any time = no Additional for either party", "Referrer: open Checking & Savings in good standing at payout"],
    clawback: "SoFi may seek reimbursement / deduct (may create negative balance); no fixed window on file (UNVERIFIED).",
    linkStatus: "on_file",
    pipeline: { key: "sofi_banking", label: "SoFi Banking", kind: "sub", stages: sofiStages([
      s("registered", "Registered via Link (25-day clock starts next day)", "Friend registered/logged in via link", "Account opened"),
      s("account_opened", "Account Opened", "Checking & Savings opened as first product", "Funded via eligible channel"),
      s("funded", "Funded–Eligible Channel (pre-closed, Standard)", "Own-bank funding confirmed; tier recorded", "Standard bonus credited", { kind: "pre_closed" }),
      s("additional_hold", "Additional Hold (90d)", "Standard paid; tier balance tracked by friend confirmation only", "Additional bonus credited (second ledger line)"),
    ])} },
  { key: "coach", label: "Coach — Credit Score Monitoring", currency: "points",
    referrerPayout: "1,000 rewards points ($10 value) — points, not cash. Sweepstakes entry both parties ($500 weekly + $10,000 grand, ends Feb 21, 2027) — chance only, $0 expected.",
    friendPayout: "1,000 rewards points ($10 value) + sweepstakes entry.",
    clock: "Activate CSM within 60 days of clicking link; credited ≤7 business days after qualifications met. Points expiry UNVERIFIED.",
    qualification: ["Friend registers + activates CSM as FIRST SoFi product (Coach+Banking first-product conflict: never promise both pay)", "Referrer actively enrolled in CSM + accepted Member Rewards T&Cs"],
    clawback: "Per SoFi terms; window UNVERIFIED.",
    linkStatus: "on_file",
    pipeline: { key: "sofi_coach", label: "SoFi Coach", kind: "sub", stages: sofiStages([
      s("registered", "Registered (60-day clock)", "Friend clicked/registered via link", "CSM activated"),
      s("activated", "Activated (pre-closed)", "CSM activated within 60 days", "Points credited", { kind: "pre_closed" }),
    ])} },
  { key: "invest", label: "Invest — Active Investing", currency: "cash",
    referrerPayout: "$50 cash into Active Investing. Payout timing UNVERIFIED.",
    friendPayout: "One electronic stock claw: $7 (85.49%) / $15 (9.50%) / $35 (3.32%) / $150 (1.66%) / $1,500 (0.028%) — expected ~$7, never quote $1,500 as likely.",
    clock: "Fund ≥$25 within 90 calendar days of registration via link; friend stock ≤10 business days after eligibility validated.",
    qualification: ["New Self-Directed account via Invest link; no prior funded Invest account", "Referrer Self-Directed/Automated account in good standing; SoFi employees ineligible", "NO INVITE LINK ON FILE — lane cannot go live until owner supplies link from app; never invent one"],
    clawback: "Per SoFi terms; window UNVERIFIED.",
    linkStatus: "missing_info_only",
    pipeline: { key: "sofi_invest", label: "SoFi Invest (link missing — info only)", kind: "sub", stages: sofiStages([
      s("registered", "Registered (90-day clock)", "Via Invest link (link missing — blocked intake)", "Account opened"),
      s("account_opened", "Account Opened", "Self-Directed account opened", "Funded ≥$25"),
      s("funded", "Funded ≥$25 (pre-closed)", "Friend funded own account", "$50 credited", { kind: "pre_closed" }),
    ])} },
  { key: "crypto", label: "Crypto — SoFi Crypto", currency: "SOFID",
    referrerPayout: "$50 in SOFID (USD stablecoin, redeemable 1:1 USD; crypto not FDIC-insured, may lose value).",
    friendPayout: "$25 in SOFID.",
    clock: "Promotion Sep 9, 2026–Jun 30, 2027 11:59pm ET; single qualifying purchase ≥$25 within 30 days of enrollment; payout ≤7 business days after SoFi confirms.",
    qualification: ["Crypto account via link before promotion end; prior Crypto account = no bonus", "Single purchase ≥$25 of Supported Digital Assets EXCEPT stablecoin/tokenized-deposit/cash-equivalent", "Referrer existing Crypto account in good standing at payment"],
    clawback: "Per SoFi terms; window UNVERIFIED.",
    linkStatus: "on_file",
    pipeline: { key: "sofi_crypto", label: "SoFi Crypto", kind: "sub", stages: sofiStages([
      s("enrolled", "Enrolled (30-day clock)", "Login via link / account opening", "Account opened"),
      s("account_opened", "Account Opened", "Crypto account open", "Qualifying purchase ≥$25"),
      s("qualifying_purchase", "Qualifying Purchase ≥$25 (pre-closed)", "Single non-stablecoin purchase; asset class recorded", "SOFID credited", { kind: "pre_closed" }),
    ])} },
  ...([
    ["medical_student_refi", "Medical/Dental Student-Loan Refinance", "$1,000 referrer / $1,000 friend cash.",
      ["New medical/dental refi borrowers only; MD/DO or DDS/DMD", "Resident/fellow/matched to accredited program, within 7 years of completing training", "Minimum $5,000 qualified student-loan debt; no co-signers"]],
    ["student_refi", "General Student-Loan Refinance", "$500 referrer / $300 friend cash (asymmetric — never quote $500 each).",
      ["General refi minimum $5,000 loans for tuition at eligible Title IV school, enrolled ≥50% time (on file)", "Product-specific detail beyond shared loan rules UNVERIFIED"]],
    ["personal_loan", "Personal Loan", "$300 referrer / $300 friend cash.",
      ["Beyond shared loan rules UNVERIFIED (minimum amount, eligible uses — re-verify before quoting)", "Suitability gate hardest here: bonus never the reason to borrow"]],
    ["private_student_loan", "Private Student Loan", "$300 referrer / $300 friend cash.",
      ["Max 5 referral bonuses per referrer + educational-institution employment exclusion (both UNVERIFIED — secondary source)", "Other product detail UNVERIFIED"]],
  ] as Array<[string, string, string, string[]]>).map(([key, label, payout, quals]): SofiLane => ({
    key, label: `Loans — ${label}`, currency: "cash",
    referrerPayout: payout, friendPayout: payout,
    clock: "Apply via loan-specific link, fund within 120 days of clicking; loan active + in good standing 90 days after disbursement; payout within 30 calendar days after the 90-day period. Both parties need Checking & Savings/Money by funding deadline.",
    qualification: [...quals, "Vermont residents excluded", "Co-borrowers/co-signers don't qualify", "SoFi employees/affiliates ineligible", "Suitability first — only for someone who already needs/wants that loan; never push debt for a bonus"],
    clawback: "Loan paid off/defaulted inside 90 days = no bonus; post-payout clawback per SoFi terms, window UNVERIFIED.",
    linkStatus: key === "medical_student_refi" ? "on_file" : "missing_info_only",
    pipeline: { key: `sofi_${key}`, label: `SoFi ${label}`, kind: "sub", stages: sofiStages([
      s("application_started", "Application Started (120-day clock)", "Applied via loan-specific link", "Underwriting decision (SoFi's call; CRM records friend-reported status only)"),
      s("approved", "Approved", "Underwriting approved", "Funded/disbursed"),
      s("funded", "Funded/Disbursed (pre-closed)", "Loan disbursed within 120 days", "90-day good-standing hold", { kind: "pre_closed" }),
      s("good_standing_hold", "90-Day Good-Standing Hold", "Loan active + in good standing", "Payout ≤30d after hold"),
    ])} ,
  })),
];
PROGRAM_DEPTH["sofi-referrals"].pipelines = SOFI_LANES.map(l => l.pipeline);

export const SOFI_STACK_ORDER = ["coach", "banking", "invest", "crypto", "medical_student_refi", "student_refi", "personal_loan", "private_student_loan"];
export const SOFI_CONFLICTS = [
  "Coach + Banking both require friend's FIRST SoFi product — literal reading: one pays, not both. Never promise both.",
  "Banking minimum deposit: $10 official terms vs $50 older UI — advise $50, store both terms_minimum and advised_deposit.",
  "Coach = points, Crypto = SOFID, Invest friend = stock claw — never call them cash or blend ledgers.",
  "Invest invite link missing (info-only); loan links other than Medical not on file — never invent links.",
  "Amounts verified Nov 15, 2026; re-verify current terms + snapshot before quoting any amount.",
];

/** Banking tier math: Standard and Additional are separate payout lines. */
export function sofiBankingEstimate(input: { depositUsd: number; boosted?: boolean; fundingChannel?: string; holdMaintainedUsd?: number }) {
  const warnings: string[] = [];
  const channel = String(input.fundingChannel || "").toLowerCase();
  const ineligible = ["venmo", "paypal", "zelle", "cash_app", "cash app", "apple_cash", "apple cash", "fednow", "p2p"].includes(channel);
  if (ineligible) warnings.push("Funding channel is ineligible (P2P/FedNow) — no bonus. Friend must fund from own bank via eligible channel.");
  if (input.depositUsd < 10) warnings.push("Below $10 terms minimum deposit in 25-day window.");
  const standard = input.boosted ? 100 : 75;
  const tierBase = input.holdMaintainedUsd ?? input.depositUsd;
  const additional = tierBase >= 25000 ? 300 : tierBase >= 5000 ? 100 : 0;
  if (additional > 0) warnings.push("Additional pays separately, only after 90-day hold at/above tier minimum; dropping below $5,000 any time = no Additional.");
  warnings.push("Estimate only — SoFi terms govern; re-verify before quoting. Never promise Coach + Banking both pay.");
  return {
    eligible: !ineligible && input.depositUsd >= 10,
    lines: [
      { key: "banking_standard", label: "Banking Standard (referrer)", amountUsd: ineligible ? 0 : standard, currency: "cash", timing: "≤7bd after validation, ≤74d after qualifying activities" },
      { key: "banking_additional", label: "Banking Additional (referrer)", amountUsd: ineligible ? 0 : additional, currency: "cash", timing: "After 90-day hold; separate payment" },
    ],
    totalReferrerUsd: ineligible ? 0 : standard + additional,
    warnings,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────────
export function depthForProgram(slug: string): ProgramDepth | null {
  return PROGRAM_DEPTH[slug] || null;
}
export function mainPipeline(depth: ProgramDepth): SubPipeline {
  return depth.pipelines.find(p => p.kind === "main") || depth.pipelines[0];
}
/** Board stages: main pipeline; a program with no main pipeline (SoFi's
 *  8 lanes) boards on the union of lane stages so no lane is hidden. */
export function boardStages(depth: ProgramDepth): StageDef[] {
  if (depth.pipelines.some(p => p.kind === "main")) return mainPipeline(depth).stages;
  const seen = new Set<string>(); const out: StageDef[] = [];
  for (const pipeline of depth.pipelines)
    for (const st of pipeline.stages)
      if (!seen.has(st.key)) { seen.add(st.key); out.push(st); }
  return out;
}
export function allStageKeys(depth: ProgramDepth): string[] {
  return [...new Set(depth.pipelines.flatMap(p => p.stages.map(st => st.key)))];
}
export function findStage(depth: ProgramDepth, stageKey: string): { pipeline: SubPipeline; stage: StageDef } | null {
  for (const pipeline of depth.pipelines) {
    const stage = pipeline.stages.find(st => st.key === stageKey);
    if (stage) return { pipeline, stage };
  }
  return null;
}
/** Map a legacy stage/status value onto this program's main-pipeline stage. */
export function mapLegacyStage(depth: ProgramDepth, raw: string | null | undefined): string | null {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return null;
  if (boardStages(depth).some(st => st.key === v)) return v;
  return depth.legacyStageMap[v] || null;
}

export type StageEvidence = {
  documents?: string[]; approvals?: string[];
  deadReason?: string; paymentEvidence?: string;
};
/**
 * Gate check for entering a stage. Document gates and approval gates block
 * advance; dead/lost requires a reason; closed_paid requires payment
 * evidence (closed = paid, never signed/booked/funded alone).
 */
export function validateStageAdvance(slug: string, toStage: string, evidence: StageEvidence = {}):
  { ok: boolean; blockers: string[]; stage: StageDef | null } {
  const depth = depthForProgram(slug);
  if (!depth) return { ok: false, blockers: [`Unknown program "${slug}"`], stage: null };
  const found = findStage(depth, toStage);
  if (!found) return { ok: false, blockers: [`Stage "${toStage}" is not in program ${slug}`], stage: null };
  const { stage } = found;
  const blockers: string[] = [];
  const docs = new Set(evidence.documents || []);
  const approvals = new Set(evidence.approvals || []);
  for (const key of stage.requiresDocuments || []) {
    if (!docs.has(key)) {
      const doc = depth.documents.find(d => d.key === key);
      blockers.push(`Document required before ${stage.label}: ${doc?.label || key}`);
    }
  }
  for (const key of stage.requiresApprovals || []) {
    if (!approvals.has(key)) {
      const gate = depth.approvals.find(a => a.key === key);
      blockers.push(`Approval required before ${stage.label}: ${gate?.label || key} (${gate?.approver || "approver TBD"})`);
    }
  }
  if (stage.kind === "terminal" && stage.key === "dead" && !String(evidence.deadReason || "").trim())
    blockers.push("Dead/lost requires a reason code");
  if (stage.kind === "closed_paid" && !String(evidence.paymentEvidence || "").trim())
    blockers.push(`Closed = paid: payment evidence required (${depth.money.closedPaidEvent})`);
  return { ok: blockers.length === 0, blockers, stage };
}

/** Truthful per-stage counts: mapped counts + explicit unmapped bucket. */
export function countByProgramStage(slug: string, rawStages: Array<string | null | undefined>) {
  const depth = depthForProgram(slug);
  const counts: Record<string, number> = {};
  const unmapped: Record<string, number> = {};
  if (!depth) return { counts, unmapped, total: rawStages.length };
  for (const st of boardStages(depth)) counts[st.key] = 0;
  for (const raw of rawStages) {
    const mapped = mapLegacyStage(depth, raw);
    if (mapped && mapped in counts) counts[mapped]++;
    else {
      const key = String(raw || "(none)").trim().toLowerCase() || "(none)";
      unmapped[key] = (unmapped[key] || 0) + 1;
    }
  }
  return { counts, unmapped, total: rawStages.length };
}

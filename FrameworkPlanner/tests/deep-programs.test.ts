import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { SEED_PROGRAMS, moduleEnabledForProgram, programNavVisible, seedProgram } from "../shared/programs";
import {
  PROGRAM_DEPTH, SOFI_LANES, countByProgramStage, depthForProgram, mainPipeline,
  sofiBankingEstimate, validateStageAdvance,
} from "../shared/program-depth";
import { buildPlaybookMarkdown, buildTrainingSheetMarkdown } from "../shared/program-playbooks";
import {
  INVENTORY_FLAGGED_UNVERIFIED, INVENTORY_ITEMS, inventorySummary, repairQuote,
  retailPrice, searchInventory,
} from "../shared/inventory";

const NINE = ["wholesaling", "working-pros", "solar", "sofi-referrals", "tech-devices",
  "merchant-world", "wear-goods", "home-build", "digital-services"];

describe("deep programs (Dec 16, 2026 spec build)", () => {
  it("seeds nine programs; Merchant World and Wear & Goods are split", () => {
    expect(SEED_PROGRAMS.map(p => p.slug)).toEqual(NINE);
    expect(seedProgram("merchant-world")!.name).toBe("Merchant World");
    expect(seedProgram("wear-goods")!.name).toBe("Wear & Goods");
    expect(Object.keys(PROGRAM_DEPTH).sort()).toEqual([...NINE].sort());
  });

  it("every program has pipelines, dispositions, documents, approvals, intake, dashboard, money", () => {
    for (const slug of NINE) {
      const d = depthForProgram(slug)!;
      expect(d.pipelines.length, slug).toBeGreaterThan(0);
      expect(d.dispositions.length, slug).toBeGreaterThan(3);
      expect(d.documents.length, slug).toBeGreaterThan(1);
      expect(d.approvals.length, slug).toBeGreaterThan(0);
      expect(d.intake.requiredFields.length, slug).toBeGreaterThan(0);
      expect(d.intake.dedupeKey.length, slug).toBeGreaterThan(3);
      expect(d.dashboardWidgets.length, slug).toBeGreaterThan(2);
      expect(d.money.preClosedGate.length, slug).toBeGreaterThan(5);
      expect(d.money.closedPaidEvent.length, slug).toBeGreaterThan(5);
      expect(d.money.ledgers.length, slug).toBeGreaterThan(0);
      // closed = paid stage exists; dead requires reason via gate check
      const stages = d.pipelines.flatMap(p => p.stages);
      expect(stages.some(st => st.kind === "closed_paid"), slug).toBe(true);
      expect(stages.some(st => st.kind === "pre_closed"), slug).toBe(true);
      for (const st of stages) {
        expect(st.entry.length, `${slug}:${st.key}`).toBeGreaterThan(3);
        expect(st.exitGate.length, `${slug}:${st.key}`).toBeGreaterThan(3);
      }
      // seed pipelineStages derive from depth main pipeline
      expect(seedProgram(slug)!.pipelineStages).toEqual(mainPipeline(d).stages.map(st => st.key));
      expect(seedProgram(slug)!.depth).toBeTruthy();
    }
  });

  it("partner/fulfillment/sub pipelines exist where spec requires them", () => {
    const kinds = (slug: string) => depthForProgram(slug)!.pipelines.map(p => p.kind);
    expect(kinds("wholesaling")).toContain("partner"); // cash buyers
    expect(kinds("working-pros")).toContain("partner"); // pro onboarding
    expect(kinds("solar")).toContain("fulfillment"); // survey -> PTO
    expect(kinds("tech-devices")).toContain("sub"); // dropship
    expect(kinds("merchant-world")).toContain("partner");
    expect(kinds("wear-goods")).toContain("partner");
    expect(kinds("home-build")).toContain("partner");
    expect(depthForProgram("home-build")!.pipelines.map(p => p.key)).toContain("development");
    // wear & goods authentication is a hard stage
    const wearStages = mainPipeline(depthForProgram("wear-goods")!).stages.map(st => st.key);
    expect(wearStages).toContain("authentication");
    // solar fulfillment ends at PTO, sales closed is commission paid
    const solar = depthForProgram("solar")!;
    expect(solar.pipelines.find(p => p.kind === "fulfillment")!.stages.map(st => st.key)).toContain("pto");
  });

  it("document/approval gates block stage advance; closed needs payment evidence", () => {
    // wholesaling under contract needs PSA + EMD receipt
    let gate = validateStageAdvance("wholesaling", "under_contract", {});
    expect(gate.ok).toBe(false);
    expect(gate.blockers.join(" ")).toContain("PSA");
    gate = validateStageAdvance("wholesaling", "under_contract", { documents: ["psa", "emd_receipt_wholesaler"] });
    expect(gate.ok).toBe(true);
    // investor approval: buy-box + MAO + POF + EMD
    gate = validateStageAdvance("wholesaling", "pre_closed", { documents: ["assignment_agreement"] });
    expect(gate.ok).toBe(false);
    expect(gate.blockers.join(" ")).toContain("Investor");
    const investor = depthForProgram("wholesaling")!.approvals.find(a => a.key === "investor_approval")!;
    expect(investor.checks.join(" ")).toContain("ARV × 70%");
    expect(investor.checks.join(" ")).toContain("Proof of funds");
    expect(investor.checks.join(" ")).toContain("EMD");
    // closed = paid everywhere
    for (const slug of NINE) {
      expect(validateStageAdvance(slug, "closed_paid", {}).ok, slug).toBe(false);
      const d = depthForProgram(slug)!;
      expect(validateStageAdvance(slug, "closed_paid", { paymentEvidence: "paid 2026-12-16",
        documents: d.documents.map(x => x.key), approvals: d.approvals.map(x => x.key) }).ok, slug).toBe(true);
      expect(validateStageAdvance(slug, "dead", {}).ok, slug).toBe(false);
      expect(validateStageAdvance(slug, "dead", { deadReason: "price" }).ok, slug).toBe(true);
    }
    // tech: nothing opened before customer approves quote
    expect(validateStageAdvance("tech-devices", "approved_deposit", {}).ok).toBe(false);
    expect(validateStageAdvance("tech-devices", "approved_deposit",
      { documents: ["repair_authorization"], approvals: ["customer_quote_approval"] }).ok).toBe(true);
    // digital: agreement + SOW before deposit stage entry path
    expect(validateStageAdvance("digital-services", "agreement_signed", {}).ok).toBe(false);
    expect(seedProgram("digital-services")!.offer).toContain("$50 deposit / $250");
  });

  it("module matrix matches spec section 10 and is enforced in nav", () => {
    const on = (slug: string, m: any, tier: any = "internal") =>
      moduleEnabledForProgram(seedProgram(slug)!, tier, m);
    // dialer
    for (const s of ["wholesaling", "working-pros", "solar", "home-build"]) expect(on(s, "dialer"), s).toBe(true);
    for (const s of ["sofi-referrals", "tech-devices", "merchant-world", "wear-goods", "digital-services"]) expect(on(s, "dialer"), s).toBe(false);
    // field capture only where physical presence is the job
    for (const s of ["wholesaling", "solar", "home-build"]) expect(on(s, "field_capture"), s).toBe(true);
    for (const s of ["working-pros", "sofi-referrals", "tech-devices", "merchant-world", "wear-goods", "digital-services"]) expect(on(s, "field_capture"), s).toBe(false);
    // listings / assets / campaigns / inventory
    for (const s of ["wholesaling", "tech-devices", "merchant-world", "wear-goods"]) expect(on(s, "listings"), s).toBe(true);
    expect(on("sofi-referrals", "assets")).toBe(false);
    expect(on("wholesaling", "campaigns")).toBe(true);
    expect(on("merchant-world", "campaigns")).toBe(true);
    expect(on("sofi-referrals", "campaigns")).toBe(false);
    expect(on("tech-devices", "inventory")).toBe(true);
    for (const s of NINE.filter(x => x !== "tech-devices")) expect(on(s, "inventory"), s).toBe(false);
    for (const s of NINE) {
      expect(on(s, "payments"), s).toBe(false); // Phase E placeholder
      expect(on(s, "calculator"), s).toBe(true);
      expect(on(s, "documents"), s).toBe(true);
      expect(on(s, "enrichment"), s).toBe(true);
    }
    // external tier loses dialer even where program enables it
    expect(on("wholesaling", "dialer", "external")).toBe(false);
    // nav visibility follows matrix
    expect(programNavVisible(seedProgram("tech-devices")!, "internal", "/inventory")).toBe(true);
    expect(programNavVisible(seedProgram("solar")!, "internal", "/inventory")).toBe(false);
    expect(programNavVisible(seedProgram("sofi-referrals")!, "internal", "/campaigns")).toBe(false);
    expect(programNavVisible(seedProgram("wholesaling")!, "internal", "/campaigns")).toBe(true);
  });

  it("SoFi: 8 sub-pipelines, split Banking tiers, separate currencies, clawback", () => {
    expect(SOFI_LANES.map(l => l.key)).toEqual([
      "banking", "coach", "invest", "crypto",
      "medical_student_refi", "student_refi", "personal_loan", "private_student_loan"]);
    expect(depthForProgram("sofi-referrals")!.pipelines).toHaveLength(8);
    const byKey = Object.fromEntries(SOFI_LANES.map(l => [l.key, l]));
    expect(byKey.coach.currency).toBe("points");
    expect(byKey.crypto.currency).toBe("SOFID");
    expect(byKey.invest.linkStatus).toBe("missing_info_only");
    expect(byKey.banking.referrerPayout).toContain("$75");
    expect(byKey.banking.referrerPayout).toContain("$300");
    expect(byKey.medical_student_refi.referrerPayout).toContain("$1,000");
    expect(byKey.student_refi.referrerPayout).toContain("$500");
    for (const lane of SOFI_LANES) {
      expect(lane.clock.length).toBeGreaterThan(10);
      expect(lane.clawback.length).toBeGreaterThan(10);
      expect(lane.pipeline.stages.map(st => st.key)).toContain("clawed_back");
    }
    // Banking estimate: Standard + Additional separate lines, P2P ineligible
    const est = sofiBankingEstimate({ depositUsd: 25000, fundingChannel: "ach" });
    expect(est.lines.map(l => l.amountUsd)).toEqual([75, 300]);
    expect(est.totalReferrerUsd).toBe(375);
    expect(sofiBankingEstimate({ depositUsd: 5000 }).totalReferrerUsd).toBe(175);
    expect(sofiBankingEstimate({ depositUsd: 50 }).totalReferrerUsd).toBe(75);
    expect(sofiBankingEstimate({ depositUsd: 25000, boosted: true }).totalReferrerUsd).toBe(400);
    const p2p = sofiBankingEstimate({ depositUsd: 25000, fundingChannel: "zelle" });
    expect(p2p.eligible).toBe(false);
    expect(p2p.totalReferrerUsd).toBe(0);
    // product_interest options expanded to 8 lanes
    const cf = seedProgram("sofi-referrals")!.customFields.find(f => f.key === "product_interest")!;
    expect(cf.options).toHaveLength(8);
  });

  it("truthful stage counts map legacy values and expose unmapped", () => {
    const r = countByProgramStage("wholesaling", ["lead", "in_disposition", "sold", "closed", "bogus", null]);
    expect(r.counts.lead).toBe(1);
    expect(r.counts.disposition).toBe(1);
    expect(r.counts.closed_paid).toBe(2);
    expect(r.unmapped.bogus).toBe(1);
    expect(r.total).toBe(6);
    const solar = countByProgramStage("solar", ["door_lead", "contract_signed", "closed"]);
    expect(solar.counts.door_lead).toBe(1);
    expect(solar.counts.closed_paid).toBe(1);
  });

  it("playbook + training sheet per program from config", () => {
    for (const slug of NINE) {
      const program = seedProgram(slug)!;
      const md = buildPlaybookMarkdown(program as any, depthForProgram(slug)!);
      for (const section of ["## 1. Program identity", "## 2. Pipeline", "## 4. Dispositions",
        "## 5. Documents", "## 6. Approval gates", "## 7. Money flow", "## 8. Intake rules",
        "## 9. Dashboard", "## 10. Metrics"])
        expect(md, `${slug} ${section}`).toContain(section);
      expect(md).toContain("Closed = paid");
      const sheet = buildTrainingSheetMarkdown(program as any, depthForProgram(slug)!);
      expect(sheet).toContain("Training Sheet");
      expect(sheet).toContain("Pre-closed gate");
    }
    const sofi = buildPlaybookMarkdown(seedProgram("sofi-referrals") as any, depthForProgram("sofi-referrals")!);
    expect(sofi).toContain("Never promise both");
    expect(sofi).toContain("MISSING");
  });

  it("server wires pipeline counts, gates, playbooks, inventory, intake; admin 403 intact", () => {
    const routes = readFileSync(new URL("../server/routes.ts", import.meta.url), "utf8");
    for (const frag of [
      'app.get("/api/programs/:slug/pipeline"',
      'app.get("/api/programs/pipeline-summary"',
      'app.post("/api/programs/:slug/stage-check"',
      'app.get("/api/programs/sofi/lanes"',
      'app.get("/api/docs/playbooks"',
      'app.get("/api/docs/playbooks/:slug"',
      'app.get("/api/inventory"',
      'app.post("/api/inventory/repair-quote"',
      'app.patch("/api/inventory/markup"',
      'app.post("/api/intake/leads"',
      "STAGE_GATE_BLOCKED",
      "requireProgramModule(req, res, user, \"campaigns\")",
      "requireProgramModule(req, res, user, \"inventory\", \"tech-devices\")",
    ]) expect(routes).toContain(frag);
    // markup + program building stay admin/super-admin only (403)
    expect(routes).toContain('app.patch("/api/inventory/markup", async (req, res) => {\n    try { const ctx = await requireProgramBuilder(req, res)');
    expect(routes).toContain("res.status(403).json({ message: PROGRAM_BUILD_FORBIDDEN })");
    // intake dedupe + never auto-contacts
    expect(routes).toContain('"intake:" + programSlug');
    expect(routes).toContain("autoContacted: false");
  });

  it("client: inventory page, dashboard panel, docs playbook, board columns, 390px guards", () => {
    const inv = readFileSync(new URL("../client/src/pages/inventory.tsx", import.meta.url), "utf8");
    expect(inv).toContain("UNVERIFIED");
    expect(inv).toContain("owner-set");
    expect(inv).toContain("min-h-11");
    expect(inv).not.toContain("inventory-seed"); // seed stays server-side, page uses API
    const panel = readFileSync(new URL("../client/src/components/dashboard/ProgramPipelinePanel.tsx", import.meta.url), "utf8");
    expect(panel).toContain("pipeline-summary");
    expect(panel).toContain("flex-wrap");
    const docs = readFileSync(new URL("../client/src/pages/docs.tsx", import.meta.url), "utf8");
    expect(docs).toContain("/api/docs/playbooks");
    expect(docs).toContain("Training sheet");
    const board = readFileSync(new URL("../client/src/pages/properties.tsx", import.meta.url), "utf8");
    expect(board).toContain("mainPipeline(depth).stages");
    const programs = readFileSync(new URL("../client/src/pages/programs.tsx", import.meta.url), "utf8");
    expect(programs).toContain("minmax(min(260px,100%),1fr)");
    expect(programs).toContain("clamp(16px,4vw,32px)");
    const sidebar = readFileSync(new URL("../client/src/components/layout/Sidebar.tsx", import.meta.url), "utf8");
    expect(sidebar).toContain('href: "/inventory"');
  });

  it("parked migration 0118 exists and nothing new auto-applies", () => {
    const mig = readFileSync(new URL("../migrations/parked-2026-12-15/0118_deep_programs_inventory.sql", import.meta.url), "utf8");
    expect(mig).toContain("PARKED");
    expect(mig).toContain("inventory_items");
    expect(mig).toContain("program_slug");
  });
});

describe("Tech & Devices inventory (Logical Wireless)", () => {
  it("seeds only verified public prices with source+date; UNVERIFIED flagged", () => {
    expect(INVENTORY_ITEMS.length).toBe(255);
    expect(new Set(INVENTORY_ITEMS.map(i => i.sku)).size).toBe(255);
    for (const item of INVENTORY_ITEMS) {
      expect(item.sourceUrl).toMatch(/^https:\/\//);
      expect(item.dateChecked).toBe("2026-12-15");
      expect(item.costLowUsd).toBeGreaterThan(0);
      expect(item.costHighUsd).toBeGreaterThanOrEqual(item.costLowUsd);
      expect(item.stockState).toBe("dropship_supplier");
      expect(item.quantityHeld).toBe(0);
      expect(item.retailMarkupPercent).toBeNull(); // owner sets markup
      expect(item.accountCostVerified).toBe(false);
      if (item.category === "screen") {
        expect(item.priceType).toBe("screen_replacement_service_comp");
        expect(item.partCostVerified).toBe(false);
      } else {
        expect(item.priceType).toBe("public_listed_price");
      }
    }
    expect(INVENTORY_FLAGGED_UNVERIFIED).toHaveLength(6);
    expect(INVENTORY_FLAGGED_UNVERIFIED.map(f => f.item).join(" ")).toContain("bare part");
    const summary = inventorySummary();
    expect(summary.publicListedPrices).toBe(102);
    expect(summary.screenServiceCompPrices).toBe(153);
    expect(summary.ownerSuppliedNeeded.join(" ")).toContain("screen/display part cost by model");
    // spot-check corroborated public ranges
    const iphone13mini = INVENTORY_ITEMS.find(i => i.model === "iPhone 13 Mini")!;
    expect([iphone13mini.costLowUsd, iphone13mini.costHighUsd]).toEqual([199.99, 329.99]);
  });

  it("retail exists only after owner markup; repair quote never invents part cost", () => {
    const item = INVENTORY_ITEMS.find(i => i.category === "device")!;
    expect(retailPrice(item, null)).toBeNull();
    const retail = retailPrice(item, 20)!;
    expect(retail.retailLowUsd).toBeCloseTo(item.costLowUsd * 1.2, 2);
    const incomplete = repairQuote({ model: "iPhone 13", laborHours: 1 });
    expect(incomplete.ok && incomplete.complete).toBe(false);
    if (incomplete.ok) {
      expect(incomplete.laborUsd).toBe(45);
      expect(incomplete.totalUsd).toBeNull();
      expect(incomplete.warning).toContain("owner-supplied");
    }
    const complete = repairQuote({ model: "iPhone 13", laborHours: 1.5, partCostUsd: 80 });
    expect(complete.ok && complete.totalUsd).toBe(147.5);
    expect(searchInventory({ category: "screen" }).total).toBe(153);
    expect(searchInventory({ q: "iphone 13 mini" }).total).toBeGreaterThan(0);
  });
});

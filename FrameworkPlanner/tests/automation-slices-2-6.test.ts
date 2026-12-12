import { describe, it, expect } from "vitest";
import { computeMao, opportunityFinancialPatch, pipelineValue } from "../server/services/deals/deal-math.js";
import { buildMergeData } from "../server/services/contracts/contract-service.js";
import { mergeTemplate, contractPreviewText, UnresolvedMergeFieldsError } from "../server/services/esign/merge.js";
import { dedupeFollowUpsDryRun, truthfulCounts, searchOpportunities, followUpForStageChange } from "../server/services/queue/daily-queue.js";
import { makeProposal, applyVerifiedProposals, missingEnrichmentFields } from "../server/services/enrichment/enrichment.js";
import { queueMailer, mailerSteps, nextMailerStatus, normalizeDistressTags, fieldCaptureDuplicate } from "../server/services/mailer/mailer.js";
import { tenantConfig, featureEnabledForTenant } from "../shared/tenant.js";
import { readinessLabel } from "../server/services/telecom/provider-readiness.js";

describe("Slice 2 deal math + merge", () => {
  it("MAO = ARV*0.7 - repairs - fee; unknown -> null", () => {
    expect(computeMao(217500, 72500, 10000)).toBe(69750);
    expect(computeMao(null, 100, 10000)).toBeNull();
    expect(computeMao(200000, null, 10000)).toBeNull();
  });
  it("fee defaults $10k, MAO persisted, pipeline sums MAO excl TEST", () => {
    const p = opportunityFinancialPatch({ arv: "200000", repairCost: "60000" });
    expect(p.assignmentFee).toBe("10000"); expect(p.mao).toBe("70000");
    expect(pipelineValue([{ mao: "70000", stage: "lead" }, { mao: "999", address: "123 Test St" }])).toBe(70000);
  });
  it("merge: fee from opportunity, earnest never invented, parties correct", () => {
    const d = buildMergeData({ property: { address: "1022 S Lee Ave", ownerName: "Koi Kim N", ownerMailingAddress: "221 College Park Dr, Daytona Beach, FL", arv: 217500, assignmentFee: 10000, mao: 80000 },
      buyer: { name: "End Buyer" }, company: { name: "Ocean Luxe Estate LLC" } });
    expect(d.contract.assignmentFee).toBe("$10,000.00");
    expect(d.contract.earnestMoney).toBe(""); // not 1% of ARV
    expect(d.contract.closingDate).toBe("");
    expect(d.assignor.name).toBe("Ocean Luxe Estate LLC");
    expect(d.assignee.name).toBe("End Buyer");
    expect(d.seller.name).toBe("Koi Kim N");
  });
  it("unknown placeholders fail loudly; preview strips HTML", () => {
    expect(() => mergeTemplate("Hi {{seller.name}} {{nope.field}}", { seller: { name: "Kim" } })).toThrow(UnresolvedMergeFieldsError);
    expect(contractPreviewText("<p>Hi <b>Kim</b></p>", {})).toBe("Hi Kim");
  });
});
describe("Slice 3 queue/counts/search", () => {
  it("dedupe dry-run groups duplicate follow-ups, deletes nothing", () => {
    const r = dedupeFollowUpsDryRun([
      { id: 1, title: "Initial follow-up", relatedEntityType: "lead", relatedEntityId: 9 },
      { id: 2, title: "New lead follow-up", relatedEntityType: "lead", relatedEntityId: 9 },
      { id: 3, title: "Call seller", relatedEntityType: "lead", relatedEntityId: 9 }]);
    expect(r.dryRun).toBe(true); expect(r.duplicateCount).toBe(1); expect(r.groups[0].keepId).toBe(1);
  });
  it("counts agree from one source, TEST excluded, today bucket real", () => {
    const now = new Date(); const today = new Date(now); today.setHours(10,0,0,0);
    const c = truthfulCounts({ opportunities: [{ stage: "lead" }, { stage: "lead", address: "123 Test St" }],
      tasks: [{ id: 1, title: "Follow-up", dueAt: today }, { id: 2, title: "TEST task", dueAt: today }] }, now);
    expect(c.opportunitiesTotal).toBe(1); expect(c.tasksToday).toBe(1); expect(c.testExcluded.tasks).toBe(1);
  });
  it("search finds 1022 S Lee and O-57", () => {
    const opps = [{ id: 57, address: "1022 S Lee Ave", city: "Orlando" }, { id: 3, address: "119 Jones St" }];
    expect(searchOpportunities(opps, "1022 S Lee")).toHaveLength(1);
    expect(searchOpportunities(opps, "O-57")).toHaveLength(1);
  });
  it("stage change follow-up is dated", () => { expect(followUpForStageChange("negotiating")?.dueAt).toBeInstanceOf(Date); });
});
describe("Slice 4 AI enrichment", () => {
  it("proposals need evidence; only verified apply, AI-labelled", () => {
    expect(() => makeProposal({ field: "ownerMailingAddress", value: "x", source: "", confidence: .9, proposedBy: "ai_assistant" })).toThrow();
    const p = makeProposal({ field: "ownerMailingAddress", value: "221 College Park Dr, Daytona Beach, FL 32114", source: "OCPA parcel 292235678003060", confidence: .95, proposedBy: "ai_assistant" });
    expect(applyVerifiedProposals({}, [p])).toEqual({}); // proposed != applied
    const patch = applyVerifiedProposals({}, [{ ...p, status: "verified" }]);
    expect(patch.ownerMailingAddress).toContain("Daytona");
    expect(patch.enrichmentProvenance.ownerMailingAddress.label).toContain("AI-sourced");
    expect(missingEnrichmentFields({ ownerMailingAddress: "x" })).toContain("lastSaleDate");
  });
});
describe("Slice 5 mailer + field", () => {
  it("queues manual-only, +21/+45, stop rules, approximate refused", () => {
    const q = queueMailer({ opportunityId: 57, mailingAddress: "221 College Park Dr, Daytona Beach, FL", propertyAddress: "1022 S Lee Ave", offerPrice: 80000 });
    expect(q.manualSendOnly).toBe(true); expect(mailerSteps().map(s=>s.offsetDays)).toEqual([0,21,45]);
    expect(nextMailerStatus("sent", "replied")).toBe("replied");
    expect(() => queueMailer({ mailingAddress: "x", propertyAddress: "APPROXIMATE S Lee Ave" })).toThrow();
    expect(normalizeDistressTags(["Boarded","roof damage","bogus"])).toEqual(["boarded","roof_damage"]);
    expect(fieldCaptureDuplicate({ address: "746 W Livingston St" }, [{ id: 141, address: "746 W Livingston St" }])?.id).toBe(141);
  });
});
describe("Slice 6 + tenant", () => {
  it("Ready only when configured+reachable+no blocker+flag", () => {
    expect(readinessLabel({ configured: true, reachable: false })).toBe("Issues");
    expect(readinessLabel({ configured: true, reachable: true })).toBe("Ready");
    expect(readinessLabel({ configured: true, reachable: true }, false)).toBe("Disabled");
  });
  it("internal free/full, external $50 subset, white label config", () => {
    expect(tenantConfig().monthlyPriceUsd).toBe(0);
    const ext = tenantConfig({ tier: "external", branding: { whiteLabel: true, productName: "Acme CRM" } });
    expect(ext.monthlyPriceUsd).toBe(50); expect(ext.branding.productName).toBe("Acme CRM");
    expect(featureEnabledForTenant(ext, "mailer")).toBe(true);
    expect(featureEnabledForTenant(ext, "dialer")).toBe(false);
    expect(ext.aiAssistantIncluded).toBe(true);
  });
});

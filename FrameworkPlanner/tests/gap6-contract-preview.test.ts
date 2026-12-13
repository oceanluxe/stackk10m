import { describe, it, expect } from "vitest";
import {
  contractPreviewText, mergeTemplate, unresolvedMergeFields, UnresolvedMergeFieldsError,
} from "../shared/contract-merge.js";
// Server re-export must stay identical (routes/contract-service import it).
import { contractPreviewText as serverPreview } from "../server/services/esign/merge.js";

describe("Gap 6 contract preview", () => {
  it("preview strips raw HTML, decodes entities, merges values", () => {
    const html = "<div><p>Buyer: <b>{{buyer.name}}</b> &amp; Seller: {{seller.name}}</p><p>Price {{contract.purchasePrice}}</p></div>";
    const text = contractPreviewText(html, {
      buyer: { name: "Benjamin Jelleh" }, seller: { name: "Kim Koi" },
      contract: { purchasePrice: "$80,000" },
    });
    expect(text).toContain("Buyer: Benjamin Jelleh & Seller: Kim Koi");
    expect(text).toContain("Price $80,000");
    expect(text).not.toMatch(/<[^>]+>/);
    expect(text).not.toContain("{{");
    expect(serverPreview).toBe(contractPreviewText);
  });
  it("missing fields: preview blanks them, unresolved list names them (no [BRACKET])", () => {
    const tpl = "<p>{{buyerName}} pays {{contract.assignmentFee}} by {{contract.closingDate}}</p>";
    const data = { buyerName: "Benjamin Jelleh", contract: { assignmentFee: "", closingDate: "" } };
    const text = contractPreviewText(tpl, data);
    expect(text).not.toMatch(/\[[A-Z]/);
    expect(unresolvedMergeFields(tpl, data)).toEqual(["contract.assignmentFee", "contract.closingDate"]);
  });
  it("strict merge throws typed error carrying the field list", () => {
    try {
      mergeTemplate("Fee {{contract.assignmentFee}}", { contract: {} });
      expect.unreachable();
    } catch (e: any) {
      expect(e).toBeInstanceOf(UnresolvedMergeFieldsError);
      expect(e.fields).toEqual(["contract.assignmentFee"]);
    }
  });
  it("escaped entities are not treated as tags", () => {
    expect(contractPreviewText("<p>1 &lt; 2 &amp; 3 &gt; 2</p>", {})).toBe("1 < 2 & 3 > 2");
  });
});

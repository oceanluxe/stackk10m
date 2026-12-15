// Slice 4 / AI enrichment foundation. The AI assistant researches FREE public
// sources and PROPOSES values with evidence; a human verifies before they are
// applied. No scrapers, no paid APIs, no invented data in this module.
export const ENRICHABLE_FIELDS = ["ownerName","ownerMailingAddress","ownerMailingCity","ownerMailingState","ownerMailingZip","lastSaleDate","lastSalePrice","ownerType","occupancy"] as const;
export type EnrichableField = typeof ENRICHABLE_FIELDS[number];
export type EnrichmentProposal = {
  field: EnrichableField; value: string; source: string; sourceUrl?: string|null;
  retrievedAt: string; confidence: number; // 0..1
  status: "proposed"|"verified"|"rejected"; proposedBy: "ai_assistant"|"human";
};
export function validateProposal(p: Partial<EnrichmentProposal>): string[] {
  const e:string[]=[];
  if(!ENRICHABLE_FIELDS.includes(p.field as any)) e.push(`field not enrichable: ${p.field}`);
  if(!String(p.value||"").trim()) e.push("value required — unknown stays no-data");
  if(!String(p.source||"").trim()) e.push("source required (evidence-backed only)");
  if(p.confidence===undefined||!Number.isFinite(p.confidence)||p.confidence<0||p.confidence>1) e.push("confidence must be 0..1");
  if(p.field==="lastSaleDate" && Number.isNaN(Date.parse(String(p.value)))) e.push("lastSaleDate must be a date");
  return e;
}
export function makeProposal(p: Omit<EnrichmentProposal,"status"|"retrievedAt"> & {retrievedAt?:string}): EnrichmentProposal {
  const proposal={...p,status:"proposed" as const,retrievedAt:p.retrievedAt||new Date().toISOString()};
  const errors=validateProposal(proposal); if(errors.length) throw new Error(errors.join("; "));
  return proposal;
}
/** Apply ONLY human-verified proposals. Returns patch + provenance to persist. */
export function applyVerifiedProposals(record:Record<string,any>, proposals:EnrichmentProposal[]){
  const patch:Record<string,any>={}; const provenance:Record<string,any>={...(record.enrichmentProvenance||{})};
  for(const p of proposals){
    if(p.status!=="verified") continue;
    const errors=validateProposal(p); if(errors.length) throw new Error(errors.join("; "));
    patch[p.field]=p.field==="lastSalePrice"?String(p.value):p.value;
    provenance[p.field]={source:p.source,sourceUrl:p.sourceUrl??null,retrievedAt:p.retrievedAt,confidence:p.confidence,aiSourced:p.proposedBy==="ai_assistant",label:p.proposedBy==="ai_assistant"?`AI-sourced · ${p.source}`:p.source};
  }
  if(Object.keys(patch).length) patch.enrichmentProvenance=provenance;
  return patch; // caller persists via storage update -> RELAS rescores in same write
}
export function missingEnrichmentFields(record:Record<string,any>): EnrichableField[] {
  return ENRICHABLE_FIELDS.filter(f=>record[f]===null||record[f]===undefined||String(record[f]).trim()==="");
}

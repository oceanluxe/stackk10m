// Slice 3: daily queue, dedupe dry-run, truthful counts, opportunity search.
import { isTestRecord } from "../deals/deal-math.js";
export type QueueTask = { id:number; title?:string|null; status?:string|null; dueAt?:string|Date|null; relatedEntityType?:string|null; relatedEntityId?:number|null; createdAt?:string|Date|null; completedAt?:string|Date|null; type?:string|null };
const normTitle = (t?:string|null) => String(t||"").trim().toLowerCase().replace(/\s+/g," ");
const FOLLOWUP = new Set(["initial follow-up","new lead follow-up","follow-up","follow up"]);
export function isFollowUpTitle(t?:string|null){ return FOLLOWUP.has(normTitle(t)); }
/** Dry-run only: groups duplicate open follow-ups per entity. Never deletes. */
export function dedupeFollowUpsDryRun(tasks: QueueTask[]) {
  const groups = new Map<string, QueueTask[]>();
  for (const t of tasks) {
    if (String(t.status||"open").toLowerCase()==="completed" || t.completedAt) continue;
    if (!isFollowUpTitle(t.title)) continue;
    const key = `${t.relatedEntityType||"none"}:${t.relatedEntityId??"none"}`;
    groups.set(key, [...(groups.get(key)||[]), t]);
  }
  const dupes = [...groups.entries()].filter(([,v])=>v.length>1).map(([key,v])=>{
    const sorted=[...v].sort((a,b)=>new Date(a.createdAt||0).getTime()-new Date(b.createdAt||0).getTime()||a.id-b.id);
    return { key, keepId: sorted[0].id, duplicateIds: sorted.slice(1).map(t=>t.id), count: v.length };
  });
  return { dryRun:true, groups:dupes, duplicateCount:dupes.reduce((s,g)=>s+g.duplicateIds.length,0) };
}
export function followUpForStageChange(stage:string, now=new Date()): {title:string; dueAt:Date; type:string}|null {
  const days:Record<string,number>={lead:1,new:1,contacted:2,qualified:2,negotiating:1,negotiation:1,under_contract:3,under_review:2};
  const d=days[String(stage||"").toLowerCase()]; if(d===undefined) return null;
  const due=new Date(now); due.setDate(due.getDate()+d); due.setHours(9,0,0,0);
  return { title:"Follow-up", dueAt:due, type:"follow_up" };
}
export function rescheduleOnCompletion(task:QueueTask, now=new Date()){
  if(!isFollowUpTitle(task.title)) return null;
  const due=new Date(now); due.setDate(due.getDate()+7); due.setHours(9,0,0,0);
  return { title:"Follow-up", dueAt:due, type:"follow_up", relatedEntityType:task.relatedEntityType??null, relatedEntityId:task.relatedEntityId??null };
}
/** Single source of truth: derive every count from the same full arrays, TEST excluded.
 * Archived leads/contracts are excluded from totals (reported separately), matching
 * the list pages' default views. Opportunity stage falls back to the legacy status
 * vocabulary exactly as the pipeline board maps it, so board + dashboard agree. */
const STATUS_TO_STAGE: Record<string,string> = { active:"lead", negotiation:"negotiating", pending:"in_disposition", withdrawn:"dead" };
const STAGE_ALIASES: Record<string,string> = { disposition:"in_disposition", negotiation:"negotiating" };
export function opportunityStage(o:any): string {
  const stage = String(o?.stage||"").trim().toLowerCase();
  if (stage) return STAGE_ALIASES[stage] || stage;
  const status = String(o?.status||"").trim().toLowerCase();
  return STATUS_TO_STAGE[status] || status || "lead";
}
function byKey(rows:any[], key:(r:any)=>string): Record<string,number> {
  const out:Record<string,number>={};
  for (const r of rows) { const k=key(r)||"unknown"; out[k]=(out[k]||0)+1; }
  return out;
}
const lowerStatus = (r:any, dflt:string) => String(r?.status||dflt).trim().toLowerCase() || dflt;
export function truthfulCounts(input:{leads?:any[];opportunities?:any[];tasks?:QueueTask[];contracts?:any[];contractDocuments?:any[];campaigns?:any[]}, now=new Date()){
  const clean=(a:any[]|undefined)=> (a||[]).filter(r=>!isTestRecord(r));
  const allLeads=clean(input.leads), opps=clean(input.opportunities), allContracts=clean(input.contracts), campaigns=clean(input.campaigns);
  const contractDocuments=clean(input.contractDocuments);
  const leads=allLeads.filter(l=>!l.archivedAt), contracts=allContracts.filter(c=>!c.archivedAt);
  const tasks=clean(input.tasks||[]); const start=new Date(now); start.setHours(0,0,0,0);
  const end=new Date(start); end.setDate(end.getDate()+1); const week=new Date(start); week.setDate(week.getDate()+7);
  const terminal=new Set(["completed","canceled","cancelled"]);
  const open=tasks.filter(t=>!terminal.has(String(t.status||"open").toLowerCase()) && !(t as any).completedAt);
  const due=(t:QueueTask)=>t.dueAt?new Date(t.dueAt):null;
  const isFollowUp=(t:QueueTask)=>isFollowUpTitle(t.title)||String((t as any).type||"").toLowerCase()==="follow_up";
  const contractsByStatus=byKey(contracts,r=>lowerStatus(r,"pending"));
  const contractDocumentsByStatus=byKey(contractDocuments,r=>lowerStatus(r,"draft"));
  const sumKeys=(m:Record<string,number>,keys:string[])=>keys.reduce((s,k)=>s+(m[k]||0),0);
  return {
    leadsTotal:leads.length, leadsArchived:allLeads.length-leads.length,
    leadsNew:leads.filter(l=>lowerStatus(l,"new")==="new").length,
    leadsActive:leads.filter(l=>!["dead","voided","closed"].includes(lowerStatus(l,"new"))).length,
    leadsByStatus:byKey(leads,r=>lowerStatus(r,"new")),
    opportunitiesTotal:opps.length,
    opportunitiesByStage:byKey(opps,opportunityStage),
    opportunitiesByStatus:byKey(opps,r=>lowerStatus(r,"active")),
    contractsTotal:contracts.length, contractsArchived:allContracts.length-contracts.length,
    contractsByStatus,
    contractsSigned:sumKeys(contractsByStatus,["signed","executed"]),
    contractsPending:sumKeys(contractsByStatus,["sent","viewed","partially_signed"]),
    contractsCompleted:contractsByStatus.executed||0,
    contractDocumentsTotal:contractDocuments.length,
    contractDocumentsByStatus,
    contractDocumentsInFlight:sumKeys(contractDocumentsByStatus,["draft","sent","executed"]),
    campaignsTotal:campaigns.length,
    campaignsByStatus:byKey(campaigns,r=>lowerStatus(r,"draft")),
    tasksTotal:tasks.length,
    tasksOpen:open.length, tasksCompleted:tasks.filter(t=>String(t.status||"").toLowerCase()==="completed"||(t as any).completedAt).length,
    tasksOverdue:open.filter(t=>{const d=due(t);return d&&d<start;}).length,
    tasksToday:open.filter(t=>{const d=due(t);return d&&d>=start&&d<end;}).length,
    tasksNext7Days:open.filter(t=>{const d=due(t);return d&&d>=start&&d<week;}).length,
    tasksNoDueDate:open.filter(t=>!due(t)).length,
    tasksFollowUps:open.filter(isFollowUp).length,
    tasksFollowUpsDueToday:open.filter(t=>{const d=due(t);return isFollowUp(t)&&d&&d>=start&&d<end;}).length,
    tasksAdmin:open.filter(t=>!t.relatedEntityType||!t.relatedEntityId).length,
    testExcluded:{leads:(input.leads||[]).length-allLeads.length,opportunities:(input.opportunities||[]).length-opps.length,tasks:(input.tasks||[]).length-tasks.length,contracts:(input.contracts||[]).length-allContracts.length,contractDocuments:(input.contractDocuments||[]).length-contractDocuments.length,campaigns:(input.campaigns||[]).length-campaigns.length},
  };
}
export function opportunityMatchesSearch(opp:any, q:string):boolean{
  const s=String(q||"").trim().toLowerCase(); if(!s) return true;
  const oid=s.match(/^o-?(\d+)$/); if(oid) return Number(opp.id)===Number(oid[1]);
  const hay=[opp.id,`o-${opp.id}`,opp.address,opp.city,opp.state,opp.zipCode,opp.ownerName].filter(Boolean).join(" ").toLowerCase();
  return s.split(/\s+/).every(tok=>hay.includes(tok));
}
export function searchOpportunities<T>(opps:T[], q:string):T[]{ return opps.filter(o=>opportunityMatchesSearch(o,q)); }

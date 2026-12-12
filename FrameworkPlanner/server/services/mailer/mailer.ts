// Slice 5: Mailer on the campaigns skeleton. Manual send only — this module
// queues/schedules/tracks; it NEVER sends mail. A human marks sent after mailing.
export type MailerStatus = "queued"|"scheduled"|"sent"|"delivered"|"returned"|"replied"|"opted_out"|"stopped";
export const MAILER_FOLLOW_UP_DAYS = [0,21,45];
export function mailerSteps(start=new Date()){
  return MAILER_FOLLOW_UP_DAYS.map((offsetDays,i)=>({stepOrder:i,channel:"mail" as const,offsetDays,
    scheduledFor:new Date(start.getTime()+offsetDays*864e5)}));
}
export function nextMailerStatus(current:MailerStatus, event:string):MailerStatus{
  const stop=["replied","opted_out","contract_sent","returned"];
  if(stop.includes(event)) return event==="contract_sent"?"stopped":event as MailerStatus;
  const flow:Record<string,MailerStatus>={queued:"scheduled",scheduled:"sent",sent:"delivered"};
  if(event==="advance"&&flow[current]) return flow[current];
  return current;
}
export function shouldStopSequence(status:MailerStatus){return ["replied","opted_out","returned","stopped"].includes(status);}
export function queueMailer(input:{opportunityId?:number;leadId?:number;ownerName?:string|null;mailingAddress?:string|null;propertyAddress:string;offerPrice?:number|null;scheduledFor?:Date}){
  if(!String(input.mailingAddress||"").trim()) throw new Error("mailing address required — verify owner mailing (absentee != property) before queueing");
  if(/approximate/i.test(input.propertyAddress)) throw new Error("APPROXIMATE address — do not mail, verify exact house number on foot");
  return { channel:"mail" as const, status:"queued" as MailerStatus, manualSendOnly:true,
    opportunityId:input.opportunityId??null, leadId:input.leadId??null,
    ownerName:input.ownerName??null, mailingAddress:input.mailingAddress, propertyAddress:input.propertyAddress,
    offerPrice:input.offerPrice??null, scheduledFor:input.scheduledFor??new Date(),
    followUps:mailerSteps(input.scheduledFor??new Date()) };
}
export const DISTRESS_TAGS=["boarded","overgrown","vacant","roof_damage","trash_debris","for_sale_sign","code_violation","fire_damage"] as const;
export function normalizeDistressTags(tags:unknown):string[]{
  if(!Array.isArray(tags)) return [];
  return [...new Set(tags.map(t=>String(t).trim().toLowerCase().replace(/[\s-]+/g,"_")).filter(t=>(DISTRESS_TAGS as readonly string[]).includes(t)))];
}
export function fieldCaptureDuplicate(candidate:{address:string;zipCode?:string}, existing:Array<{id:number;address:string;zipCode?:string}>){
  const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
  return existing.find(e=>norm(e.address)===norm(candidate.address)&&(!candidate.zipCode||!e.zipCode||e.zipCode===candidate.zipCode))||null;
}

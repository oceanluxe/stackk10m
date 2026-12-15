// 15-point program definition (Dec 13, 2026 template). Every seed program
// answers all 15 points; unknown = status "tbd" with explicit TBD text,
// never invented. Draft script content is marked DRAFT, not Benji-approved.
export const PROGRAM_DEFINITION_POINTS = [
  {key:"identity",label:"Identity"},{key:"offer",label:"Offer"},
  {key:"closedPaid",label:"Closed = paid / commission"},{key:"leadSource",label:"Lead source"},
  {key:"qualification",label:"Qualification / RELAS"},{key:"pipeline",label:"Pipeline stages + exit rules"},
  {key:"scripts",label:"Scripts"},{key:"channels",label:"Channels + stop rules"},
  {key:"automations",label:"Tasks / automations"},{key:"contracts",label:"Contracts / documents"},
  {key:"fulfilment",label:"Fulfilment"},{key:"metrics",label:"Metrics"},
  {key:"aiAssistant",label:"AI assistant context"},{key:"access",label:"Access"},
  {key:"package",label:"Package / wizard"},
] as const;
export type ProgramPointKey = typeof PROGRAM_DEFINITION_POINTS[number]["key"];
export type ProgramDefinitionSection = { status:"defined"|"draft"|"tbd"; summary:string; details:string[] };
export type ProgramDefinition = Record<ProgramPointKey, ProgramDefinitionSection>;
const d=(summary:string,...details:string[]):ProgramDefinitionSection=>({status:"defined",summary,details});
const draft=(summary:string,...details:string[]):ProgramDefinitionSection=>({status:"draft",summary,details});
const tbd=(summary:string):ProgramDefinitionSection=>({status:"tbd",summary:`TBD — ${summary}`,details:["TBD/no-data: admin must define before this is sold as a complete package."]});
const access=d("Internal full; external $50 clean subset; build/edit admin/super-admin only","Members switch/import/work; only admins/super admins build programs (44f8548).");
const pkg=(imp:string)=>d("$50/mo external, free internal, white-label optional, AI assistant set up at activation",`Setup wizard: pick program, branding, import ${imp} CSV with counts/rejections, AI assistant setup, activation checklist.`);
const ai=(research:string,drafts:string)=>d(`AI researches ${research}; drafts ${drafts}`,"Evidence with source/confidence; unknown stays no-data; never sends outreach without human approval.");

export const SEED_PROGRAM_DEFINITIONS: Record<string, ProgramDefinition> = {
"wholesaling":{
 identity:d("Wholesaling / Ocean Luxe, for wholesalers/acquisition teams; sells assigned distressed-property deals","Brand: Ocean Luxe / Luxe RM, white-label optional. Owner: Benji/Ocean Luxe."),
 offer:d("Cash as-is offer to seller, assignment to cash buyer; fee target $10,000, $15-20k where supported","Not a listing service; no repairs/closing costs promised to seller unless contract says so."),
 closedPaid:d("Closed only when assignment fee is paid at closing","Founding agents 70/30 through Dec 31, 2026. No buyer = JV/affiliate route, never closed unpaid."),
 leadSource:d("Virtual driving, county/distress lists, Facebook radars, import","Dedupe address+ZIP; scored queue; round-robin when team dials."),
 qualification:d("RELAS absentee +30, years 25/15/5, pre-foreclosure +20, probate/tax +15, vacancy +10","Work >=50 first, 25-49 nurture; municipal/government excluded; enrichment must find owner, mailing, sale date, occupancy."),
 pipeline:d("lead→contacted→qualified→negotiating→under_contract→disposition→closed_paid; dead with reason","Exit: qualified needs motivation/timeline/condition/price; under_contract needs signed PSA; stale 7d early stages; mailer +21/+45."),
 scripts:draft("DRAFT scripts in program config: seller intro, qualification, offer, objections, buyer disposition","DRAFT — not Benji-approved wording; admin edits before team use."),
 channels:d("Mailer first for absentee; call verified phone; SMS/email compliant+consented; knock only after permit check","Stop on reply, opt-out, returned mail, or contract. No outreach without approval."),
 automations:d("RELAS on create/update, follow-up on stage change, mailer sequence, buyer match, daily queue","Daily queue = RELAS + due date; dedupe follow-ups; truthful counts."),
 contracts:d("LOI, PSA, Assignment, Addendum, EMD, JV, NDA, buyer registration; PDF + e-sign path","Disclosure: investor, may assign/profit. Attorney-review gate before real use."),
 fulfilment:d("Title/closing coordination, buyer closing, fee collection, post-close review","Handoff checklist TBD per title company — admin confirms."),
 metrics:d("Leads/week, contact rate, qualified rate, offers, contracts, closed/paid, avg fee, days to close","Target math: ~10 deals x $10k per $100k plan; cost/lead tracked when spend exists."),
 aiAssistant:ai("OCPA/county owner, mailing, sale date, occupancy, comps","MAO, mailer, buyer-match drafts"),
 access, package:pkg("seller list (address,city,state,zip,owner,phone,email)")},
"working-pros":{
 identity:d("Working Pros, for home-service pros/lead operators; routes homeowner job leads to local pros","Referral code REPBCAZE9."),
 offer:d("Pro membership / lead routing; list price $9.99/mo per Dec 9 record","Exact customer package inclusions TBD by Monty/Benji."),
 closedPaid:d("Closed when pro subscription or job is paid","$3/mo affiliate residual per pro signed up, 30-day hold per Dec 9 record."),
 leadSource:d("Facebook groups, Craigslist, Nextdoor radars into Discord intake; import","Filtered routing: all #v2-intake, RI/MA #hs-hot-leads, state + source channels. Dedupe post id."),
 qualification:d("Homeowner demand, trade match, area, urgency; labor-demand specific job counts","Exclude platform funnels, job seekers, spam. Score>=60 radar bar."),
 pipeline:d("new→contacted→quoted→booked→completed→closed_paid; dead with reason","Exit quoted needs price/scope; booked needs date; stale TBD per trade."),
 scripts:draft("DRAFT: homeowner reply, pro recruitment, quote follow-up","DRAFT — no invented transport/tools/licence/experience claims."),
 channels:d("Reply-first in source channel, Discord routing, DM only as approved","Human sends; stop on opt-out/booked/dead."),
 automations:d("Radar intake, Reply Radar queue 15/day, 7-day expiry, follow-up tasks","Daily queue by score + age."),
 contracts:tbd("pro agreement / job terms template"),
 fulfilment:d("Matched pro delivers job; affiliate route if no pro covers it","Quality check = customer confirmation, TBD process."),
 metrics:d("Leads/day by source/state, reply rate, booked, completed, paid, $3 residuals, referrals","0 paying subscribers baseline Oct 20, 2026."),
 aiAssistant:ai("lead trade/area/urgency from post text","reply drafts, pro-match drafts"),
 access, package:pkg("pro/lead list")},
"solar":{
 identity:d("Solar, for setters/closers; sells solar appointments/installs via partner","Partner identity TBD per market."),
 offer:d("Solar consultation/appointment","System price/savings claims TBD — never invent savings or eligibility."),
 closedPaid:d("Closed when install/commission is paid by solar partner","Pay bar: hourly + commission, $20/hr target, $16 floor, no commission-only."),
 leadSource:d("Door knocking, referrals, import; appointment setting","Territory/assignment rule TBD."),
 qualification:d("Homeowner, roof/utility/bill qualification per partner script","Disqualifiers TBD by partner (renter, roof, credit, usage)."),
 pipeline:d("door→contacted→appointment_set→sat→proposal→closed_paid; dead with reason","Exit appointment_set needs date/time/address; sat needs decision-maker present TBD."),
 scripts:draft("DRAFT: door opener, bill qualification, appointment close, objections","DRAFT — partner-approved script required before use."),
 channels:d("Field/door, call/text only consented, follow-up reminders","Stop on opt-out/no-soliciting; permit rules per locality TBD."),
 automations:d("Appointment reminders, no-show follow-up, daily door queue","Escalation TBD."),
 contracts:tbd("partner agreement / install contract path"),
 fulfilment:d("Solar partner surveys, installs, commissions","Handoff = sat appointment + utility bill if partner requires."),
 metrics:d("Doors, contacts, appointments set/sat, proposals, installs, commission paid","Peak history ~150 doors/day, ~3 appts/day (self-reported)."),
 aiAssistant:ai("territory/homeowner public context","appointment reminders, follow-up drafts"),
 access, package:pkg("territory/homeowner list")},
"sofi-referrals":{
 identity:d("SoFi Referrals, for warm-network referral partners; sells guided SoFi product starts","Direct relationships only; disclose connection."),
 offer:d("Stack: Coach first, then Banking, Invest, Crypto; loan last","Friend must fund Banking from own bank; P2P not eligible. No compensating referees, no self-referral, no mass email/paid ads."),
 closedPaid:d("Closed when SoFi referral bonus is paid","Banking $75/$175/$375 by deposit in 25d (min $10); Coach 1,000 pts; Crypto $50/$25; Invest $50 — re-verify terms before quoting."),
 leadSource:d("Warm network, content, direct conversations","No mass email, no paid ads per program rules."),
 qualification:d("Direct relationship, eligible product, funding ability, disclosure given","Disqualify self-referral, P2P funding plan, compensated referee."),
 pipeline:d("lead→qualified→coach_started→banking_started→funded→closed_paid; dead with reason","Exit funded needs friend's own-bank funding confirmed by friend."),
 scripts:draft("DRAFT: warm intro, disclosure line, funding steps, follow-up","DRAFT — must disclose referral connection; no guaranteed-bonus claims."),
 channels:d("Direct message/call to known contacts, content","Stop on opt-out; no mass outreach."),
 automations:d("25-day funding-window follow-ups, product-stack next-step tasks","Daily queue by window expiry."),
 contracts:d("SoFi program terms govern; no Luxe contract","Keep disclosure record per referral."),
 fulfilment:d("Friend completes SoFi onboarding/funding; SoFi pays bonus","Support = guidance only, never handle friend's credentials/money."),
 metrics:d("Referrals started, funded, bonuses paid, stack completion, clawbacks","Cap $10,000/person/year; bonuses taxable."),
 aiAssistant:ai("current SoFi terms before quoting","disclosure + follow-up drafts"),
 access, package:pkg("warm contact list")},
"tech-devices":{
 identity:d("Tech & Devices, for repair/device sellers; iPhone repair + dropship devices, no inventory","Supplier: Logical Wireless for phones/devices/parts."),
 offer:d("iPhone repair $45/hr, screen price by model (not flat $70); devices via supplier","Parts/model pricing TBD per model table."),
 closedPaid:d("Closed when repair/device payment is received","Device margin per order; dropship, no inventory held."),
 leadSource:d("iPhone repair radar (Facebook/Nextdoor/Craigslist), TikTok Shop, import","Demand only; dedupe post id; score>=60."),
 qualification:d("Device model, damage, part availability, price acceptance","Disqualify unsupported model/no part until supplier confirms."),
 pipeline:d("inquiry→quoted→booked→in_repair→ready→closed_paid; dead with reason","Exit quoted needs model+price; ready needs tested device."),
 scripts:draft("DRAFT: repair intake, quote, ready-for-pickup, device sale","DRAFT — screen price by model, never flat-quote."),
 channels:d("DM, marketplace, TikTok Shop, mailer where relevant","Stop on opt-out/completed; brand-authorization rules on TikTok Shop."),
 automations:d("Repair radar queue, quote follow-up, ready notification task","Daily queue by booked date."),
 contracts:tbd("repair authorization / device sale terms"),
 fulfilment:d("Benji repairs; Logical Wireless supplies devices/parts","Quality check = device test before ready."),
 metrics:d("Inquiries, quotes, booked, completed, paid, avg ticket, device orders","TikTok Shop probation cap 100 listings baseline Dec 2026."),
 aiAssistant:ai("model/part/price context from supplier data","quote + follow-up drafts"),
 access, package:pkg("customer/device list")},
"merchant-world":{
 identity:d("Merchant World / Wear & Goods, for merchants/resellers; streetwear, sneakers, merchant goods","Sellers are merchants, never vendors."),
 offer:d("Merchant storefront + BST lead routing","Merchant-supplied items/photos; Benji does not make own products now."),
 closedPaid:d("Closed when order is paid and payout released","10% commission default; payout hold by rank TBD/default 7→5→3."),
 leadSource:d("@karfearbst content, BST groups, merchant recruitment, import","Merchant candidates confirmed by admin before onboarding."),
 qualification:d("Merchant legitimacy, inventory/photos, pricing, fulfilment ability","Disqualify counterfeit/unauthorized brand risk."),
 pipeline:d("merchant_lead→onboarded→listed→order→shipped→closed_paid; dead with reason","Exit listed needs photos/price; shipped needs tracking."),
 scripts:draft("DRAFT: merchant invite, listing intake, buyer reply","DRAFT — no authenticity claims beyond merchant evidence."),
 channels:d("Instagram/Facebook content + DM, marketplace, mailer where relevant","Stop on opt-out/sold; platform brand rules apply."),
 automations:d("Content calendar, listing follow-up, order/payout tasks","Daily queue by order age."),
 contracts:tbd("merchant agreement / commission terms document"),
 fulfilment:d("Merchant ships; payout after release rules","Quality check TBD: tracking + buyer confirmation."),
 metrics:d("Merchants onboarded, listings, orders, GMV, commission paid, payout time","Reach baseline 7-12/post Dec 2026 — grow before judging."),
 aiAssistant:ai("merchant/product public context","caption, listing, reply drafts"),
 access, package:pkg("merchant/product list")},
"home-build":{
 identity:d("Home & Build, for tradespeople/home-service operators; skilled trades + home services","15 canonical trades."),
 offer:d("Job routing to skilled providers; affiliate fulfilment when Benji can't provide","Per-job price quoted by provider; no invented licence/insurance claims."),
 closedPaid:d("Closed when job is paid; affiliate bonus if routed","Bonus agreed before routing; never closed unpaid."),
 leadSource:d("Working Pros radars, Facebook/Craigslist/Nextdoor, import","Trade+area match; dedupe post id."),
 qualification:d("Job scope, trade, area, timeline, budget, provider availability","Disqualify unsafe/unlicensed-required work until verified provider."),
 pipeline:d("job_lead→matched→quoted→scheduled→completed→closed_paid; dead with reason","Exit matched needs named provider; scheduled needs date."),
 scripts:draft("DRAFT: homeowner intake, provider dispatch, quote follow-up","DRAFT — never claim transport/tools/licence not verified."),
 channels:d("Reply-first source channel, call/text consented, Discord routing","Human sends; stop on opt-out/booked."),
 automations:d("Trade/area matching queue, quote/schedule follow-ups","Daily queue by urgency + age."),
 contracts:tbd("job agreement / provider terms template"),
 fulfilment:d("Skilled provider delivers; affiliate provider if routed","Quality check = customer confirmation TBD process."),
 metrics:d("Job leads, matched, quoted, scheduled, completed, paid, affiliate bonuses","By trade and area."),
 aiAssistant:ai("job scope/trade/area from post","intake + dispatch drafts"),
 access, package:pkg("job/provider list")},
"digital-services":{
 identity:d("Digital Services, for local businesses/agencies; web design, content, AI receptionist","Agency partner lane (Jojo/nowproductions) where applicable."),
 offer:d("Web design $250; content and AI services per proposal","Scope/inclusions per proposal; no guaranteed-results claims."),
 closedPaid:d("Closed when client payment is received","Deposit/milestone split TBD per proposal."),
 leadSource:d("Cold-call pack, local business outreach, referrals, import","57-business pack baseline Nov 2026; human calls."),
 qualification:d("Business need, decision-maker, budget, timeline, current web/presence","Disqualify no-budget/no-decision-maker until nurtured."),
 pipeline:d("lead→discovery→proposal→deposit→delivery→closed_paid; dead with reason","Exit proposal needs scope+price; delivery needs deposit."),
 scripts:draft("DRAFT: cold opener, discovery, proposal close, AI receptionist pitch","DRAFT — demo claims must match real demo."),
 channels:d("Call, email, DM as approved; demo link","Stop on opt-out; no spam."),
 automations:d("Follow-up cadence, proposal expiry, delivery milestones","Daily queue by follow-up due."),
 contracts:tbd("service agreement / proposal template"),
 fulfilment:d("Benji/partner delivers site/content/AI setup","Quality check = client approval + live verification."),
 metrics:d("Leads, calls, discoveries, proposals, deposits, delivered, paid, avg ticket","By service line."),
 aiAssistant:ai("business web/presence public context","outreach, proposal, delivery drafts"),
 access, package:pkg("business lead list")},
};
export function tbdProgramDefinition(name="Program"): ProgramDefinition {
  const out = {} as ProgramDefinition;
  for (const p of PROGRAM_DEFINITION_POINTS) out[p.key]=tbd(`${name}: ${p.label} not defined yet`);
  return out;
}
export function programDefinitionCompleteness(definition?: Partial<ProgramDefinition>|null){
  const points = PROGRAM_DEFINITION_POINTS.map(p=>{
    const s = definition?.[p.key];
    return { key:p.key, label:p.label, status: s?.status ?? "tbd",
      answered: Boolean(s?.summary && !s.summary.startsWith("TBD")) };
  });
  return { points, answered: points.filter(p=>p.answered).length, total: points.length,
    defined: points.filter(p=>p.status==="defined").length,
    draft: points.filter(p=>p.status==="draft").length,
    tbd: points.filter(p=>p.status==="tbd").length };
}

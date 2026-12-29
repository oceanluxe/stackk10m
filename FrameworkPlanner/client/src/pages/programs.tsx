import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ENTITLEMENT_LABELS, PROGRAM_BUILD_FORBIDDEN, PROGRAM_DEFINITION_POINTS, PROGRAM_PLANS, SEED_PROGRAMS, WIZARD_STEPS, canBuildPrograms, hasUndefinedPublicMarker, programDefinitionCompleteness, publicProgramPricing, seedProgram } from "@shared/programs";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";

/** Public program picker — before sign-in. Pricing truth comes from
 *  shared/programs PROGRAM_PLANS: external $50/month per program, internal
 *  free, white label optional, AI assistant included. A program that is
 *  not defined yet is shown as not yet available with no price presented
 *  as purchasable and no signup link. No fake testimonials/counts. */
export default function ProgramsPage() {
  const { data } = useQuery<any>({ queryKey:["/api/public/programs"], retry:false,
    queryFn: async () => (await apiRequest("GET","/api/public/programs")).json() });
  const programs = data?.programs?.length ? data.programs : SEED_PROGRAMS;
  const external = PROGRAM_PLANS.external;
  const internal = PROGRAM_PLANS.internal;
  const includedLabels = (plan: typeof external) =>
    Object.entries(plan.entitlements).filter(([,v])=>v)
      .map(([k])=>ENTITLEMENT_LABELS[k as keyof typeof ENTITLEMENT_LABELS] || k).join(", ");
  const internalOnlyLabels = Object.entries(external.entitlements)
    .filter(([,v])=>!v)
    .map(([k])=>ENTITLEMENT_LABELS[k as keyof typeof ENTITLEMENT_LABELS] || k).join(", ");
  return (
    <main style={{maxWidth:1100,margin:"0 auto",padding:"clamp(16px,4vw,32px)",boxSizing:"border-box",width:"100%"}}>
      <h1>Luxe RM — pick your sales program</h1>
      <p>One selling foundation, organised by sales program. External plan:
        {" "}<strong>${external.monthlyPriceUsd}/month per program</strong>, white label optional,
        AI assistant included and set up with you at activation. Internal (Ocean Luxe) is free.
        Closed means paid — every available program shows its pay path.</p>
      <section aria-label="Plan pricing" style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(min(300px,100%),1fr))",gap:16,marginBottom:24}}>
        <article style={{border:"1px solid #ddd",borderRadius:12,padding:16}}>
          <h2>{external.label} — ${external.monthlyPriceUsd}/month per program</h2>
          <p>Includes: {includedLabels(external)}.</p>
          <p>White label optional. AI assistant included.</p>
          <p>Not included on external: {internalOnlyLabels} (internal only).</p>
        </article>
        <article style={{border:"1px solid #ddd",borderRadius:12,padding:16}}>
          <h2>{internal.label} — free</h2>
          <p>Includes: {includedLabels(internal)}.</p>
          <p>White label optional. AI assistant included.</p>
        </article>
      </section>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(min(260px,100%),1fr))",gap:16}}>
        {programs.map((p:any)=>{
          const pricing = publicProgramPricing(p);
          const available = pricing.purchasable;
          const seed = seedProgram(p.slug);
          const depth = seed?.depth;
          const pipelineLabels = depth ? depth.pipelines.map((pl:any)=>pl.label)
            .filter((label:string)=>!hasUndefinedPublicMarker(label)) : [];
          const preClosed = depth?.money?.preClosedGate;
          return (
          <article key={p.slug} style={{border:"1px solid #ddd",borderRadius:12,padding:16}}>
            <h2>{p.name}</h2>
            {!available && <p><strong>Not yet available</strong></p>}
            {!hasUndefinedPublicMarker(p.sells) && <p>{p.sells}</p>}
            {!hasUndefinedPublicMarker(p.audience) && <p><strong>For:</strong> {p.audience}</p>}
            {available ? <>
              <p><strong>Offer:</strong> {p.offer}</p>
              <p><strong>Closed =</strong> {p.commissionRule?.closedDefinition} ({p.commissionRule?.rateLabel})</p>
              {depth && pipelineLabels.length > 0 && (
                <p style={{fontSize:13}}><strong>{pipelineLabels.length} pipeline{pipelineLabels.length===1?"":"s"}</strong>
                  {" · "}{pipelineLabels.join(" · ")}
                  {preClosed && !hasUndefinedPublicMarker(preClosed) && <><br/><strong>Pre-closed:</strong> {preClosed}</>}
                  <br/><strong>Modules:</strong> {Object.entries(seed.modules).filter(([,v])=>v).map(([k])=>k.replace(/_/g," ")).join(", ")}</p>)}
              <p><strong>${pricing.externalMonthlyPriceUsd}/month per program</strong> · White label optional · AI assistant included</p>
              <Link href={`/signup?program=${p.slug}`}>Start with {p.name}</Link>
            </> : <>
              <p>{pricing.availabilityReason}</p>
              <p>Pricing and signup for this program will be published when it is defined and available.</p>
            </>}
          </article>); })}
      </div>
      <p style={{marginTop:24}}>Already have an account? <Link href="/login">Sign in</Link> — then switch programs inside.</p>
    </main>
  );
}

/** Setup wizard: program → branding → import own leads → AI → activation. */
export function SetupWizardPage() {
  const { user } = useAuth();
  // Server is source of truth for program-building access; local role check
  // is only a pre-fetch fallback. Only admins/super admins build programs.
  const { data: programsData } = useQuery<any>({ queryKey:["/api/programs"], retry:false,
    queryFn: async () => (await apiRequest("GET","/api/programs")).json() });
  const canBuild = typeof programsData?.canBuildPrograms === "boolean"
    ? programsData.canBuildPrograms : canBuildPrograms(user as any);
  const [step,setStep]=useState(0); const [slug,setSlug]=useState("wholesaling");
  const [brand,setBrand]=useState(""); const [csv,setCsv]=useState("address,city,state,zip,owner,phone,email\n");
  const [result,setResult]=useState<any>(null); const [error,setError]=useState("");
  const [buildName,setBuildName]=useState(""); const [buildSells,setBuildSells]=useState("");
  const [buildOffer,setBuildOffer]=useState(""); const [buildStages,setBuildStages]=useState("");
  const [buildMsg,setBuildMsg]=useState("");
  const [buildAudience,setBuildAudience]=useState(""); const [buildChannels,setBuildChannels]=useState("");
  const [buildClosed,setBuildClosed]=useState(""); const [buildPayPath,setBuildPayPath]=useState("");
  const [buildRate,setBuildRate]=useState(""); const [buildPrice,setBuildPrice]=useState("50");
  const [buildRelas,setBuildRelas]=useState(""); const [buildScripts,setBuildScripts]=useState("");
  const [buildDef,setBuildDef]=useState<Record<string,string>>({});
  const [buildLabels,setBuildLabels]=useState(""); const [buildModules,setBuildModules]=useState(""); const [buildCustomFields,setBuildCustomFields]=useState("");
  const selectedSeed = seedProgram(slug);
  const completeness = programDefinitionCompleteness(selectedSeed?.definition);
  async function buildProgram(mode:"create"|"clone"|"edit"){
    setBuildMsg(""); setError("");
    try {
      const stages = buildStages.split(",").map(x=>x.trim()).filter(Boolean);
      const definition:any = {};
      for (const pt of PROGRAM_DEFINITION_POINTS) {
        const summary = (buildDef[pt.key]||"").trim();
        if (summary) definition[pt.key] = { status: summary.startsWith("TBD") ? "tbd" : "defined", summary, details: [] };
      }
      let labels:any=undefined, modules:any=undefined, customFields:any=undefined;
      try { if (buildLabels.trim()) labels=JSON.parse(buildLabels); } catch { setError("Labels must be JSON"); return; }
      try { if (buildModules.trim()) modules=JSON.parse(buildModules); } catch { setError("Modules must be JSON"); return; }
      try { if (buildCustomFields.trim()) customFields=JSON.parse(buildCustomFields); } catch { setError("Custom fields must be a JSON array"); return; }
      let relasWeights:any = undefined;
      if (buildRelas.trim()) { try { relasWeights = JSON.parse(buildRelas); } catch { setError("RELAS weights must be JSON, e.g. {\"absentee\":30}"); return; } }
      const scripts = buildScripts.split("\n").map(l=>l.trim()).filter(Boolean).map(l=>{
        const [key,label,...rest]=l.split("|"); return { key:(key||"script").trim(), label:(label||key||"Script").trim(), body:rest.join("|").trim() }; });
      const body:any = { name:buildName || undefined, sells:buildSells || undefined, audience:buildAudience || undefined,
        offer:buildOffer || undefined, pipelineStages:stages.length?stages:undefined,
        channels: buildChannels.split(",").map(x=>x.trim()).filter(Boolean).length ? buildChannels.split(",").map(x=>x.trim()).filter(Boolean) : undefined,
        commissionRule: (buildClosed||buildPayPath||buildRate) ? { closedDefinition:buildClosed||undefined, payPath:buildPayPath||undefined, rateLabel:buildRate||undefined } : undefined,
        monthlyPriceUsd: buildPrice ? Number(buildPrice) : undefined,
        relasWeights, labels, modules, customFields, scripts: scripts.length?scripts:undefined,
        definition: Object.keys(definition).length?definition:undefined };
      const res = mode==="create" ? await apiRequest("POST","/api/programs",body)
        : mode==="clone" ? await apiRequest("POST",`/api/programs/${slug}/clone`,{name:buildName})
        : await apiRequest("PATCH",`/api/programs/${slug}`,body);
      const data = await res.json();
      setBuildMsg(`${mode==="create"?"Created":mode==="clone"?"Cloned":"Saved"} program: ${data.program?.name || data.program?.slug || slug}`);
    } catch(e:any){ setError(e?.message||"Program build failed"); }
  }
  async function runImport(dryRun:boolean){
    setError("");
    try { const res=await apiRequest("POST",`/api/programs/${slug}/wizard/import`,{csv,dryRun});
      setResult(await res.json()); } catch(e:any){ setError(e?.message||"Import failed"); }
  }
  return (
    <main style={{maxWidth:800,margin:"0 auto",padding:"clamp(16px,4vw,32px)",boxSizing:"border-box",width:"100%"}}>
      <h1>Set up your sales program</h1>
      <ol>{WIZARD_STEPS.map((s,i)=><li key={s.key} style={{fontWeight:i===step?700:400}}>{s.label}</li>)}</ol>
      {step===0 && <div><label>Program <select value={slug} onChange={e=>setSlug(e.target.value)}>
        {SEED_PROGRAMS.map(p=><option key={p.slug} value={p.slug}>{p.name} — $50/mo external, free internal</option>)}</select></label></div>}
      {step===1 && <div><label>White-label product name (optional)
        <input value={brand} onChange={e=>setBrand(e.target.value)} placeholder="Luxe RM" /></label>
        <p>Branding saves in Settings → Tenant &amp; Activation.</p></div>}
      {step===2 && <div><p>Import your own leads (CSV: address,city,state,zip,owner,phone,email).</p>
        <textarea rows={8} style={{width:"100%"}} value={csv} onChange={e=>setCsv(e.target.value)} />
        <button onClick={()=>runImport(true)}>Validate (dry run)</button>{" "}
        <button onClick={()=>runImport(false)}>Import valid rows</button>
        {result && <p>Total {result.total} · Accepted {result.accepted} · Inserted {result.inserted} · Rejected {result.rejected}
          {result.errors?.length?` — ${result.errors.map((e:any)=>`line ${e.line}: ${e.reason}`).join("; ")}`:""}</p>}
        {error && <p role="alert">{error}</p>}</div>}
      {step===3 && <p>AI assistant is included. Setup happens with our help during activation;
        record the account in Settings → Tenant &amp; Activation. No account is created automatically.</p>}
      {step===4 && <p>Finish the activation checklist in Settings, then work your program pipeline.
        Records you import are tagged to <strong>{slug}</strong>.</p>}
      <section aria-label="Program builder" style={{marginTop:32,borderTop:"1px solid #ddd",paddingTop:16}}>
        <h2>Program builder</h2>
        {canBuild ? <div>
          <p>Create, clone, or edit program config (stages, offer, commission, scoring). Admins and super admins only.</p>
          <label>Program name <input style={{width:"100%",minHeight:44,boxSizing:"border-box"}} value={buildName} onChange={e=>setBuildName(e.target.value)} placeholder="New program name" /></label>{" "}
          <label>Sells <input value={buildSells} onChange={e=>setBuildSells(e.target.value)} /></label>{" "}
          <label>Offer <input value={buildOffer} onChange={e=>setBuildOffer(e.target.value)} /></label>{" "}
          <label>Pipeline stages (comma-separated) <input value={buildStages} onChange={e=>setBuildStages(e.target.value)} placeholder="lead, contacted, closed_paid" /></label>
          <div style={{display:"grid",gap:8,marginTop:8}}>
            <label>Audience <input value={buildAudience} onChange={e=>setBuildAudience(e.target.value)} /></label>
            <label>Closed = paid definition <input value={buildClosed} onChange={e=>setBuildClosed(e.target.value)} placeholder="Assignment fee paid at closing" /></label>
            <label>Pay path <input value={buildPayPath} onChange={e=>setBuildPayPath(e.target.value)} /></label>
            <label>Commission / rate <input value={buildRate} onChange={e=>setBuildRate(e.target.value)} placeholder="70/30, $3/mo residual, 10%" /></label>
            <label>Monthly price USD (package) <input value={buildPrice} onChange={e=>setBuildPrice(e.target.value)} inputMode="numeric" /></label>
            <label>Channels (comma-separated) <input value={buildChannels} onChange={e=>setBuildChannels(e.target.value)} placeholder="mailer, campaigns, field_mode, contracts" /></label>
            <label>RELAS weights JSON <input value={buildRelas} onChange={e=>setBuildRelas(e.target.value)} placeholder='{"absentee":30,"vacancy":10}' /></label>
            <label>Page/entity labels JSON (universal pages, program words)
              <textarea rows={3} style={{width:"100%"}} value={buildLabels} onChange={e=>setBuildLabels(e.target.value)} placeholder='{"partners":"Buyers","calculator":"Playground / MAO","pipeline":"Opportunities"}' /></label>
            <label>Modules JSON (dialer, field_capture, listings, calculator, assets, documents; payments off until Phase E)
              <textarea rows={2} style={{width:"100%"}} value={buildModules} onChange={e=>setBuildModules(e.target.value)} placeholder='{"field_capture":true,"listings":false}' /></label>
            <label>Custom fields JSON array (admin-defined; external package capped at 10)
              <textarea rows={3} style={{width:"100%"}} value={buildCustomFields} onChange={e=>setBuildCustomFields(e.target.value)} placeholder='[{"entity":"lead","key":"trade","label":"Trade","type":"text"}]' /></label>
            <label>Scripts (one per line: key | label | body; mark DRAFT until approved)
              <textarea rows={4} style={{width:"100%"}} value={buildScripts} onChange={e=>setBuildScripts(e.target.value)} /></label>
            <fieldset><legend>15-point definition — {selectedSeed?.name}: {completeness.answered}/{completeness.total} answered ({completeness.defined} defined, {completeness.draft} draft, {completeness.tbd} TBD)</legend>
              {PROGRAM_DEFINITION_POINTS.map(pt=>(
                <label key={pt.key} style={{display:"block",marginTop:6}}>{pt.label}
                  <input style={{width:"100%"}} value={buildDef[pt.key] ?? selectedSeed?.definition?.[pt.key]?.summary ?? ""}
                    onChange={e=>setBuildDef({...buildDef,[pt.key]:e.target.value})} /></label>))}
              <p>Metrics, AI assistant context, contracts, fulfilment, access and package are points 10–15 above. TBD = not defined yet, never invented.</p>
            </fieldset>
          </div>
          <div style={{marginTop:8}}>
            <button onClick={()=>buildProgram("create")}>Create program</button>{" "}
            <button onClick={()=>buildProgram("clone")}>Clone selected program</button>{" "}
            <button onClick={()=>buildProgram("edit")}>Save edits to selected program</button>
          </div>
          {buildMsg && <p>{buildMsg}</p>}
        </div> : <p>{PROGRAM_BUILD_FORBIDDEN}. You can still switch programs and import your own leads into an existing program above.</p>}
      </section>
      <div style={{marginTop:16}}>
        <button disabled={step===0} onClick={()=>setStep(step-1)}>Back</button>{" "}
        <button disabled={step===WIZARD_STEPS.length-1} onClick={()=>setStep(step+1)}>Next</button>
      </div>
    </main>
  );
}

import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { SEED_PROGRAMS, WIZARD_STEPS } from "@shared/programs";
import { apiRequest } from "@/lib/queryClient";

/** Public program picker — before sign-in. No fake testimonials/counts. */
export default function ProgramsPage() {
  const { data } = useQuery<any>({ queryKey:["/api/public/programs"], retry:false,
    queryFn: async () => (await apiRequest("GET","/api/public/programs")).json() });
  const programs = data?.programs?.length ? data.programs : SEED_PROGRAMS;
  return (
    <main style={{maxWidth:1100,margin:"0 auto",padding:32}}>
      <h1>Luxe RM — pick your sales program</h1>
      <p>One selling foundation, organised by sales program. $50/month per program,
        white label optional, AI assistant included and set up with you at activation.
        Closed means paid — every program shows its pay path.</p>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:16}}>
        {programs.map((p:any)=>(
          <article key={p.slug} style={{border:"1px solid #ddd",borderRadius:12,padding:16}}>
            <h2>{p.name}</h2><p>{p.sells}</p><p><strong>For:</strong> {p.audience}</p>
            <p><strong>Offer:</strong> {p.offer}</p>
            <p><strong>Closed =</strong> {p.commissionRule?.closedDefinition} ({p.commissionRule?.rateLabel})</p>
            <p><strong>$50/month</strong> · White label optional · AI assistant included</p>
            <Link href={`/signup?program=${p.slug}`}>Start with {p.name}</Link>
          </article>))}
      </div>
      <p style={{marginTop:24}}>Already have an account? <Link href="/login">Sign in</Link> — then switch programs inside.</p>
    </main>
  );
}

/** Setup wizard: program → branding → import own leads → AI → activation. */
export function SetupWizardPage() {
  const [step,setStep]=useState(0); const [slug,setSlug]=useState("wholesaling");
  const [brand,setBrand]=useState(""); const [csv,setCsv]=useState("address,city,state,zip,owner,phone,email\n");
  const [result,setResult]=useState<any>(null); const [error,setError]=useState("");
  async function runImport(dryRun:boolean){
    setError("");
    try { const res=await apiRequest("POST",`/api/programs/${slug}/wizard/import`,{csv,dryRun});
      setResult(await res.json()); } catch(e:any){ setError(e?.message||"Import failed"); }
  }
  return (
    <main style={{maxWidth:800,margin:"0 auto",padding:32}}>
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
      <div style={{marginTop:16}}>
        <button disabled={step===0} onClick={()=>setStep(step-1)}>Back</button>{" "}
        <button disabled={step===WIZARD_STEPS.length-1} onClick={()=>setStep(step+1)}>Next</button>
      </div>
    </main>
  );
}

import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ENTITLEMENT_LABELS, PROGRAM_BUILD_FORBIDDEN, PROGRAM_DEFINITION_POINTS, PROGRAM_PLANS, SEED_PROGRAMS, WIZARD_STEPS, canBuildPrograms, hasUndefinedPublicMarker, programDefinitionCompleteness, publicProgramPricing, seedProgram } from "@shared/programs";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";
import { getActiveProgram, setActiveProgram } from "@/lib/activeProgram";
import { Building2, Hammer, Sun, Landmark, Smartphone, Store, Shirt, HardHat, MonitorSmartphone, Sparkles, ArrowRight, Check, Lock, Bot, Layers } from "lucide-react";

const ART: Record<string, { icon: any; from: string; to: string; glow: string }> = {
  "wholesaling": { icon: Building2, from: "#0b2a4a", to: "#c9a227", glow: "rgba(201,162,39,.45)" },
  "working-pros": { icon: Hammer, from: "#123524", to: "#2fbf71", glow: "rgba(47,191,113,.4)" },
  "solar": { icon: Sun, from: "#4a2405", to: "#f59e0b", glow: "rgba(245,158,11,.45)" },
  "sofi-referrals": { icon: Landmark, from: "#1e1b4b", to: "#6366f1", glow: "rgba(99,102,241,.45)" },
  "tech-devices": { icon: Smartphone, from: "#082f3a", to: "#06b6d4", glow: "rgba(6,182,212,.4)" },
  "merchant-world": { icon: Store, from: "#3b1032", to: "#d946ef", glow: "rgba(217,70,239,.38)" },
  "wear-goods": { icon: Shirt, from: "#2a0a0a", to: "#ef4444", glow: "rgba(239,68,68,.4)" },
  "home-build": { icon: HardHat, from: "#2b1d05", to: "#d97706", glow: "rgba(217,119,6,.42)" },
  "digital-services": { icon: MonitorSmartphone, from: "#0f172a", to: "#38bdf8", glow: "rgba(56,189,248,.4)" },
};
const artFor = (slug: string) => ART[slug] || { icon: Sparkles, from: "#111827", to: "#c9a227", glow: "rgba(201,162,39,.4)" };
const stageLabel = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

const CSS = `
.luxe-programs{font-family:'Plus Jakarta Sans',system-ui,sans-serif;background:#07090f;color:#e8e6df;min-height:100vh;overflow-x:hidden}
.luxe-programs .serif{font-family:'Playfair Display',Georgia,serif}
.luxe-hero{position:relative;padding:clamp(56px,10vw,120px) clamp(20px,6vw,72px) clamp(40px,6vw,72px);text-align:center;background:radial-gradient(900px 480px at 50% -10%,rgba(201,162,39,.22),transparent 60%),radial-gradient(700px 420px at 85% 20%,rgba(56,90,160,.18),transparent 60%),linear-gradient(180deg,#0a0e1a,#07090f)}
.luxe-hero img{width:clamp(72px,10vw,110px);height:auto;filter:drop-shadow(0 12px 32px rgba(201,162,39,.35));animation:luxeFloat 6s ease-in-out infinite}
.luxe-hero h1{font-size:clamp(2.6rem,7vw,5.2rem);line-height:1.02;font-weight:600;margin:18px auto 14px;max-width:14ch;letter-spacing:-.01em}
.luxe-hero h1 em{font-style:italic;background:linear-gradient(92deg,#e7c65a,#c9a227 55%,#f3df9a);-webkit-background-clip:text;background-clip:text;color:transparent}
.luxe-hero p{font-size:clamp(1rem,2vw,1.25rem);line-height:1.65;color:#b9bcc7;max-width:62ch;margin:0 auto}
.luxe-kicker{letter-spacing:.34em;text-transform:uppercase;font-size:.72rem;font-weight:700;color:#c9a227}
.luxe-wrap{max-width:1240px;margin:0 auto;padding:0 clamp(18px,5vw,56px) 96px}
.luxe-plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:22px;margin:-8px 0 64px}
.luxe-plan{border:1px solid rgba(201,162,39,.28);border-radius:22px;padding:clamp(24px,3.5vw,38px);background:linear-gradient(160deg,rgba(201,162,39,.09),rgba(255,255,255,.02) 55%);backdrop-filter:blur(6px);transition:transform .35s ease,border-color .35s ease}
.luxe-plan:hover{transform:translateY(-4px);border-color:rgba(201,162,39,.6)}
.luxe-price{font-size:clamp(2.4rem,5vw,3.4rem);font-weight:700;line-height:1}
.luxe-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(350px,100%),1fr));gap:26px}
.luxe-card{border:1px solid rgba(255,255,255,.09);border-radius:24px;overflow:hidden;background:#0d111c;display:flex;flex-direction:column;transition:transform .4s cubic-bezier(.2,.8,.2,1),border-color .4s,box-shadow .4s;opacity:0;transform:translateY(26px)}
.luxe-card.in{opacity:1;transform:none}
.luxe-card:hover{transform:translateY(-8px);border-color:rgba(201,162,39,.55);box-shadow:0 28px 60px -18px rgba(0,0,0,.75)}
.luxe-art{position:relative;height:168px;display:flex;align-items:flex-end;padding:20px;overflow:hidden}
.luxe-art:before{content:"";position:absolute;inset:0;background:radial-gradient(420px 220px at 82% -20%,var(--glow),transparent 62%),repeating-linear-gradient(115deg,rgba(255,255,255,.05) 0 1px,transparent 1px 14px)}
.luxe-art svg{position:relative;width:52px;height:52px;color:#fff;filter:drop-shadow(0 10px 22px rgba(0,0,0,.5));transition:transform .45s cubic-bezier(.2,.8,.2,1)}
.luxe-card:hover .luxe-art svg{transform:scale(1.14) rotate(-4deg)}
.luxe-art .tag{position:absolute;top:16px;right:16px;font-size:.68rem;font-weight:800;letter-spacing:.16em;text-transform:uppercase;background:rgba(0,0,0,.42);border:1px solid rgba(255,255,255,.25);padding:6px 10px;border-radius:999px;color:#fff}
.luxe-body{padding:24px 24px 26px;display:flex;flex-direction:column;gap:12px;flex:1}
.luxe-body h2{font-size:1.65rem;line-height:1.15;margin:0;font-weight:600}
.luxe-body p{margin:0;color:#aeb3c0;line-height:1.6;font-size:.98rem}
.luxe-stages{display:flex;flex-wrap:wrap;gap:6px}
.luxe-stages span{font-size:.72rem;font-weight:700;letter-spacing:.04em;padding:5px 9px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:#d7dae2}
.luxe-stages span.closed{background:rgba(201,162,39,.16);border-color:rgba(201,162,39,.5);color:#ecd27a}
.luxe-cta{margin-top:auto;display:inline-flex;align-items:center;justify-content:center;gap:9px;font-weight:800;font-size:1rem;padding:15px 20px;border-radius:14px;background:linear-gradient(92deg,#e7c65a,#c9a227);color:#171204;text-decoration:none;transition:transform .25s,box-shadow .25s;border:0;cursor:pointer;width:100%}
.luxe-cta:hover{transform:translateY(-2px);box-shadow:0 16px 34px -12px rgba(201,162,39,.65)}
.luxe-cta.ghost{background:transparent;color:#ecd27a;border:1px solid rgba(201,162,39,.55)}
.luxe-meta{display:flex;flex-wrap:wrap;gap:14px;font-size:.86rem;color:#c8ccd6}
.luxe-meta span{display:inline-flex;gap:6px;align-items:center}
.luxe-banner{margin:0 0 40px;border:1px solid rgba(201,162,39,.4);border-radius:20px;padding:22px 26px;background:linear-gradient(120deg,rgba(201,162,39,.14),rgba(255,255,255,.02));display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between}
@keyframes luxeFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
@media (prefers-reduced-motion:reduce){.luxe-programs *{animation:none!important;transition:none!important}.luxe-card{opacity:1;transform:none}}
`;

/** Public program picker, connected to the CRM: catalog from
 *  /api/public/programs, signed-in state from /api/programs (memberships,
 *  tier), CTA provisions via /signup?program=<slug> or deep-links into the
 *  program pipeline. Pricing truth from shared/programs PROGRAM_PLANS. */
export default function ProgramsPage() {
  const { user, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const [active, setActive] = useState(getActiveProgram());
  const gridRef = useRef<HTMLDivElement>(null);
  const { data, isError } = useQuery<any>({ queryKey: ["/api/public/programs"], retry: false,
    queryFn: async () => (await apiRequest("GET", "/api/public/programs")).json() });
  const { data: mine } = useQuery<any>({ queryKey: ["/api/programs"], retry: false, enabled: isAuthenticated,
    queryFn: async () => (await apiRequest("GET", "/api/programs")).json() });
  const programs = data?.programs?.length ? data.programs : SEED_PROGRAMS;
  const external = PROGRAM_PLANS.external; const internal = PROGRAM_PLANS.internal;
  const memberships: any[] = mine?.memberships || [];
  const memberSlugs = new Set(memberships.map((m: any) => m.programSlug || m.slug).filter(Boolean));
  const included = (plan: typeof external) => Object.entries(plan.entitlements).filter(([, v]) => v)
    .map(([k]) => ENTITLEMENT_LABELS[k as keyof typeof ENTITLEMENT_LABELS] || k);
  useEffect(() => {
    const els = gridRef.current?.querySelectorAll(".luxe-card"); if (!els) return;
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: .12 });
    els.forEach(el => io.observe(el)); return () => io.disconnect();
  }, [programs.length]);
  const enter = (slug: string) => { setActiveProgram(slug); setActive(slug); navigate(`/leads?program=${slug}`); };
  return (
    <main className="luxe-programs">
      <style>{CSS}</style>
      <header className="luxe-hero">
        <img src="/golden-shell-logo-transparent.png" alt="Luxe RM" />
        <div className="luxe-kicker">Luxe RM · The Wholesaler CRM</div>
        <h1 className="serif">Pick your <em>sales program.</em></h1>
        <p>One selling foundation — leads, dials, deals, contracts — organised by program.
          Every program carries its own pipeline, scripts, scoring and pay path. Closed means paid.</p>
      </header>
      <div className="luxe-wrap">
        {isAuthenticated && (
          <section className="luxe-banner" aria-label="Your CRM">
            <div>
              <strong style={{ fontSize: "1.1rem" }}>You're signed in{user?.firstName ? `, ${user.firstName}` : ""}.</strong>
              <div style={{ color: "#b9bcc7", marginTop: 4 }}>
                Plan: {mine?.tier === "internal" ? "Internal (free)" : "External $50/mo per program"}
                {memberSlugs.size ? ` · Member of ${[...memberSlugs].map(stageLabel).join(", ")}` : ""}
                {" "}· Active program: <strong style={{ color: "#ecd27a" }}>{stageLabel(active)}</strong>
              </div>
            </div>
            <button className="luxe-cta" style={{ width: "auto" }} onClick={() => enter(active)}>Enter CRM <ArrowRight size={18} /></button>
          </section>
        )}
        <section className="luxe-plans" aria-label="Plan pricing">
          {[{ plan: external, price: `$${external.monthlyPriceUsd}`, per: "/month per program" },
            { plan: internal, price: "Free", per: "Ocean Luxe internal" }].map(({ plan, price, per }) => (
            <article className="luxe-plan" key={plan.label}>
              <div className="luxe-kicker">{plan.label}</div>
              <div style={{ margin: "12px 0 16px" }}><span className="luxe-price serif">{price}</span> <span style={{ color: "#b9bcc7" }}>{per}</span></div>
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 9 }}>
                {included(plan).map(l => <li key={l} style={{ display: "flex", gap: 9, color: "#d7dae2" }}><Check size={18} color="#c9a227" />{l}</li>)}
                <li style={{ display: "flex", gap: 9, color: "#d7dae2" }}><Bot size={18} color="#c9a227" />AI assistant included, set up at activation</li>
                <li style={{ display: "flex", gap: 9, color: "#d7dae2" }}><Layers size={18} color="#c9a227" />White label optional</li>
              </ul>
            </article>
          ))}
        </section>
        {isError && <p role="status" style={{ color: "#e7c65a" }}>Live catalog unreachable — showing the built-in program list. Signup still provisions your program.</p>}
        <div className="luxe-grid" ref={gridRef}>
          {programs.map((p: any) => {
            const pricing = publicProgramPricing(p); const available = pricing.purchasable;
            const art = artFor(p.slug); const Icon = art.icon;
            const stages: string[] = (p.pipelineStages || seedProgram(p.slug)?.pipelineStages || []).filter((s: string) => !hasUndefinedPublicMarker(s));
            const isMember = memberSlugs.has(p.slug); const isActive = active === p.slug;
            return (
              <article className="luxe-card" key={p.slug}>
                <div className="luxe-art" style={{ background: `linear-gradient(135deg,${art.from},${art.to})`, ["--glow" as any]: art.glow }}>
                  <Icon aria-hidden /><span className="tag">{isActive && isAuthenticated ? "Active" : isMember ? "Member" : available ? "Available" : "Coming soon"}</span>
                </div>
                <div className="luxe-body">
                  <h2 className="serif">{p.name}</h2>
                  {!hasUndefinedPublicMarker(p.sells) && <p>{p.sells}</p>}
                  {!hasUndefinedPublicMarker(p.audience) && <p><strong style={{ color: "#e8e6df" }}>For:</strong> {p.audience}</p>}
                  {available ? <>
                    <p><strong style={{ color: "#e8e6df" }}>Offer:</strong> {p.offer}</p>
                    <p><strong style={{ color: "#e8e6df" }}>Closed =</strong> {p.commissionRule?.closedDefinition} ({p.commissionRule?.rateLabel})</p>
                    {stages.length > 0 && <div className="luxe-stages" aria-label="Pipeline stages">
                      {stages.map(s => <span key={s} className={s === "closed_paid" ? "closed" : ""}>{stageLabel(s)}</span>)}
                    </div>}
                    <div className="luxe-meta">
                      <span><strong style={{ color: "#ecd27a" }}>${pricing.externalMonthlyPriceUsd}/mo</strong> external</span>
                      <span>Internal free</span><span><Bot size={15} /> AI included</span>
                    </div>
                    {isAuthenticated
                      ? <button className={`luxe-cta${isActive ? " ghost" : ""}`} onClick={() => enter(p.slug)}>{isActive ? "Open pipeline" : `Switch to ${p.name}`} <ArrowRight size={18} /></button>
                      : <Link className="luxe-cta" href={`/signup?program=${p.slug}`}>Start with {p.name} <ArrowRight size={18} /></Link>}
                  </> : <>
                    <p>{pricing.availabilityReason}</p>
                    <p>Pricing and signup publish when this program is defined and available.</p>
                    <span className="luxe-cta ghost" aria-disabled="true"><Lock size={16} /> Not yet available</span>
                  </>}
                </div>
              </article>
            );
          })}
        </div>
        <p style={{ marginTop: 56, textAlign: "center", color: "#b9bcc7", fontSize: "1.05rem" }}>
          {isAuthenticated
            ? <>Need setup? <Link href="/setup-wizard" style={{ color: "#ecd27a" }}>Open the setup wizard</Link> — import leads straight into your program.</>
            : <>Already have an account? <Link href="/login" style={{ color: "#ecd27a" }}>Sign in</Link> — then switch programs inside the CRM.</>}
        </p>
      </div>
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

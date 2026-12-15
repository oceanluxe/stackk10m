import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { ALL_PROGRAMS, DEFAULT_PROGRAM_SLUG, SEED_PROGRAMS } from "@shared/programs";

const KEY = "luxe-active-program";
export function getActiveProgram(): string {
  try { return localStorage.getItem(KEY) || DEFAULT_PROGRAM_SLUG; } catch { return DEFAULT_PROGRAM_SLUG; }
}
export function ProgramSwitcher() {
  const [slug, setSlug] = useState(getActiveProgram());
  const { data } = useQuery<any>({ queryKey:["/api/programs"], retry:false,
    queryFn: async () => (await apiRequest("GET","/api/programs")).json() });
  const programs = data?.programs?.length ? data.programs : SEED_PROGRAMS;
  useEffect(()=>{ try{ localStorage.setItem(KEY,slug); }catch{} 
    window.dispatchEvent(new CustomEvent("luxe-program-change",{detail:slug})); },[slug]);
  return (
    <label style={{display:"block",padding:"8px 12px",fontSize:13}}>
      Sales program
      <select aria-label="Active sales program" value={slug} onChange={e=>setSlug(e.target.value)} style={{width:"100%",marginTop:4}}>
        {data?.gardenViewAvailable && <option value={ALL_PROGRAMS}>All programs (garden)</option>}
        {programs.map((p:any)=><option key={p.slug} value={p.slug}>{p.name}</option>)}
      </select>
    </label>
  );
}

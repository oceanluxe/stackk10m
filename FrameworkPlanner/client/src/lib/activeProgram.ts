import { useEffect, useState } from "react";
import { DEFAULT_PROGRAM_SLUG } from "@shared/programs";
const KEY = "luxe-active-program";
export function getActiveProgram(): string {
  try { return localStorage.getItem(KEY) || DEFAULT_PROGRAM_SLUG; } catch { return DEFAULT_PROGRAM_SLUG; }
}
export function getStoredProgramSlug(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
/** Single write path: storage + change event stay in sync everywhere. */
export function setActiveProgram(slug: string) {
  try { localStorage.setItem(KEY, slug); } catch {}
  window.dispatchEvent(new CustomEvent("luxe-program-change", { detail: slug }));
}
export function clearActiveProgram() {
  try { localStorage.removeItem(KEY); } catch {}
}
export function useActiveProgram(): string {
  const [slug, setSlug] = useState(getActiveProgram());
  useEffect(() => {
    const on = (e: Event) => setSlug(String((e as CustomEvent).detail || getActiveProgram()));
    window.addEventListener("luxe-program-change", on);
    return () => window.removeEventListener("luxe-program-change", on);
  }, []);
  return slug;
}

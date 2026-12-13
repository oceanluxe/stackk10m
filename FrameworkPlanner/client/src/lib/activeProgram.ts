import { useEffect, useState } from "react";
import { DEFAULT_PROGRAM_SLUG } from "@shared/programs";
const KEY = "luxe-active-program";
export function getActiveProgram(): string {
  try { return localStorage.getItem(KEY) || DEFAULT_PROGRAM_SLUG; } catch { return DEFAULT_PROGRAM_SLUG; }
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

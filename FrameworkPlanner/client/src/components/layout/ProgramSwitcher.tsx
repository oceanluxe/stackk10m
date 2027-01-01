import {
  ALL_PROGRAMS, NO_PROGRAMS_ASSIGNED_MESSAGE, gardenVisibleForCaller, visibleProgramsForCaller,
} from "@shared/programs";
import { setActiveProgram } from "@/lib/activeProgram";
import { useActiveProgramConfig } from "@/lib/programConfig";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export { getActiveProgram } from "@/lib/activeProgram";

/** Program switcher. Rendered in the desktop sidebar AND (compact) in the
 *  mobile header/drawer, so the active program is visible and changeable
 *  below 1024px too (P0 slice 6).
 *
 *  Styled with the app's Radix Select (black/gold, Plus Jakarta Sans,
 *  lg-panel menu) like every other dropdown — the old native <select>
 *  rendered OS-default chrome that clashed with the sidebar (Benji,
 *  Jan 1 2027). Sidebar/drawer instances use sidebar tokens; the compact
 *  header instance uses background tokens.
 *
 *  FAIL CLOSED (verifier gap, 2026-12-29): admins see all programs; a
 *  non-admin sees exactly their memberships — zero memberships shows an
 *  empty state ("No programs assigned"), never the whole catalog, and the
 *  garden option is hidden too. While /api/programs is still loading the
 *  switcher is disabled rather than optimistically listing everything. */
export function ProgramSwitcher({ compact = false }: { compact?: boolean }) {
  const { slug, programs, memberships, isAdmin, gardenViewAvailable, garden, program, programsLoaded } =
    useActiveProgramConfig();
  const visible = visibleProgramsForCaller({ programs, memberships, isAdmin });
  const showGarden = gardenVisibleForCaller({ memberships, isAdmin, gardenViewAvailable });
  const activeName = garden && showGarden ? "All programs (garden)" : program.name;
  const empty = programsLoaded && visible.length === 0;
  const disabled = !programsLoaded || empty;
  const placeholder = !programsLoaded ? "Loading programs…" : NO_PROGRAMS_ASSIGNED_MESSAGE;
  // Radix Select cannot hold a value with no matching item: while loading /
  // empty (or if the stored slug is not among the visible programs) render
  // the placeholder instead of a stale name.
  const value = disabled || (!showGarden && slug === ALL_PROGRAMS) ||
    (slug !== ALL_PROGRAMS && !visible.some((p) => p.slug === slug))
    ? undefined
    : slug;

  const items = (
    <>
      {showGarden && (
        <SelectItem value={ALL_PROGRAMS}>All programs (garden)</SelectItem>
      )}
      {visible.map((p) => (
        <SelectItem key={p.slug} value={p.slug}>{p.name}</SelectItem>
      ))}
    </>
  );

  if (compact) {
    return (
      <div className="flex min-w-0 items-center gap-1.5" data-testid="program-switcher-mobile">
        <Select value={value} disabled={disabled} onValueChange={setActiveProgram}>
          <SelectTrigger
            aria-label={`Active sales program: ${disabled ? placeholder : activeName}`}
            className="h-9 min-w-0 max-w-[9.5rem] border-input bg-background px-2.5 text-xs font-medium [&>span]:truncate"
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>{items}</SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="px-3 py-2" data-testid="program-switcher">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">
        Sales program
      </span>
      <Select value={value} disabled={disabled} onValueChange={setActiveProgram}>
        <SelectTrigger
          aria-label="Active sales program"
          className={cn(
            "h-10 w-full border-sidebar-border bg-sidebar-accent/60 px-3 text-sm font-medium",
            "text-sidebar-foreground shadow-none hover:border-primary/60",
            "data-[placeholder]:text-sidebar-foreground/60 [&>span]:truncate",
          )}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>{items}</SelectContent>
      </Select>
      {empty && (
        <span role="status" className="mt-1.5 block text-xs text-sidebar-foreground/70">
          {NO_PROGRAMS_ASSIGNED_MESSAGE}
        </span>
      )}
    </div>
  );
}

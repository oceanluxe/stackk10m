import {
  ALL_PROGRAMS, NO_PROGRAMS_ASSIGNED_MESSAGE, gardenVisibleForCaller, visibleProgramsForCaller,
} from "@shared/programs";
import { setActiveProgram } from "@/lib/activeProgram";
import { useActiveProgramConfig } from "@/lib/programConfig";

export { getActiveProgram } from "@/lib/activeProgram";

/** Program switcher. Rendered in the desktop sidebar AND (compact) in the
 *  mobile header/drawer, so the active program is visible and changeable
 *  below 1024px too (P0 slice 6).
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

  if (compact) {
    return (
      <label className="flex min-w-0 items-center gap-1.5" data-testid="program-switcher-mobile">
        <span className="sr-only">Active sales program: {disabled ? placeholder : activeName}</span>
        <select
          aria-label={`Active sales program: ${disabled ? placeholder : activeName}`}
          value={disabled ? "" : slug}
          disabled={disabled}
          onChange={(e) => setActiveProgram(e.target.value)}
          className="h-9 min-w-0 max-w-[9.5rem] truncate rounded-md border border-input bg-background px-2 text-xs font-medium disabled:opacity-60"
        >
          {disabled && <option value="">{placeholder}</option>}
          {showGarden && !disabled && <option value={ALL_PROGRAMS}>All programs (garden)</option>}
          {!disabled && visible.map((p) => (
            <option key={p.slug} value={p.slug}>{p.name}</option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <label style={{ display: "block", padding: "8px 12px", fontSize: 13 }} data-testid="program-switcher">
      Sales program
      <select
        aria-label="Active sales program"
        value={disabled ? "" : slug}
        disabled={disabled}
        onChange={(e) => setActiveProgram(e.target.value)}
        style={{ width: "100%", marginTop: 4 }}
      >
        {disabled && <option value="">{placeholder}</option>}
        {showGarden && !disabled && <option value={ALL_PROGRAMS}>All programs (garden)</option>}
        {!disabled && visible.map((p) => (
          <option key={p.slug} value={p.slug}>{p.name}</option>
        ))}
      </select>
      {empty && (
        <span role="status" style={{ display: "block", marginTop: 4, fontSize: 12, opacity: 0.75 }}>
          {NO_PROGRAMS_ASSIGNED_MESSAGE}
        </span>
      )}
    </label>
  );
}

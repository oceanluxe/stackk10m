import { ALL_PROGRAMS } from "@shared/programs";
import { setActiveProgram } from "@/lib/activeProgram";
import { useActiveProgramConfig } from "@/lib/programConfig";

export { getActiveProgram } from "@/lib/activeProgram";

/** Program switcher. Rendered in the desktop sidebar AND (compact) in the
 *  mobile header/drawer, so the active program is visible and changeable
 *  below 1024px too (P0 slice 6). Options are limited to the caller's
 *  memberships when memberships exist (admins see all). */
export function ProgramSwitcher({ compact = false }: { compact?: boolean }) {
  const { slug, programs, memberships, isAdmin, gardenViewAvailable, garden, program } =
    useActiveProgramConfig();
  const visible = !isAdmin && memberships.length > 0
    ? programs.filter((p) => memberships.includes(p.slug))
    : programs;
  const activeName = garden ? "All programs (garden)" : program.name;

  if (compact) {
    return (
      <label className="flex min-w-0 items-center gap-1.5" data-testid="program-switcher-mobile">
        <span className="sr-only">Active sales program: {activeName}</span>
        <select
          aria-label={`Active sales program: ${activeName}`}
          value={slug}
          onChange={(e) => setActiveProgram(e.target.value)}
          className="h-9 min-w-0 max-w-[9.5rem] truncate rounded-md border border-input bg-background px-2 text-xs font-medium"
        >
          {gardenViewAvailable && <option value={ALL_PROGRAMS}>All programs (garden)</option>}
          {visible.map((p) => (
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
        value={slug}
        onChange={(e) => setActiveProgram(e.target.value)}
        style={{ width: "100%", marginTop: 4 }}
      >
        {gardenViewAvailable && <option value={ALL_PROGRAMS}>All programs (garden)</option>}
        {visible.map((p) => (
          <option key={p.slug} value={p.slug}>{p.name}</option>
        ))}
      </select>
    </label>
  );
}

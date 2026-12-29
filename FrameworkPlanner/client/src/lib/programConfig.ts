import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { getStoredProgramSlug, setActiveProgram, useActiveProgram } from "@/lib/activeProgram";
import {
  ALL_PROGRAMS, SEED_PROGRAMS, resolveActiveProgramSlug, seedProgram, type ProgramConfig,
} from "@shared/programs";
import type { TenantTier } from "@shared/tenant";

/** Active program config (labels/modules/custom fields) + tier + garden flag.
 *  Falls back to seed config so labels render before the API answers.
 *
 *  P0 slice 6: once the server's program list + memberships arrive, the
 *  stored slug is validated against them. A stale localStorage slug
 *  (deleted program, revoked membership, garden on external) is cleared
 *  and replaced with the caller's own program instead of silently filing
 *  work under it — critical on mobile, where the switcher used to be
 *  unreachable below 1024px. */
export function useActiveProgramConfig(): {
  slug: string; garden: boolean; tier: TenantTier;
  program: ProgramConfig; programs: ProgramConfig[]; gardenViewAvailable: boolean;
  memberships: string[]; isAdmin: boolean;
  /** True once /api/programs answered. Before that, memberships/isAdmin are
   *  unknown — the switcher must show a loading state, never all programs. */
  programsLoaded: boolean;
} {
  const slug = useActiveProgram();
  const { data } = useQuery<any>({ queryKey: ["/api/programs"], retry: false, staleTime: 60_000,
    queryFn: async () => (await apiRequest("GET", "/api/programs")).json() });
  const programs: ProgramConfig[] = data?.programs?.length ? data.programs : SEED_PROGRAMS;
  const memberships: string[] = Array.isArray(data?.memberships) ? data.memberships : [];
  const isAdmin = Boolean(data?.isAdmin);
  const gardenViewAvailable = Boolean(data?.gardenViewAvailable);

  useEffect(() => {
    if (!data?.programs?.length) return; // never clear on seed fallback
    const resolved = resolveActiveProgramSlug({
      stored: getStoredProgramSlug(),
      programs: data.programs,
      memberships,
      isAdmin,
      gardenViewAvailable,
    });
    if (resolved.cleared || (!resolved.valid && getStoredProgramSlug())) {
      setActiveProgram(resolved.slug);
    } else if (!getStoredProgramSlug() && resolved.slug !== slug) {
      setActiveProgram(resolved.slug);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const garden = slug === ALL_PROGRAMS;
  const program = programs.find((p: any) => p.slug === slug)
    || seedProgram(slug) || seedProgram("wholesaling")!;
  return { slug, garden, tier: (data?.tier || "internal") as TenantTier,
    program, programs, gardenViewAvailable, memberships, isAdmin,
    programsLoaded: Boolean(data?.programs?.length) };
}

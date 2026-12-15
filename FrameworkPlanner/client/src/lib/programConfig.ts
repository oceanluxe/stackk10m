import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useActiveProgram } from "@/lib/activeProgram";
import { ALL_PROGRAMS, SEED_PROGRAMS, seedProgram, type ProgramConfig } from "@shared/programs";
import type { TenantTier } from "@shared/tenant";

/** Active program config (labels/modules/custom fields) + tier + garden flag.
 *  Falls back to seed config so labels render before the API answers. */
export function useActiveProgramConfig(): {
  slug: string; garden: boolean; tier: TenantTier;
  program: ProgramConfig; programs: ProgramConfig[]; gardenViewAvailable: boolean;
} {
  const slug = useActiveProgram();
  const { data } = useQuery<any>({ queryKey: ["/api/programs"], retry: false, staleTime: 60_000,
    queryFn: async () => (await apiRequest("GET", "/api/programs")).json() });
  const programs: ProgramConfig[] = data?.programs?.length ? data.programs : SEED_PROGRAMS;
  const garden = slug === ALL_PROGRAMS;
  const program = programs.find((p: any) => p.slug === slug)
    || seedProgram(slug) || seedProgram("wholesaling")!;
  return { slug, garden, tier: (data?.tier || "internal") as TenantTier,
    program, programs, gardenViewAvailable: Boolean(data?.gardenViewAvailable) };
}

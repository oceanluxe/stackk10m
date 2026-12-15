import { useQuery } from "@tanstack/react-query";

/**
 * Gap 1: single-source counts from GET /api/metrics/truthful-counts.
 * Server aggregates the FULL dataset (TEST + archived excluded); pages use
 * these for headline/tab/pipeline counts and fall back to their locally
 * loaded rows only while this is loading or if the endpoint fails.
 */
export interface TruthfulCounts {
  leadsTotal: number;
  leadsArchived: number;
  leadsNew: number;
  leadsActive: number;
  leadsByStatus: Record<string, number>;
  opportunitiesTotal: number;
  opportunitiesByStage: Record<string, number>;
  opportunitiesByStatus: Record<string, number>;
  contractsTotal: number;
  contractsArchived: number;
  contractsByStatus: Record<string, number>;
  contractsSigned: number;
  contractsPending: number;
  contractsCompleted: number;
  contractDocumentsTotal: number;
  contractDocumentsByStatus: Record<string, number>;
  contractDocumentsInFlight: number;
  campaignsTotal: number;
  campaignsByStatus: Record<string, number>;
  tasksTotal: number;
  tasksOpen: number;
  tasksCompleted: number;
  tasksOverdue: number;
  tasksToday: number;
  tasksNext7Days: number;
  tasksNoDueDate: number;
  tasksFollowUps: number;
  tasksFollowUpsDueToday: number;
  tasksAdmin: number;
  pipelineValue: number;
  taskScopeAssignedToUserId: number | null;
  testExcluded: Record<string, number>;
}

export function useTruthfulCounts(opts?: { assignedToUserId?: number | null; enabled?: boolean }) {
  const assigned = opts?.assignedToUserId ?? null;
  const key = assigned
    ? `/api/metrics/truthful-counts?assignedToUserId=${assigned}`
    : "/api/metrics/truthful-counts";
  const query = useQuery<TruthfulCounts>({
    queryKey: [key],
    enabled: opts?.enabled ?? true,
    retry: false,
    staleTime: 30_000,
  });
  return { counts: query.data, isLoading: query.isLoading, isError: query.isError };
}

/** Server count when present, otherwise the locally-loaded fallback. */
export function serverOr(serverValue: number | undefined | null, fallback: number): number {
  return typeof serverValue === "number" && Number.isFinite(serverValue) ? serverValue : fallback;
}

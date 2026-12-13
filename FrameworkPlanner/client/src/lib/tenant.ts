// Gap 5: tenant tier/branding/activation for the UI. One query, shared cache.
// While loading (or on error) we fall back to the internal default so the
// Ocean Luxe shell never flashes missing nav; the server guard is the
// enforcement of record for external tenants.
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/contexts/AuthContext";
import {
  tenantConfig, emptyActivation, navVisibleForTenant,
  type ActivationState, type TenantConfig,
} from "@shared/tenant";

export type TenantState = TenantConfig & {
  teamId: number | null;
  source: string;
  activation: ActivationState;
  activationProgress: { done: number; total: number; complete: boolean };
  internalOnlyFeatures: string[];
  featureLabels: Record<string, string>;
  isLoading: boolean;
  featureEnabled: (feature: string) => boolean;
  navVisible: (href: string) => boolean;
};

export function useTenant(): TenantState {
  const { isAuthenticated } = useAuth();
  const { data, isLoading } = useQuery<any>({
    queryKey: ["/api/tenant/config"],
    enabled: isAuthenticated,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/tenant/config");
      return await res.json();
    },
  });
  const cfg: TenantConfig = data
    ? { tier: data.tier, monthlyPriceUsd: data.monthlyPriceUsd, branding: data.branding,
        aiAssistantIncluded: data.aiAssistantIncluded,
        aiAssistantSetupAtActivation: data.aiAssistantSetupAtActivation, features: data.features }
    : tenantConfig();

  useEffect(() => {
    if (!data) return;
    document.documentElement.style.setProperty("--tenant-primary", cfg.branding.primaryColor);
    if (cfg.branding.productName) document.title = cfg.branding.productName;
  }, [data, cfg.branding.primaryColor, cfg.branding.productName]);

  return {
    ...cfg,
    teamId: data?.teamId ?? null,
    source: data?.source ?? "default",
    activation: data?.activation ?? emptyActivation(),
    activationProgress: data?.activationProgress ?? { done: 0, total: 5, complete: false },
    internalOnlyFeatures: data?.internalOnlyFeatures ?? ["dialer", "rvm", "skip_trace"],
    featureLabels: data?.featureLabels ?? {},
    isLoading,
    featureEnabled: (feature: string) => cfg.features[feature] === true,
    navVisible: (href: string) => navVisibleForTenant(cfg, href),
  };
}

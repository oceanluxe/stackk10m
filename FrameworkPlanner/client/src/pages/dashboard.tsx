import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Layout } from "@/components/layout/Layout";
import { ArrowUpRight, DollarSign, Users, Briefcase, Activity, User, Building2, FileText, Clock, Trash2, Phone, Plus } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { MotivationalBanner } from "@/components/dashboard/MotivationalBanner";
import { PendingDocsBanner } from "@/components/onboarding/PendingDocsBanner";
import { PipelineBar } from "@/components/dashboard/PipelineBar";
import { ProgramPipelinePanel } from "@/components/dashboard/ProgramPipelinePanel";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useLocation } from "wouter";
import { computeDealMetrics } from "@/lib/deal-metrics";
import { useTruthfulCounts, serverOr } from "@/hooks/useTruthfulCounts";
import { useActiveProgramConfig } from "@/lib/programConfig";
import { programLabel } from "@shared/programs";

interface ActivityLog {
  id: number;
  userId: number;
  action: string;
  description: string;
  metadata: string;
  createdAt: string;
  groupCount?: number;
  user: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    hasProfilePicture?: boolean;
    avatarUrl?: string | null;
  } | null;
}

interface TeamMember {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  hasProfilePicture?: boolean;
  avatarUrl?: string | null;
  isActive: boolean;
}

function getActionIcon(action: string) {
  if (action.includes('property')) return Building2;
  if (action.includes('lead')) return Users;
  if (action.includes('contract')) return FileText;
  if (action.includes('timesheet')) return Clock;
  if (action.includes('delete')) return Trash2;
  return Activity;
}

function getActionColor(action: string) {
  if (action.includes('created')) return 'text-green-600';
  if (action.includes('updated')) return 'text-blue-600';
  if (action.includes('deleted')) return 'text-red-600';
  return 'text-muted-foreground';
}

function formatTimeAgo(dateString: string | null): string {
  if (!dateString) return "Recently";
  
  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  
  if (diffInSeconds < 60) return "Just now";
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)} min ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)} hours ago`;
  if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)} days ago`;
  return date.toLocaleDateString();
}

export default function Dashboard() {
  const [, setLocation] = useLocation();
  const { slug: activeProgram, garden, program } = useActiveProgramConfig();
  const { data: leadsResp, isLoading: leadsLoading } = useQuery<any>({
    queryKey: [`/api/leads?limit=500&program=${encodeURIComponent(activeProgram)}`],
  });
  const leads = Array.isArray(leadsResp?.items) ? leadsResp.items : [];

  // True DB counts for widgets that would otherwise be capped by list fetches.
  const { data: stats } = useQuery<any>({
    queryKey: [`/api/dashboard/stats?program=${encodeURIComponent(activeProgram)}`],
  });

  // Gap 1: headline counts from the full dataset (TEST/archived excluded);
  // locally loaded rows are only the loading/error fallback.
  const { counts: truthful } = useTruthfulCounts();
  // Single-call dashboard summary — replaces 9 separate queries for KPIs
  const { data: summary } = useQuery<any>({
    queryKey: ['/api/dashboard/summary'],
    staleTime: 60000, // Cache for 1 minute
  });

  const tasksKey = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
    const todayEnd = new Date(tomorrowStart.getTime() - 1);
    const p = new URLSearchParams();
    p.set("status", "open");
    p.set("includeCompleted", "false");
    p.set("limit", "200");
    p.set("program", activeProgram);
    p.set("dueTo", todayEnd.toISOString());
    return `/api/tasks?${p.toString()}`;
  }, [activeProgram]);

  const { data: tasksResp } = useQuery<any>({
    queryKey: [tasksKey],
  });
  const tasks = Array.isArray(tasksResp?.items) ? tasksResp.items : [];

  const { data: properties = [], isLoading: propertiesLoading } = useQuery<any[]>({
    queryKey: [`/api/opportunities?program=${encodeURIComponent(activeProgram)}`],
  });

  const { data: contracts = [], isLoading: contractsLoading } = useQuery<any[]>({
    queryKey: [`/api/contracts?program=${encodeURIComponent(activeProgram)}`],
  });

  const { data: contractDocuments = [] } = useQuery<any[]>({
    queryKey: ['/api/contract-documents'],
  });

  // DEV-002: the per-deal ledger is a first-class revenue source — pipeline
  // closes (no contract document) record here.
  const { data: dealLedger = [] } = useQuery<any[]>({
    queryKey: ['/api/deal-assignments?status=closed'],
  });

  const { data: activityLogs = [] } = useQuery<ActivityLog[]>({
    queryKey: ['/api/activity?group=true&windowMinutes=15'],
    refetchInterval: 30000,
  });

  const { data: allUsers = [] } = useQuery<TeamMember[]>({
    queryKey: ['/api/users'],
  });

  const isLoading = leadsLoading || propertiesLoading || contractsLoading;

  const activeTeamMembers = allUsers.filter(user => user.isActive);

  const needsAttention = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
    const staleCutoff = new Date(todayStart.getTime() - 14 * 24 * 60 * 60 * 1000);
    const staleCutoffYmd = `${staleCutoff.getFullYear()}-${String(staleCutoff.getMonth() + 1).padStart(2, "0")}-${String(staleCutoff.getDate()).padStart(2, "0")}`;

    // Prefer true DB counts; fall back to the (capped) fetched list while loading.
    const staleLeads = (leads || []).filter((l: any) => {
      const lastTouch = l?.lastTouchAt ? new Date(l.lastTouchAt) : null;
      if (!lastTouch || Number.isNaN(lastTouch.valueOf())) return true;
      return lastTouch.getTime() < staleCutoff.getTime();
    });
    const staleLeadsTop = Array.isArray(stats?.staleLeadsTop)
      ? stats.staleLeadsTop
      : [...staleLeads]
          .sort((a: any, b: any) => {
            const aT = a?.lastTouchAt ? new Date(a.lastTouchAt).getTime() : 0;
            const bT = b?.lastTouchAt ? new Date(b.lastTouchAt).getTime() : 0;
            return aT - bT;
          })
          .slice(0, 5);

    const overdueTasks = (tasks || []).filter((t: any) => {
      if (!t?.dueAt) return false;
      const d = new Date(t.dueAt);
      if (Number.isNaN(d.valueOf())) return false;
      return d.getTime() < todayStart.getTime();
    });
    const overdueTasksTop = [...overdueTasks]
      .sort((a: any, b: any) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
      .slice(0, 5);

    const followUpsDue = (tasks || []).filter((t: any) => {
      if (!t?.dueAt) return false;
      const d = new Date(t.dueAt);
      if (Number.isNaN(d.valueOf())) return false;
      const type = String(t?.type || "").toLowerCase();
      const isToday = d.getTime() >= todayStart.getTime() && d.getTime() < tomorrowStart.getTime();
      return isToday && (type === "follow_up" || type === "call");
    });
    const followUpsDueTop = [...followUpsDue]
      .sort((a: any, b: any) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
      .slice(0, 5);

    const inFlightContracts = (contractDocuments || []).filter((c: any) => c.status === "draft" || c.status === "sent" || c.status === "executed");
    const inFlightContractsTop = [...inFlightContracts]
      .sort((a: any, b: any) => {
        const aT = a?.updatedAt ? new Date(a.updatedAt).getTime() : (a?.createdAt ? new Date(a.createdAt).getTime() : 0);
        const bT = b?.updatedAt ? new Date(b.updatedAt).getTime() : (b?.createdAt ? new Date(b.createdAt).getTime() : 0);
        return aT - bT;
      })
      .slice(0, 5);

    // Contract expiry automation: expiring soon (within window) + already expired.
    // Expiry lives on the signature-store contracts (expiresAt); terminal + voided
    // statuses never surface here.
    const expiryTerminal = new Set(["executed", "voided", "declined", "expired"]);
    const expiryWarnCutoff = new Date(todayStart.getTime() + 5 * 24 * 60 * 60 * 1000);
    const isLiveForExpiry = (c: any) => {
      if (!c?.expiresAt) return false;
      const d = new Date(c.expiresAt);
      if (Number.isNaN(d.valueOf())) return false;
      return !expiryTerminal.has(String(c.status || ""));
    };
    const expiringSoon = (contracts || []).filter((c: any) => {
      if (!isLiveForExpiry(c)) return false;
      const d = new Date(c.expiresAt);
      return d.getTime() >= now.getTime() && d.getTime() <= expiryWarnCutoff.getTime();
    });
    const expiringSoonTop = [...expiringSoon]
      .sort((a: any, b: any) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime())
      .slice(0, 5);
    const expiredContracts = (contracts || []).filter((c: any) => {
      if (String(c?.status || "") === "expired") return true;
      return isLiveForExpiry(c) && new Date(c.expiresAt).getTime() < now.getTime();
    });
    const expiredContractsTop = [...expiredContracts]
      .sort((a: any, b: any) => new Date(b.expiresAt).getTime() - new Date(a.expiresAt).getTime())
      .slice(0, 5);

    return {
      staleCutoffYmd,
      staleLeadsCount: typeof stats?.staleLeadsCount === "number" ? stats.staleLeadsCount : staleLeads.length,
      staleLeadsTop,
      overdueTasksCount: serverOr(truthful?.tasksOverdue, overdueTasks.length),
      overdueTasksTop,
      followUpsDueCount: serverOr(truthful?.tasksFollowUpsDueToday, followUpsDue.length),
      followUpsDueTop,
      inFlightContractsCount: serverOr(truthful?.contractDocumentsInFlight, inFlightContracts.length),
      inFlightContractsTop,
      expiringSoonCount: expiringSoon.length,
      expiringSoonTop,
      expiredContractsCount: expiredContracts.length,
      expiredContractsTop,
    };
  }, [leads, tasks, contractDocuments, contracts, stats, truthful]);

  const kpiData = useMemo(() => {
    // Use summary endpoint when available (1 query vs 9) — fall back to client calc
    const useSummary = !!summary?.leads;

    // N1: revenue comes from the shared metrics helper (same rule as Analytics)
    // so the two pages can't disagree on dollars.
    // DEV-002: the deal ledger feeds the helper too, so pipeline closes count.
    const metrics = computeDealMetrics(contracts, contractDocuments, { ledger: dealLedger });
    const totalAssignmentFees = metrics.revenue;
    // F1 (2026-09-16 audit): the closed-deal COUNT comes from the same
    // opportunities rows the pipeline board counts (stage === 'closed') —
    // the KPI and /opportunities can no longer disagree. Revenue stays
    // ledger-derived above.
    // Truthful full-dataset counts first, then main's summary endpoint,
    // then locally loaded rows.
    const closedDeals = serverOr(
      truthful?.opportunitiesByStage?.closed,
      useSummary ? Number(summary.properties.closed || 0) : properties.filter((p: any) => String(p.stage || "") === "closed").length,
    );

    const activeLeads = serverOr(
      truthful?.leadsActive,
      useSummary
        ? Number(summary.leads.active || 0)
        : typeof stats?.activeLeads === "number"
          ? stats.activeLeads
          : leads.filter((lead: any) =>
              lead.status === 'new' || lead.status === 'contacted' || lead.status === 'qualified'
            ).length,
    );

    const dealsInPipeline = serverOr(truthful?.contractDocumentsInFlight, contractDocuments.filter(doc =>
      doc.status === 'draft' || doc.status === 'sent' || doc.status === 'executed'
    ).length);
    const dealsInPipelineCount = dealsInPipeline;

    // Pipeline value: use summary when available, else client-side calc
    // over the in-flight contract documents.
    const pipelineValue = useSummary
      ? Number(summary.contracts.pipelineValue || 0)
      : contractDocuments
          .filter(doc => doc.status === 'draft' || doc.status === 'sent' || doc.status === 'executed')
          .reduce((sum: number, doc: any) => {
            try {
              const md = doc.mergeData
                ? typeof doc.mergeData === "string"
                  ? JSON.parse(doc.mergeData)
                  : doc.mergeData
                : {};
              const fee = parseFloat(String(md?.closingData?.assignmentFee ?? md?.assignmentFee ?? doc.assignmentFee ?? "0"));
              return sum + (Number.isFinite(fee) ? fee : 0);
            } catch {
              return sum;
            }
          }, 0);

    const totalLeads = serverOr(truthful?.leadsTotal, typeof stats?.activeLeads === "number" ? stats.activeLeads : leads.length);
    const conversionRate = totalLeads > 0 
      ? ((closedDeals / totalLeads) * 100).toFixed(1)
      : "0.0";

    return [
      {
        title: "Revenue from Closed Deals",
        value: totalAssignmentFees > 0 ? `$${totalAssignmentFees.toLocaleString()}` : "$0",
        change: closedDeals > 0 ? `${closedDeals} closed deals` : "No closed deals yet",
        trend: "up",
        icon: DollarSign,
        description: "",
        // N10: the canonical "closed" documents live in the generator store's
        // Closing tab; the old status=closed deep-link filtered a vocabulary
        // this store doesn't use.
        href: "/contracts?tab=closing",
      },
      {
        title: "Active Leads",
        value: activeLeads.toString(),
        change: activeLeads ? `${activeLeads} total leads` : "No leads yet",
        trend: "neutral",
        icon: Users,
        description: "",
        href: "/leads?statusIn=new,contacted,qualified&sortKey=oldest_untouched&sortDir=asc",
      },
      {
        title: "Deals in Pipeline",
        value: dealsInPipelineCount.toString(),
        change: pipelineValue > 0 ? `$${pipelineValue.toLocaleString()} potential` : `${serverOr(truthful?.contractDocumentsTotal, contractDocuments.length)} total contracts`,
        trend: "neutral",
        icon: Briefcase,
        description: "",
        href: "/contracts?tab=list&statusIn=draft,sent,executed",
      },
      {
        title: "Pipeline Value",
        value: pipelineValue > 0 ? `$${pipelineValue.toLocaleString()}` : "$0",
        change: dealsInPipelineCount > 0 ? `${dealsInPipelineCount} active deals` : "No active deals",
        trend: "up",
        icon: DollarSign,
        description: "",
        href: "/contracts?tab=list&statusIn=draft,sent,executed",
      },
      {
        title: "Conversion Rate",
        value: `${conversionRate}%`,
        change: closedDeals > 0 ? `${closedDeals} closed` : "No closed deals",
        trend: "neutral",
        icon: Activity,
        description: "",
        href: "/analytics",
      }
    ];
  }, [leads, properties, contracts, contractDocuments, stats, dealLedger, truthful, summary]);

  const groupedActivityLogs = useMemo((): ActivityLog[] => {
    const windowMs = 15 * 60 * 1000;
    const userById = new Map<number, TeamMember>();
    for (const u of allUsers || []) {
      if (u && typeof u.id === "number") userById.set(u.id, u);
    }
    const out: Array<ActivityLog & { __groupKey?: string }> = [];
    for (const raw of activityLogs || []) {
      const weight = typeof raw.groupCount === "number" && Number.isFinite(raw.groupCount) && raw.groupCount > 1 ? raw.groupCount : 1;
      const createdAtMs = new Date(raw.createdAt as any).getTime();
      const key = `${raw.userId}|${raw.action}|${raw.description || ""}`;
      const last = out[out.length - 1];
      if (last && last.__groupKey === key) {
        const lastMs = new Date(last.createdAt as any).getTime();
        if (Number.isFinite(lastMs) && Number.isFinite(createdAtMs) && lastMs - createdAtMs <= windowMs) {
          last.groupCount = Number(last.groupCount || 1) + weight;
          continue;
        }
      }
      const actor = raw.userId != null ? userById.get(Number(raw.userId)) : undefined;
      out.push({
        ...raw,
        user: actor
          ? { id: actor.id, firstName: actor.firstName || "", lastName: actor.lastName || "", email: actor.email || "", hasProfilePicture: !!actor.hasProfilePicture, avatarUrl: actor.avatarUrl }
          : (raw as any).user ?? null,
        groupCount: weight,
        __groupKey: key,
      });
    }
    return out.map(({ __groupKey, ...rest }) => rest);
  }, [activityLogs, allUsers]);

  const chartData = useMemo(() => {
    if (contracts.length === 0) {
      return [
        { name: "Jan", value: 0 },
        { name: "Feb", value: 0 },
        { name: "Mar", value: 0 },
        { name: "Apr", value: 0 },
        { name: "May", value: 0 },
        { name: "Jun", value: 0 },
      ];
    }

    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const contractsByMonth: { [key: string]: number } = {};

    contracts.forEach(contract => {
      if (contract.createdAt) {
        const date = new Date(contract.createdAt);
        const monthName = monthNames[date.getMonth()];
        
        if (!contractsByMonth[monthName]) {
          contractsByMonth[monthName] = 0;
        }
        contractsByMonth[monthName] += parseFloat(contract.amount) || 0;
      }
    });

    const result = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthName = monthNames[monthDate.getMonth()];
      result.push({
        name: monthName,
        value: contractsByMonth[monthName] || 0
      });
    }

    return result;
  }, [contracts]);

  if (isLoading) {
    return (
      <Layout>
        <MotivationalBanner />
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight text-foreground" data-testid="page-title">{garden ? "All Programs (Garden)" : programLabel(program, "dashboard")}</h1>
          <p className="text-muted-foreground">{garden ? "Every program, one garden view." : `Overview of ${program.name} operations and performance metrics.`}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map(i => (
            <Card key={i} className="animate-pulse">
              <CardHeader className="pb-2">
                <div className="h-4 w-24 bg-muted rounded"></div>
              </CardHeader>
              <CardContent>
                <div className="h-8 w-32 bg-muted rounded mb-2"></div>
                <div className="h-3 w-20 bg-muted rounded"></div>
              </CardContent>
            </Card>
          ))}
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <MotivationalBanner />
      <PendingDocsBanner />
      <PipelineBar />
      <ProgramPipelinePanel />
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight text-foreground" data-testid="page-title">{garden ? "All Programs (Garden)" : programLabel(program, "dashboard")}</h1>
        <p className="text-muted-foreground">{garden ? "Every program, one garden view." : `Overview of ${program.name} operations and performance metrics.`}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => setLocation("/leads?add=1")}>
          <Plus className="mr-2 h-4 w-4" />
          Add Lead
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setLocation("/phone")}>
          <Phone className="mr-2 h-4 w-4" />
          Start Dialing
        </Button>
        <Button size="sm" variant="outline" onClick={() => setLocation("/playground")}>
          <Activity className="mr-2 h-4 w-4" />
          Resume Playground
        </Button>
        <Button size="sm" variant="outline" onClick={() => setLocation("/contract-generator")}>
          <FileText className="mr-2 h-4 w-4" />
          New Contract
        </Button>
        <Button size="sm" variant="outline" onClick={() => setLocation("/leads?sortKey=highest_score&sortDir=desc&scoreMin=70")}>
          <Users className="mr-2 h-4 w-4" />
          View Hot Leads
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {kpiData.map((kpi) => (
          <button
            key={kpi.title}
            type="button"
            className="text-left"
            onClick={() => setLocation(kpi.href)}
          >
            <Card className="hover-elevate transition-all duration-200" data-testid={`kpi-${kpi.title.toLowerCase().replace(/\s+/g, '-')}`}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  {kpi.title}
                </CardTitle>
                <kpi.icon className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold" data-testid={`value-${kpi.title.toLowerCase().replace(/\s+/g, '-')}`}>
                  {kpi.value}
                </div>
                <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                  <span className="text-muted-foreground">
                    {kpi.change}
                  </span>
                  {kpi.description}
                </p>
              </CardContent>
            </Card>
          </button>
        ))}
      </div>

      <Card className="hover-elevate">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            Needs Attention Now
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-muted-foreground">Stale leads (14+ days)</div>
                <button
                  type="button"
                  className="inline-flex items-center text-xs text-primary hover:underline"
                  onClick={() => setLocation(`/leads?lastTouchTo=${encodeURIComponent(needsAttention.staleCutoffYmd)}&sortKey=oldest_untouched&sortDir=asc`)}
                >
                  Open <ArrowUpRight className="ml-1 h-3 w-3" />
                </button>
              </div>
              <div className="text-2xl font-bold">{needsAttention.staleLeadsCount.toLocaleString()}</div>
              <div className="space-y-2">
                {needsAttention.staleLeadsTop.length ? (
                  needsAttention.staleLeadsTop.map((l: any) => (
                    <button
                      key={l.id}
                      type="button"
                      className="w-full rounded-md border border-border px-2 py-2 text-left hover:bg-muted/50"
                      onClick={() =>
                        setLocation(
                          `/leads?lastTouchTo=${encodeURIComponent(needsAttention.staleCutoffYmd)}&sortKey=oldest_untouched&sortDir=asc&leadId=${encodeURIComponent(
                            String(l.id),
                          )}`,
                        )
                      }
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-medium line-clamp-2">{l.address || "Lead"}</div>
                        <div className="text-xs text-muted-foreground">{formatTimeAgo(l.lastTouchAt || null)}</div>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{[l.city, l.state].filter(Boolean).join(", ")}</div>
                    </button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground">Nothing stale right now</div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-muted-foreground">Overdue tasks</div>
                <button type="button" className="inline-flex items-center text-xs text-primary hover:underline" onClick={() => setLocation(`/today`)}>
                  Open <ArrowUpRight className="ml-1 h-3 w-3" />
                </button>
              </div>
              <div className="text-2xl font-bold">{needsAttention.overdueTasksCount.toLocaleString()}</div>
              <div className="space-y-2">
                {needsAttention.overdueTasksTop.length ? (
                  needsAttention.overdueTasksTop.map((t: any) => (
                    <button
                      key={t.id}
                      type="button"
                      className="w-full rounded-md border border-border px-2 py-2 text-left hover:bg-muted/50"
                      onClick={() => setLocation(`/today`)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-medium line-clamp-2">{t.title || "Task"}</div>
                        <div className="text-xs text-muted-foreground">{t.dueAt ? new Date(t.dueAt).toLocaleDateString() : ""}</div>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">Overdue</div>
                    </button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground">No overdue tasks</div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-muted-foreground">Follow-ups due today</div>
                <button type="button" className="inline-flex items-center text-xs text-primary hover:underline" onClick={() => setLocation(`/today`)}>
                  Open <ArrowUpRight className="ml-1 h-3 w-3" />
                </button>
              </div>
              <div className="text-2xl font-bold">{needsAttention.followUpsDueCount.toLocaleString()}</div>
              <div className="space-y-2">
                {needsAttention.followUpsDueTop.length ? (
                  needsAttention.followUpsDueTop.map((t: any) => (
                    <button
                      key={t.id}
                      type="button"
                      className="w-full rounded-md border border-border px-2 py-2 text-left hover:bg-muted/50"
                      onClick={() => setLocation(`/today`)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-medium line-clamp-2">{t.title || "Follow-up"}</div>
                        <div className="text-xs text-muted-foreground">{t.dueAt ? formatTimeAgo(t.dueAt) : ""}</div>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{String(t.type || "").replaceAll("_", " ")}</div>
                    </button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground">No follow-ups due today</div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-muted-foreground">Expiring offers (≤5 days)</div>
                <button
                  type="button"
                  className="inline-flex items-center text-xs text-primary hover:underline"
                  onClick={() => setLocation(`/contracts?tab=list&statusIn=ready_to_send,sent,viewed,partially_signed`)}
                >
                  Open <ArrowUpRight className="ml-1 h-3 w-3" />
                </button>
              </div>
              <div className="text-2xl font-bold">{needsAttention.expiringSoonCount.toLocaleString()}</div>
              <div className="space-y-2">
                {needsAttention.expiringSoonTop.length ? (
                  needsAttention.expiringSoonTop.map((c: any) => {
                    const days = Math.max(0, Math.ceil((new Date(c.expiresAt).getTime() - Date.now()) / 86400000));
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className="w-full rounded-md border border-border px-2 py-2 text-left hover:bg-muted/50"
                        onClick={() => setLocation(`/contracts/${c.id}`)}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-medium line-clamp-2">{c.title || "Contract"}</div>
                          <Badge variant="outline" className="shrink-0">{days === 0 ? "Today" : `${days}d left`}</Badge>
                        </div>
                        <div className="text-xs text-muted-foreground truncate">Expires {new Date(c.expiresAt).toLocaleDateString()}</div>
                      </button>
                    );
                  })
                ) : (
                  <div className="text-xs text-muted-foreground">No offers expiring soon</div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-muted-foreground">Expired offers</div>
                <button
                  type="button"
                  className="inline-flex items-center text-xs text-primary hover:underline"
                  onClick={() => setLocation(`/contracts?tab=list&statusIn=expired`)}
                >
                  Open <ArrowUpRight className="ml-1 h-3 w-3" />
                </button>
              </div>
              <div className="text-2xl font-bold">{needsAttention.expiredContractsCount.toLocaleString()}</div>
              <div className="space-y-2">
                {needsAttention.expiredContractsTop.length ? (
                  needsAttention.expiredContractsTop.map((c: any) => (
                    <button
                      key={c.id}
                      type="button"
                      className="w-full rounded-md border border-border px-2 py-2 text-left hover:bg-muted/50"
                      onClick={() => setLocation(`/contracts/${c.id}`)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-medium line-clamp-2">{c.title || "Contract"}</div>
                        <Badge variant="destructive" className="shrink-0 capitalize">{String(c.status || "expired")}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">Expired {new Date(c.expiresAt).toLocaleDateString()}</div>
                    </button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground">No expired offers</div>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium text-muted-foreground">Contracts in flight</div>
                <button
                  type="button"
                  className="inline-flex items-center text-xs text-primary hover:underline"
                  onClick={() => setLocation(`/contracts?tab=list&statusIn=draft,sent,executed`)}
                >
                  Open <ArrowUpRight className="ml-1 h-3 w-3" />
                </button>
              </div>
              <div className="text-2xl font-bold">{needsAttention.inFlightContractsCount.toLocaleString()}</div>
              <div className="space-y-2">
                {needsAttention.inFlightContractsTop.length ? (
                  needsAttention.inFlightContractsTop.map((c: any) => (
                    <button
                      key={c.id}
                      type="button"
                      className="w-full rounded-md border border-border px-2 py-2 text-left hover:bg-muted/50"
                      onClick={() => setLocation(`/contracts?tab=list&statusIn=draft,sent,executed`)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-medium line-clamp-2">{c.title || "Contract"}</div>
                        <Badge variant="outline" className="capitalize">{String(c.status || "")}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground truncate">{c.documentType || "contract"}</div>
                    </button>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground">No contracts in flight</div>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <Card className="col-span-4 hover-elevate">
          <CardHeader>
            <CardTitle>Revenue Overview</CardTitle>
          </CardHeader>
          <CardContent className="pl-2">
            {chartData.every(d => d.value === 0) ? (
              <div className="h-[300px] flex items-center justify-center text-center">
                <div>
                  <DollarSign className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
                  <p className="text-muted-foreground">No revenue data yet</p>
                  <p className="text-xs text-muted-foreground mt-1">Create a contract, mark it Executed, then close it with an assignment fee.</p>
                  <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-2">
                    <Button size="sm" onClick={() => setLocation("/contracts?tab=create")}>Create contract</Button>
                    <Button size="sm" variant="outline" onClick={() => setLocation("/contracts?tab=list")}>Review contracts</Button>
                    <Button size="sm" variant="secondary" onClick={() => setLocation("/contracts?tab=closing")}>Closing module</Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                        <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                    <XAxis 
                      dataKey="name" 
                      stroke="hsl(var(--muted-foreground))" 
                      fontSize={12} 
                      tickLine={false} 
                      axisLine={false} 
                    />
                    <YAxis 
                      stroke="hsl(var(--muted-foreground))" 
                      fontSize={12} 
                      tickLine={false} 
                      axisLine={false}
                      tickFormatter={(value) => `$${value.toLocaleString()}`} 
                    />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'hsl(var(--card))', 
                        borderColor: 'hsl(var(--border))',
                        borderRadius: 'var(--radius)',
                        color: 'hsl(var(--foreground))'
                      }}
                      itemStyle={{ color: 'hsl(var(--primary))' }}
                      formatter={(value: any) => [`$${value.toLocaleString()}`, 'Revenue']}
                    />
                    <Area 
                      type="monotone" 
                      dataKey="value" 
                      stroke="hsl(var(--primary))" 
                      strokeWidth={2}
                      fillOpacity={1} 
                      fill="url(#colorValue)" 
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="col-span-3 hover-elevate">
          <CardHeader className="flex-row items-start justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Team Activity Feed
            </CardTitle>
            <Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs text-muted-foreground" onClick={() => setLocation("/team")} data-testid="team-pulse-link">
              View all
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[300px] pr-4">
              {groupedActivityLogs.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center">
                  <div>
                    <Activity className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
                    <p className="text-muted-foreground">No activity yet</p>
                    <p className="text-xs text-muted-foreground mt-1">Activity will appear as team members work</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {groupedActivityLogs.map((log) => {
                    const ActionIcon = getActionIcon(log.action);
                    return (
                      <div key={log.id} className="flex items-start gap-3 p-2 rounded-lg hover:bg-muted/50 transition-colors" data-testid={`activity-${log.id}`}>
                        <Avatar className="h-8 w-8 border">
                          {(log.user?.hasProfilePicture || log.user?.avatarUrl) && (
                            <AvatarImage src={log.user?.avatarUrl || `/api/users/${log.user!.id}/avatar`} />
                          )}
                          <AvatarFallback className="text-xs bg-primary/10 text-primary">
                            {log.user?.firstName?.[0] || log.user?.email?.[0]?.toUpperCase() || 'U'}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-sm">
                              {log.user?.firstName && log.user?.lastName 
                                ? `${log.user.firstName} ${log.user.lastName}`
                                : log.user?.email || 'Removed user'}
                            </span>
                            <ActionIcon className={`h-3.5 w-3.5 ${getActionColor(log.action)}`} />
                            {typeof log.groupCount === "number" && log.groupCount > 1 ? (
                              <Badge variant="secondary">×{log.groupCount}</Badge>
                            ) : null}
                          </div>
                          <p className="text-sm text-muted-foreground line-clamp-1">
                            {log.description}
                          </p>
                          <p className="text-xs text-muted-foreground/70 mt-0.5">
                            {formatTimeAgo(log.createdAt)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="hover-elevate">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Team Members ({activeTeamMembers.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-[200px]">
              {activeTeamMembers.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center">
                  <div>
                    <Users className="w-10 h-10 mx-auto text-muted-foreground/50 mb-2" />
                    <p className="text-sm text-muted-foreground">No team members yet</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeTeamMembers.map((member) => (
                    <div key={member.id} className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 transition-colors" data-testid={`member-${member.id}`}>
                      <Avatar className="h-10 w-10 border">
                        {(member.hasProfilePicture || member.avatarUrl) && (
                          <AvatarImage src={member.avatarUrl || `/api/users/${member.id}/avatar`} />
                        )}
                        <AvatarFallback className="bg-primary/10 text-primary font-medium">
                          {member.firstName?.[0] || member.email[0].toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm">
                          {member.firstName && member.lastName 
                            ? `${member.firstName} ${member.lastName}`
                            : member.email}
                        </p>
                        <p className="text-xs text-muted-foreground capitalize">
                          {member.role || 'Team Member'}
                        </p>
                      </div>
                      <div className="h-2 w-2 rounded-full bg-green-500" title="Online" />
                    </div>
                  ))}
                </div>
              )}
            </ScrollArea>
          </CardContent>
        </Card>

        <Card className="hover-elevate">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              Properties Overview
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="text-center p-4 bg-muted/30 rounded-lg min-w-0">
                <p className="text-3xl font-bold break-words">{serverOr(truthful?.opportunitiesTotal, properties.length)}</p>
                <p className="text-sm text-muted-foreground">Total Properties</p>
              </div>
              <div className="text-center p-4 bg-green-500/10 rounded-lg min-w-0">
                <p className="text-3xl font-bold text-green-600 break-words">
                  {serverOr(truthful?.opportunitiesByStatus?.active, properties.filter((p: any) => p.status === 'active').length)}
                </p>
                <p className="text-sm text-muted-foreground">Active</p>
              </div>
              <div className="text-center p-4 bg-blue-500/10 rounded-lg min-w-0">
                <p className="text-3xl font-bold text-blue-600 break-words">
                  {serverOr(truthful?.opportunitiesByStage?.under_contract, properties.filter((p: any) => p.status === 'under_contract').length)}
                </p>
                <p className="text-sm text-muted-foreground">Under Contract</p>
              </div>
              <div className="text-center p-4 bg-purple-500/10 rounded-lg min-w-0">
                <p className="text-3xl font-bold text-purple-600 break-words">
                  {serverOr(truthful?.opportunitiesByStage?.sold, properties.filter((p: any) => p.status === 'sold').length)}
                </p>
                <p className="text-sm text-muted-foreground">Sold</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

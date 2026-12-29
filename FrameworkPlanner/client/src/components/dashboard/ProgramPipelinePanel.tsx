import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import { useActiveProgramConfig } from "@/lib/programConfig";

// Per-program pipeline composition (spec §11): real stage counts from
// /api/programs/:slug/pipeline (garden = all programs, internal only),
// plus the program's dashboard widgets. Unmapped legacy stages are shown,
// never hidden. Layout wraps cleanly at 390px.
export function ProgramPipelinePanel() {
  const { slug, garden, program } = useActiveProgramConfig();
  const { data, isLoading } = useQuery<any>({
    queryKey: ["/api/programs/pipeline-summary", slug],
    queryFn: async () =>
      (await apiRequest("GET", `/api/programs/pipeline-summary?program=${encodeURIComponent(slug)}`)).json(),
    retry: false,
  });

  const programs = data?.programs || {};
  const depth = program.depth;
  const slugs = Object.keys(programs);

  return (
    <Card className="w-full min-w-0">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {garden ? "All programs (garden) — pipelines" : `${program.name} pipeline`}
          <Badge variant="secondary">Closed = paid</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-2">
        {isLoading && <p className="text-sm text-muted-foreground">Loading pipeline counts…</p>}
        {!isLoading && slugs.length === 0 && (
          <p className="text-sm text-muted-foreground">Pipeline counts unavailable right now.</p>
        )}
        {slugs.map(s => {
          const entry = programs[s];
          const stages = entry?.mainStages || [];
          const opp = entry?.opportunities || { counts: {}, unmapped: {}, total: 0, available: false };
          const leads = entry?.leads || { counts: {}, unmapped: {}, total: 0, available: false };
          const unmapped = { ...(leads.unmapped || {}), ...(opp.unmapped || {}) };
          return (
            <section key={s} aria-label={`${s} pipeline`} className="min-w-0">
              {garden && <h3 className="mb-2 text-sm font-semibold">{s}</h3>}
              <div className="flex flex-wrap gap-1.5">
                {stages.map((st: any) => {
                  const count = (opp.counts?.[st.key] || 0) + (leads.counts?.[st.key] || 0);
                  return (
                    <span key={st.key}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${st.kind === "closed_paid" ? "border-emerald-500/50" : st.kind === "pre_closed" ? "border-amber-500/50" : ""}`}
                      title={`${st.entry} → ${st.exitGate}`}>
                      <span className="max-w-[10rem] truncate">{st.label}</span>
                      <strong>{count}</strong>
                    </span>
                  );
                })}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {leads.available || opp.available
                  ? `${leads.total} leads · ${opp.total} opportunities in this program`
                  : "Counts unavailable (database not reachable) — stages shown from program config"}
                {Object.keys(unmapped).length > 0 &&
                  ` · unmapped legacy stages: ${Object.entries(unmapped).map(([k, v]) => `${k} (${v})`).join(", ")}`}
              </p>
            </section>
          );
        })}
        {!garden && depth && depth.dashboardWidgets.length > 0 && (
          <div>
            <h3 className="mb-1 text-sm font-semibold">Watch in {program.name}</h3>
            <ul className="flex flex-wrap gap-1.5">
              {depth.dashboardWidgets.map((w: string) => (
                <li key={w}><Badge variant="outline" className="whitespace-normal text-left">{w}</Badge></li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">
              Pre-closed: {depth.money.preClosedGate}. Closed-paid: {depth.money.closedPaidEvent}.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

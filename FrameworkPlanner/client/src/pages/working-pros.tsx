import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiRequest } from "@/lib/queryClient";
import { toast } from "sonner";

// Working Pros — all-in-one launch page (Jobs, Pros, Links, Affiliates).
// Stages/dispositions come from the API overview, not shared constants, so
// this page never drifts from the server's pipeline definition.
// Money honesty: three ledgers stay SEPARATE — job revenue, $9.99 membership,
// affiliate residuals. Booked = pre-closed; Closed-Paid = job payment cleared.

const OVERVIEW_KEY = ["/api/working-pros/overview"] as const;

type Stage = { key: string; label: string; kind?: string };
type Disposition = { key: string; label: string; reroute?: boolean };

const money = (n: unknown) =>
  n === null || n === undefined || n === "" || Number.isNaN(Number(n))
    ? "—"
    : `$${Number(n).toFixed(2)}`;

const asArray = (v: any): any[] => (Array.isArray(v) ? v : []);

/** pipelineCounts / demand maps may arrive as {key: count} or [{key|label, count}]. */
function countRows(v: any, labelFor?: (key: string) => string): { label: string; count: number }[] {
  if (Array.isArray(v)) {
    return v.map((r: any) => ({
      label: String(r?.label ?? r?.key ?? r?.trade ?? r?.area ?? r?.serviceArea ?? r?.stage ?? "—"),
      count: Number(r?.count ?? r?.total ?? r?.value ?? 0),
    }));
  }
  if (v && typeof v === "object") {
    return Object.entries(v).map(([key, count]) => ({
      label: labelFor ? labelFor(key) : key,
      count: Number(count as any) || 0,
    }));
  }
  return [];
}

/** bookedPreClosed / closedPaid may be a count, an array, or {count}. */
function countOf(v: any): number {
  if (Array.isArray(v)) return v.length;
  if (v && typeof v === "object") return Number(v.count ?? v.total ?? 0) || 0;
  return Number(v) || 0;
}

/** Pull human-readable blockers/errors out of an apiRequest failure (422 etc.). */
function errorLines(e: any): string[] {
  const lines: string[] = [];
  try {
    const body = typeof e?.body === "string" && e.body ? JSON.parse(e.body) : null;
    const push = (x: any) => {
      if (!x) return;
      if (typeof x === "string") lines.push(x);
      else if (Array.isArray(x)) x.forEach(push);
      else if (typeof x === "object") {
        if (x.message || x.label || x.code) lines.push(String(x.message ?? x.label ?? x.code));
        else Object.entries(x).forEach(([k, val]) => lines.push(`${k}: ${Array.isArray(val) ? val.join(", ") : String(val)}`));
      }
    };
    if (body) {
      push(body.blockers);
      push(body.errors);
      push(body.issues);
      if (!lines.length) push(body.message ?? body.error);
    }
  } catch {
    /* fall through to message */
  }
  if (!lines.length) lines.push(e?.message || "Request failed");
  return lines;
}

function ErrorBox({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
      {lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
    </div>
  );
}

const selectCls =
  "flex min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="h-4 w-4 shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="p-3 text-sm text-muted-foreground">{text}</p>;
}

export default function WorkingProsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("dashboard");
  const proFormRef = useRef<HTMLDivElement>(null);

  const { data, isLoading, error, refetch } = useQuery<any>({
    queryKey: [...OVERVIEW_KEY],
    queryFn: async () => (await apiRequest("GET", "/api/working-pros/overview")).json(),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: [...OVERVIEW_KEY] });

  const jobs: any[] = asArray(data?.jobs);
  const pros: any[] = asArray(data?.pros);
  const links: any[] = asArray(data?.links);
  const affiliates: any[] = asArray(data?.affiliates);
  const jobStages: Stage[] = asArray(data?.stages?.jobs);
  const proStages: Stage[] = asArray(data?.stages?.pros);
  const dispositions: Disposition[] = asArray(data?.dispositions);
  const dash = data?.dashboard ?? {};
  const ledgers = dash.ledgers ?? {};
  const guardrails = data?.guardrails;

  const stageLabel = (stages: Stage[]) => (key: string) =>
    stages.find((s) => s.key === key)?.label ?? key;
  const proName = (id: any) => {
    const p = pros.find((x) => String(x.id) === String(id));
    return p ? p.businessName || p.principalName || `#${p.id}` : id ? `#${id}` : "—";
  };

  function goToProForm() {
    setTab("pros");
    window.setTimeout(
      () => proFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      80,
    );
  }

  return (
    <Layout>
      <main className="mx-auto w-full max-w-7xl px-3 py-4 sm:px-4 sm:py-6">
        <h1 className="text-xl font-semibold sm:text-2xl">Working Pros</h1>
        <p className="mt-1 text-sm text-muted-foreground">Jobs · Pros · Links · Affiliates</p>

        <div
          role="note"
          className="mt-3 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
        >
          <p className="font-medium">Guardrails</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Lead hunting is <strong>stopped</strong> until Benji lifts it (Dec 28) — this page records and routes; it does not hunt.</li>
            <li>A human sends every message. No auto-contact, ever.</li>
            <li><strong>Booked = pre-closed.</strong> <strong>Closed-Paid = job payment cleared only</strong> — not quoted, not booked, not promised.</li>
            {typeof guardrails === "string" && guardrails ? <li>{guardrails}</li> : null}
            {guardrails && typeof guardrails === "object"
              ? Object.entries(guardrails)
                  .filter(([, v]) => typeof v === "string" && v)
                  .map(([k, v]) => <li key={k}>{String(v)}</li>)
              : null}
          </ul>
        </div>

        {isLoading && <p className="mt-6 text-sm text-muted-foreground">Loading Working Pros…</p>}
        {error && (
          <div className="mt-6 grid gap-2">
            <ErrorBox lines={errorLines(error)} />
            <div>
              <Button variant="outline" className="min-h-11" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          </div>
        )}

        {!isLoading && !error && (
          <Tabs value={tab} onValueChange={setTab} className="mt-4">
            <TabsList className="flex h-auto w-full flex-wrap justify-start">
              <TabsTrigger value="dashboard" className="min-h-11">Dashboard</TabsTrigger>
              <TabsTrigger value="jobs" className="min-h-11">Jobs ({jobs.length})</TabsTrigger>
              <TabsTrigger value="pros" className="min-h-11">Pros ({pros.length})</TabsTrigger>
              <TabsTrigger value="links" className="min-h-11">Links ({links.length})</TabsTrigger>
              <TabsTrigger value="affiliates" className="min-h-11">Affiliates ({affiliates.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="dashboard">
              <Dashboard
                dash={dash}
                ledgers={ledgers}
                jobStages={jobStages}
                proStages={proStages}
                stageLabel={stageLabel}
              />
            </TabsContent>

            <TabsContent value="jobs">
              <NewJobForm links={links} onProSide={goToProForm} invalidate={invalidate} />
              <JobsBoard
                jobs={jobs}
                stages={jobStages}
                dispositions={dispositions}
                pros={pros}
                proName={proName}
                invalidate={invalidate}
              />
            </TabsContent>

            <TabsContent value="pros">
              <div ref={proFormRef}>
                <NewProForm invalidate={invalidate} />
              </div>
              <ProsBoard pros={pros} stages={proStages} invalidate={invalidate} />
            </TabsContent>

            <TabsContent value="links">
              <LinksRegistry links={links} invalidate={invalidate} />
            </TabsContent>

            <TabsContent value="affiliates">
              <Affiliates affiliates={affiliates} pros={pros} proName={proName} invalidate={invalidate} />
            </TabsContent>
          </Tabs>
        )}
      </main>
    </Layout>
  );
}

/* ---------------- Dashboard ---------------- */

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="text-lg font-semibold">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
        {sub ? <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
      </CardContent>
    </Card>
  );
}

function CountList({ title, rows, empty }: { title: string; rows: { label: string; count: number }[]; empty: string }) {
  return (
    <Card>
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-2">
        {rows.length === 0 ? (
          <Empty text={empty} />
        ) : (
          <ul className="grid gap-1 text-sm">
            {rows.map((r, i) => (
              <li key={`${r.label}-${i}`} className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">{r.label}</span>
                <Badge variant="secondary">{r.count}</Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function Dashboard({ dash, ledgers, jobStages, proStages, stageLabel }: any) {
  const linkPerf: any[] = asArray(dash.linkPerformance);
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile label="Booked (pre-closed)" value={countOf(dash.bookedPreClosed)} sub="Not revenue yet" />
        <Tile label="Closed-Paid" value={countOf(dash.closedPaid)} sub="Job payment cleared only" />
        <Tile label="Job revenue (ledger 1)" value={money(ledgers.jobRevenueUsd)} sub="Cleared job payments" />
        <Tile label="Membership $9.99 (ledger 2)" value={money(ledgers.membershipUsd)} sub="Pro memberships, separate" />
      </div>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">Affiliate residuals (ledger 3 — separate from job revenue &amp; membership)</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2 p-4 pt-2 lg:grid-cols-4">
          <Tile label="Pending" value={money(ledgers.residualPendingUsd)} />
          <Tile label="Matured" value={money(ledgers.residualMaturedUsd)} />
          <Tile label="Paid" value={money(ledgers.residualPaidUsd)} />
          <Tile label="Clawed back" value={money(ledgers.residualClawedBackUsd)} />
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <CountList
          title="Jobs pipeline"
          rows={countRows(dash.pipelineCounts, stageLabel(jobStages))}
          empty="No jobs yet — pipeline counts appear once job leads are recorded."
        />
        <CountList
          title="Pros pipeline"
          rows={countRows(dash.proCounts, stageLabel(proStages))}
          empty="No pros yet — pro counts appear once pros apply."
        />
        <CountList title="Demand by trade" rows={countRows(dash.demandByTrade)} empty="No demand recorded yet." />
        <CountList title="Demand by area" rows={countRows(dash.demandByArea)} empty="No demand recorded yet." />
      </div>

      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">Link performance</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-4 pt-2">
          {linkPerf.length === 0 ? (
            <Empty text="No link performance yet — the registry starts empty until real links are added." />
          ) : (
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Link</th>
                  <th className="py-2 pr-3 font-medium">Trade</th>
                  <th className="py-2 pr-3 font-medium">Area</th>
                  <th className="py-2 pr-3 font-medium">Leads</th>
                  <th className="py-2 pr-3 font-medium">Booked</th>
                  <th className="py-2 font-medium">Closed-Paid</th>
                </tr>
              </thead>
              <tbody>
                {linkPerf.map((r: any, i: number) => (
                  <tr key={r.linkId ?? r.id ?? i} className="border-b last:border-0">
                    <td className="py-2 pr-3 font-mono text-xs">{r.linkId ?? r.id ?? "—"}</td>
                    <td className="py-2 pr-3">{r.trade ?? "—"}</td>
                    <td className="py-2 pr-3">{r.serviceArea ?? r.area ?? "—"}</td>
                    <td className="py-2 pr-3">{r.leads ?? r.leadCount ?? r.jobs ?? r.count ?? 0}</td>
                    <td className="py-2 pr-3">{r.booked ?? r.bookedCount ?? 0}</td>
                    <td className="py-2">{r.closedPaid ?? r.closedPaidCount ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ---------------- Jobs ---------------- */

const FIVE_POINT = [
  ["hiringIntent", "Hiring intent"],
  ["residential", "Residential"],
  ["singleTrade", "Single trade"],
  ["currentNeed", "Current need"],
  ["traceablePermalink", "Traceable permalink"],
] as const;

function NewJobForm({ links, onProSide, invalidate }: any) {
  const [side, setSide] = useState<"homeowner" | "pro">("homeowner");
  const [form, setForm] = useState<Record<string, string>>({ urgency: "" });
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const create = useMutation({
    mutationFn: async () => {
      const body: Record<string, any> = {
        side: "homeowner",
        source: form.source || undefined,
        permalink: form.permalink || undefined,
        postId: form.postId || undefined,
        trade: form.trade || undefined,
        jobType: form.jobType || undefined,
        serviceArea: form.serviceArea || undefined,
        urgency: form.urgency || undefined,
        score: form.score ? Number(form.score) : undefined,
        homeownerName: form.homeownerName || undefined,
        contactChannel: form.contactChannel || undefined,
        contactHandle: form.contactHandle || undefined,
        linkId: form.linkId || undefined,
        fivePoint: Object.fromEntries(FIVE_POINT.map(([k]) => [k, !!checks[k]])),
      };
      return (await apiRequest("POST", "/api/working-pros/jobs", body)).json();
    },
    onSuccess: () => {
      toast.success("Job lead recorded");
      setErrors([]);
      setForm({ urgency: "" });
      setChecks({});
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  return (
    <Card className="mb-4">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-base">New job lead</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 p-4 pt-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Lead side">
          <Button
            type="button"
            variant={side === "homeowner" ? "default" : "outline"}
            className="min-h-11"
            onClick={() => setSide("homeowner")}
          >
            Homeowner job
          </Button>
          <Button
            type="button"
            variant={side === "pro" ? "default" : "outline"}
            className="min-h-11"
            onClick={() => {
              setSide("pro");
              onProSide();
            }}
          >
            Pro signup →
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Source">
            <Input className="min-h-11" placeholder="e.g. Facebook group post" value={form.source ?? ""} onChange={set("source")} />
          </Field>
          <Field label="Permalink">
            <Input className="min-h-11" placeholder="https://…" value={form.permalink ?? ""} onChange={set("permalink")} />
          </Field>
          <Field label="Post ID">
            <Input className="min-h-11" value={form.postId ?? ""} onChange={set("postId")} />
          </Field>
          <Field label="Trade (canonical 15 trades TBD — free text for now)">
            <Input className="min-h-11" placeholder="e.g. Plumbing" value={form.trade ?? ""} onChange={set("trade")} />
          </Field>
          <Field label="Job type">
            <Input className="min-h-11" placeholder="e.g. Water heater replacement" value={form.jobType ?? ""} onChange={set("jobType")} />
          </Field>
          <Field label="Service area">
            <Input className="min-h-11" placeholder="City / area" value={form.serviceArea ?? ""} onChange={set("serviceArea")} />
          </Field>
          <Field label="Urgency">
            <select aria-label="Urgency" className={selectCls} value={form.urgency ?? ""} onChange={set("urgency")}>
              <option value="">Select…</option>
              <option value="emergency">Emergency</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </Field>
          <Field label="Score">
            <Input className="min-h-11" inputMode="numeric" placeholder="0–100" value={form.score ?? ""} onChange={set("score")} />
          </Field>
          <Field label="Registry link (optional)">
            <select aria-label="Registry link" className={selectCls} value={form.linkId ?? ""} onChange={set("linkId")}>
              <option value="">No link</option>
              {links.map((l: any) => (
                <option key={l.id ?? l.linkId} value={l.linkId ?? l.id}>
                  {l.linkId} — {l.trade ?? ""} {l.serviceArea ?? ""} ({l.status ?? "active"})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Homeowner name">
            <Input className="min-h-11" value={form.homeownerName ?? ""} onChange={set("homeownerName")} />
          </Field>
          <Field label="Contact channel">
            <Input className="min-h-11" placeholder="e.g. Messenger, phone, email" value={form.contactChannel ?? ""} onChange={set("contactChannel")} />
          </Field>
          <Field label="Contact handle">
            <Input className="min-h-11" value={form.contactHandle ?? ""} onChange={set("contactHandle")} />
          </Field>
        </div>

        <fieldset className="grid gap-1">
          <legend className="text-xs font-medium text-muted-foreground">
            Five-point check — all five before this counts as a qualified job lead
          </legend>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3">
            {FIVE_POINT.map(([key, label]) => (
              <Check
                key={key}
                label={label}
                checked={!!checks[key]}
                onChange={(v) => setChecks((c) => ({ ...c, [key]: v }))}
              />
            ))}
          </div>
        </fieldset>

        <ErrorBox lines={errors} />
        <div>
          <Button className="min-h-11" disabled={create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Saving…" : "Record job lead"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function JobsBoard({ jobs, stages, dispositions, pros, proName, invalidate }: any) {
  if (!stages.length) return <Empty text="Job stages not returned by the API yet." />;
  if (!jobs.length)
    return <Empty text="No job leads recorded yet. Nothing is hunted automatically — leads are recorded by a human." />;
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {stages.map((stage: Stage) => {
        const inStage = jobs.filter((j: any) => j.stage === stage.key);
        return (
          <section key={stage.key} className="w-72 shrink-0" aria-label={stage.label}>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              {stage.label} <Badge variant="secondary">{inStage.length}</Badge>
            </h2>
            <div className="grid gap-2">
              {inStage.length === 0 && <Empty text="None here." />}
              {inStage.map((job: any) => (
                <JobCard
                  key={job.id}
                  job={job}
                  stages={stages}
                  dispositions={dispositions}
                  pros={pros}
                  proName={proName}
                  invalidate={invalidate}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function JobCard({ job, stages, dispositions, pros, proName, invalidate }: any) {
  const [toStage, setToStage] = useState("");
  const [evidence, setEvidence] = useState<Record<string, boolean>>({});
  const [fields, setFields] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const setF = (k: string) => (e: any) => setFields((f) => ({ ...f, [k]: e.target.value }));
  const target = toStage.toLowerCase();
  const isDead = target.includes("dead") || target.includes("lost") || target.includes("disposition");

  const advance = useMutation({
    mutationFn: async () => {
      const body: Record<string, any> = {
        toStage,
        evidence: {
          quoteAccepted: !!evidence.quoteAccepted,
          homeownerConfirmed: !!evidence.homeownerConfirmed,
          paymentCleared: !!evidence.paymentCleared,
        },
        disposition: fields.disposition || undefined,
        matchedProId: fields.matchedProId || job.matchedProId || undefined,
        quotePriceUsd: fields.quotePriceUsd ? Number(fields.quotePriceUsd) : undefined,
        bookedDate: fields.bookedDate || undefined,
        paymentMethod: fields.paymentMethod || undefined,
        paymentAmountUsd: fields.paymentAmountUsd ? Number(fields.paymentAmountUsd) : undefined,
      };
      return (await apiRequest("PATCH", `/api/working-pros/jobs/${job.id}`, body)).json();
    },
    onSuccess: () => {
      toast.success("Job updated");
      setErrors([]);
      setToStage("");
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  return (
    <Card>
      <CardContent className="grid gap-2 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-medium">{job.trade ?? "Trade TBD"}</span>
          {job.urgency ? <Badge variant="outline">{job.urgency}</Badge> : null}
          {job.score !== null && job.score !== undefined ? <Badge variant="secondary">score {job.score}</Badge> : null}
        </div>
        <dl className="grid gap-0.5 text-xs text-muted-foreground">
          {job.jobType ? <div>{job.jobType}</div> : null}
          {job.serviceArea ? <div>Area: {job.serviceArea}</div> : null}
          {job.homeownerName ? <div>Homeowner: {job.homeownerName}</div> : null}
          {job.contactChannel || job.contactHandle ? (
            <div>Contact: {[job.contactChannel, job.contactHandle].filter(Boolean).join(" · ")}</div>
          ) : null}
          {job.sharedLeadId ? <div className="font-mono">lead {job.sharedLeadId}</div> : null}
          {job.linkId ? <div className="font-mono">link {job.linkId}</div> : null}
          <div>Matched pro: {proName(job.matchedProId)}</div>
          {job.quotePriceUsd ? <div>Quote: {money(job.quotePriceUsd)}</div> : null}
          {job.bookedDate ? <div>Booked: {String(job.bookedDate).slice(0, 10)}</div> : null}
          {job.paymentAmountUsd ? (
            <div>Paid: {money(job.paymentAmountUsd)}{job.paymentMethod ? ` via ${job.paymentMethod}` : ""}</div>
          ) : null}
          {job.disposition ? <div>Disposition: {job.disposition}</div> : null}
          {job.permalink ? (
            <a className="break-all text-primary underline" href={job.permalink} target="_blank" rel="noreferrer">
              Source post
            </a>
          ) : null}
        </dl>

        <Field label="Move to stage">
          <select aria-label="Move job to stage" className={selectCls} value={toStage} onChange={(e) => setToStage(e.target.value)}>
            <option value="">Select stage…</option>
            {stages
              .filter((s: Stage) => s.key !== job.stage)
              .map((s: Stage) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
          </select>
        </Field>

        {toStage && (
          <div className="grid gap-2">
            <Field label="Matched pro">
              <select aria-label="Matched pro" className={selectCls} value={fields.matchedProId ?? ""} onChange={setF("matchedProId")}>
                <option value="">{job.matchedProId ? `Keep: ${proName(job.matchedProId)}` : "No pro matched"}</option>
                {pros.map((p: any) => (
                  <option key={p.id} value={p.id}>{p.businessName || p.principalName || `#${p.id}`} ({p.stage})</option>
                ))}
              </select>
            </Field>

            {target.includes("quot") && (
              <Field label="Quote price (USD) — required evidence">
                <Input className="min-h-11" inputMode="decimal" value={fields.quotePriceUsd ?? ""} onChange={setF("quotePriceUsd")} />
              </Field>
            )}
            {target.includes("book") && (
              <>
                <Check label="Quote accepted by homeowner" checked={!!evidence.quoteAccepted} onChange={(v) => setEvidence((e) => ({ ...e, quoteAccepted: v }))} />
                <Field label="Booked date">
                  <Input className="min-h-11" type="date" value={fields.bookedDate ?? ""} onChange={setF("bookedDate")} />
                </Field>
                <Field label="Payment method (agreed)">
                  <Input className="min-h-11" placeholder="e.g. Card, Zelle, check" value={fields.paymentMethod ?? ""} onChange={setF("paymentMethod")} />
                </Field>
                <Field label="Quote price (USD)">
                  <Input className="min-h-11" inputMode="decimal" value={fields.quotePriceUsd ?? ""} onChange={setF("quotePriceUsd")} />
                </Field>
              </>
            )}
            {target.includes("complet") && (
              <Check label="Homeowner confirmed completion" checked={!!evidence.homeownerConfirmed} onChange={(v) => setEvidence((e) => ({ ...e, homeownerConfirmed: v }))} />
            )}
            {(target.includes("closed") || target.includes("paid")) && (
              <>
                <Check label="Job payment cleared (not just promised)" checked={!!evidence.paymentCleared} onChange={(v) => setEvidence((e) => ({ ...e, paymentCleared: v }))} />
                <Field label="Payment amount cleared (USD)">
                  <Input className="min-h-11" inputMode="decimal" value={fields.paymentAmountUsd ?? ""} onChange={setF("paymentAmountUsd")} />
                </Field>
                <Field label="Payment method">
                  <Input className="min-h-11" value={fields.paymentMethod ?? ""} onChange={setF("paymentMethod")} />
                </Field>
              </>
            )}
            {isDead && (
              <Field label="Disposition">
                <select aria-label="Disposition" className={selectCls} value={fields.disposition ?? ""} onChange={setF("disposition")}>
                  <option value="">Select disposition…</option>
                  {dispositions.map((d: Disposition) => (
                    <option key={d.key} value={d.key}>
                      {d.label}{d.reroute ? " (reroutes)" : ""}
                    </option>
                  ))}
                </select>
              </Field>
            )}

            <ErrorBox lines={errors} />
            <Button className="min-h-11" disabled={advance.isPending} onClick={() => advance.mutate()}>
              {advance.isPending ? "Saving…" : "Apply stage change"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------------- Pros ---------------- */

function NewProForm({ invalidate }: any) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const create = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/working-pros/pros", {
          businessName: form.businessName || undefined,
          principalName: form.principalName || undefined,
          trades: form.trades
            ? form.trades.split(",").map((t) => t.trim()).filter(Boolean)
            : undefined,
          serviceArea: form.serviceArea || undefined,
          phone: form.phone || undefined,
          email: form.email || undefined,
          affiliateCode: form.affiliateCode || undefined,
          licenseExpiry: form.licenseExpiry || undefined,
          coiExpiry: form.coiExpiry || undefined,
        })
      ).json(),
    onSuccess: () => {
      toast.success("Pro recorded");
      setErrors([]);
      setForm({});
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  return (
    <Card className="mb-4">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-base">New pro</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 p-4 pt-2">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Business name"><Input className="min-h-11" value={form.businessName ?? ""} onChange={set("businessName")} /></Field>
          <Field label="Principal name"><Input className="min-h-11" value={form.principalName ?? ""} onChange={set("principalName")} /></Field>
          <Field label="Trades (comma-separated)"><Input className="min-h-11" placeholder="Plumbing, HVAC" value={form.trades ?? ""} onChange={set("trades")} /></Field>
          <Field label="Service area"><Input className="min-h-11" value={form.serviceArea ?? ""} onChange={set("serviceArea")} /></Field>
          <Field label="Phone"><Input className="min-h-11" type="tel" value={form.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="Email"><Input className="min-h-11" type="email" value={form.email ?? ""} onChange={set("email")} /></Field>
          <Field label="Affiliate code (who referred them)"><Input className="min-h-11" value={form.affiliateCode ?? ""} onChange={set("affiliateCode")} /></Field>
          <Field label="License expiry"><Input className="min-h-11" type="date" value={form.licenseExpiry ?? ""} onChange={set("licenseExpiry")} /></Field>
          <Field label="COI (insurance) expiry"><Input className="min-h-11" type="date" value={form.coiExpiry ?? ""} onChange={set("coiExpiry")} /></Field>
        </div>
        <ErrorBox lines={errors} />
        <div>
          <Button className="min-h-11" disabled={create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Saving…" : "Record pro"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function ProsBoard({ pros, stages, invalidate }: any) {
  if (!stages.length) return <Empty text="Pro stages not returned by the API yet." />;
  if (!pros.length) return <Empty text="No pros recorded yet — Applied is where new signups land." />;
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {stages.map((stage: Stage) => {
        const inStage = pros.filter((p: any) => p.stage === stage.key);
        return (
          <section key={stage.key} className="w-72 shrink-0" aria-label={stage.label}>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              {stage.label} <Badge variant="secondary">{inStage.length}</Badge>
            </h2>
            <div className="grid gap-2">
              {inStage.length === 0 && <Empty text="None here." />}
              {inStage.map((pro: any) => (
                <ProCard key={pro.id} pro={pro} stages={stages} invalidate={invalidate} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ProCard({ pro, stages, invalidate }: any) {
  const [toStage, setToStage] = useState("");
  const [evidence, setEvidence] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const trades = Array.isArray(pro.trades) ? pro.trades.join(", ") : pro.trades;

  const patch = useMutation({
    mutationFn: async (body: Record<string, any>) =>
      (await apiRequest("PATCH", `/api/working-pros/pros/${pro.id}`, body)).json(),
    onSuccess: () => {
      toast.success("Pro updated");
      setErrors([]);
      setToStage("");
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  return (
    <Card>
      <CardContent className="grid gap-2 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-medium">{pro.businessName || pro.principalName || `Pro #${pro.id}`}</span>
          <Badge variant={pro.membershipActive ? "default" : "outline"}>
            {pro.membershipActive ? "Membership active" : "No membership"}
          </Badge>
        </div>
        <dl className="grid gap-0.5 text-xs text-muted-foreground">
          {pro.principalName && pro.businessName ? <div>{pro.principalName}</div> : null}
          {trades ? <div>Trades: {trades}</div> : null}
          {pro.serviceArea ? <div>Area: {pro.serviceArea}</div> : null}
          {pro.phone ? <div>{pro.phone}</div> : null}
          {pro.email ? <div className="break-all">{pro.email}</div> : null}
          {pro.affiliateCode ? <div className="font-mono">affiliate {pro.affiliateCode}</div> : null}
          {pro.licenseExpiry ? <div>License expires {String(pro.licenseExpiry).slice(0, 10)}</div> : null}
          {pro.coiExpiry ? <div>COI expires {String(pro.coiExpiry).slice(0, 10)}</div> : null}
        </dl>

        <Button
          variant="outline"
          className="min-h-11"
          disabled={patch.isPending}
          onClick={() => patch.mutate({ membershipActive: !pro.membershipActive })}
        >
          {pro.membershipActive ? "Deactivate $9.99 membership" : "Activate $9.99 membership"}
        </Button>

        <Field label="Move to stage">
          <select aria-label="Move pro to stage" className={selectCls} value={toStage} onChange={(e) => setToStage(e.target.value)}>
            <option value="">Select stage…</option>
            {stages
              .filter((s: Stage) => s.key !== pro.stage)
              .map((s: Stage) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
          </select>
        </Field>

        {toStage && (
          <div className="grid gap-1">
            <Check label="Vetting approved" checked={!!evidence.vettingApproved} onChange={(v) => setEvidence((e) => ({ ...e, vettingApproved: v }))} />
            <Check label="Agreement signed" checked={!!evidence.agreementSigned} onChange={(v) => setEvidence((e) => ({ ...e, agreementSigned: v }))} />
            <Check label="W-9 collected" checked={!!evidence.w9Collected} onChange={(v) => setEvidence((e) => ({ ...e, w9Collected: v }))} />
            <Check label="License/COI refresh evidence on file" checked={!!evidence.refreshEvidence} onChange={(v) => setEvidence((e) => ({ ...e, refreshEvidence: v }))} />
            <ErrorBox lines={errors} />
            <Button
              className="min-h-11"
              disabled={patch.isPending}
              onClick={() =>
                patch.mutate({
                  toStage,
                  evidence: {
                    vettingApproved: !!evidence.vettingApproved,
                    agreementSigned: !!evidence.agreementSigned,
                    w9Collected: !!evidence.w9Collected,
                    refreshEvidence: !!evidence.refreshEvidence,
                  },
                })
              }
            >
              {patch.isPending ? "Saving…" : "Apply stage change"}
            </Button>
          </div>
        )}
        {!toStage && <ErrorBox lines={errors} />}
      </CardContent>
    </Card>
  );
}

/* ---------------- Links ---------------- */

function LinksRegistry({ links, invalidate }: any) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [importText, setImportText] = useState("");
  const [importResult, setImportResult] = useState<string>("");
  const [errors, setErrors] = useState<string[]>([]);
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const add = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/working-pros/links", {
          linkId: form.linkId || undefined,
          trade: form.trade || undefined,
          serviceArea: form.serviceArea || undefined,
          url: form.url || undefined,
          label: form.label || undefined,
          affiliateCode: form.affiliateCode || undefined,
        })
      ).json(),
    onSuccess: () => {
      toast.success("Link added to registry");
      setErrors([]);
      setForm({});
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  const importLinks = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/working-pros/links/import", { text: importText })).json(),
    onSuccess: (res: any) => {
      const imported = res?.imported ?? res?.created ?? res?.count ?? asArray(res?.links).length;
      const skipped = res?.skipped ?? res?.duplicates ?? 0;
      const failed = res?.failed ?? asArray(res?.errors).length;
      setImportResult(`Imported ${imported}, skipped ${skipped}, failed ${failed}.`);
      setErrors(asArray(res?.errors).map((x: any) => (typeof x === "string" ? x : x?.message ?? JSON.stringify(x))));
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  const setStatus = useMutation({
    mutationFn: async ({ id, status }: { id: any; status: string }) =>
      (await apiRequest("PATCH", `/api/working-pros/links/${id}`, { status })).json(),
    onSuccess: () => {
      toast.success("Link status updated");
      setErrors([]);
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      // Clipboard API unavailable (permissions/insecure context): manual fallback.
      window.prompt("Copy this link:", url);
    }
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="p-4 pb-2">
          <CardTitle className="text-base">100-Link registry ({links.length} registered)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 p-4 pt-2">
          <p className="text-sm text-muted-foreground">
            Actual Monty links inventory is <strong>TBD</strong> — the registry starts empty and no
            URLs are invented here. Add or import the real links when the inventory lands.
          </p>
          {links.length === 0 ? (
            <Empty text="No links registered yet." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Link ID</th>
                    <th className="py-2 pr-3 font-medium">Trade</th>
                    <th className="py-2 pr-3 font-medium">Area</th>
                    <th className="py-2 pr-3 font-medium">URL</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Affiliate</th>
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {links.map((l: any) => {
                    const status = String(l.status ?? "active").toLowerCase();
                    return (
                      <tr key={l.id ?? l.linkId} className="border-b last:border-0">
                        <td className="py-2 pr-3 font-mono text-xs">{l.linkId ?? l.id}</td>
                        <td className="py-2 pr-3">{l.trade ?? "—"}</td>
                        <td className="py-2 pr-3">{l.serviceArea ?? "—"}</td>
                        <td className="max-w-[220px] truncate py-2 pr-3">
                          {l.url ? (
                            <a className="text-primary underline" href={l.url} target="_blank" rel="noreferrer">{l.label || l.url}</a>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2 pr-3"><Badge variant={status === "active" ? "default" : "outline"}>{l.status ?? "active"}</Badge></td>
                        <td className="py-2 pr-3 font-mono text-xs">{l.affiliateCode ?? "—"}</td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            {l.url ? (
                              <Button size="sm" variant="outline" className="min-h-11" onClick={() => copyUrl(l.url)}>Copy</Button>
                            ) : null}
                            {status !== "paused" && status !== "retired" ? (
                              <Button size="sm" variant="outline" className="min-h-11" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: l.id, status: "paused" })}>Pause</Button>
                            ) : null}
                            {status !== "active" ? (
                              <Button size="sm" variant="outline" className="min-h-11" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: l.id, status: "active" })}>Reactivate</Button>
                            ) : null}
                            {status !== "retired" ? (
                              <Button size="sm" variant="outline" className="min-h-11" disabled={setStatus.isPending} onClick={() => setStatus.mutate({ id: l.id, status: "retired" })}>Retire</Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <ErrorBox lines={errors} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="p-4 pb-2"><CardTitle className="text-base">Add a link</CardTitle></CardHeader>
          <CardContent className="grid gap-3 p-4 pt-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Link ID"><Input className="min-h-11" value={form.linkId ?? ""} onChange={set("linkId")} /></Field>
              <Field label="Trade"><Input className="min-h-11" value={form.trade ?? ""} onChange={set("trade")} /></Field>
              <Field label="Service area"><Input className="min-h-11" value={form.serviceArea ?? ""} onChange={set("serviceArea")} /></Field>
              <Field label="URL"><Input className="min-h-11" placeholder="https://…" value={form.url ?? ""} onChange={set("url")} /></Field>
              <Field label="Label"><Input className="min-h-11" value={form.label ?? ""} onChange={set("label")} /></Field>
              <Field label="Affiliate code"><Input className="min-h-11" value={form.affiliateCode ?? ""} onChange={set("affiliateCode")} /></Field>
            </div>
            <div>
              <Button className="min-h-11" disabled={add.isPending} onClick={() => add.mutate()}>
                {add.isPending ? "Saving…" : "Add link"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="p-4 pb-2"><CardTitle className="text-base">Import links (CSV or JSON)</CardTitle></CardHeader>
          <CardContent className="grid gap-3 p-4 pt-2">
            <Field label="Paste CSV rows or a JSON array">
              <Textarea
                className="min-h-32 font-mono text-xs"
                placeholder={"linkId,trade,serviceArea,url,label,affiliateCode\n…"}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
            </Field>
            {importResult ? <p className="text-sm">{importResult}</p> : null}
            <div>
              <Button className="min-h-11" disabled={importLinks.isPending || !importText.trim()} onClick={() => importLinks.mutate()}>
                {importLinks.isPending ? "Importing…" : "Import"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/* ---------------- Affiliates ---------------- */

function Affiliates({ affiliates, proName, invalidate }: any) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const set = (k: string) => (e: any) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const add = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/working-pros/affiliates", {
          affiliateCode: form.affiliateCode || undefined,
          name: form.name || undefined,
        })
      ).json(),
    onSuccess: () => {
      toast.success("Affiliate added");
      setErrors([]);
      setForm({});
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  const residualAction = useMutation({
    mutationFn: async ({ affiliateId, residualId, action }: any) =>
      (
        await apiRequest(
          "POST",
          `/api/working-pros/affiliates/${affiliateId}/residuals/${residualId}/${action}`,
          {},
        )
      ).json(),
    onSuccess: (_res, vars) => {
      toast.success(vars.action === "pay" ? "Residual payment recorded" : "Residual clawed back");
      setErrors([]);
      invalidate();
    },
    onError: (e: any) => setErrors(errorLines(e)),
  });

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader className="p-4 pb-2"><CardTitle className="text-base">Add affiliate</CardTitle></CardHeader>
        <CardContent className="grid gap-3 p-4 pt-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Affiliate code"><Input className="min-h-11" value={form.affiliateCode ?? ""} onChange={set("affiliateCode")} /></Field>
            <Field label="Name"><Input className="min-h-11" value={form.name ?? ""} onChange={set("name")} /></Field>
          </div>
          <ErrorBox lines={errors} />
          <div>
            <Button className="min-h-11" disabled={add.isPending} onClick={() => add.mutate()}>
              {add.isPending ? "Saving…" : "Add affiliate"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {affiliates.length === 0 ? (
        <Empty text="No affiliates yet. Residuals ($3 per referred pro payment) appear here once affiliates refer pros." />
      ) : (
        affiliates.map((a: any) => {
          const residuals = asArray(a.residuals);
          return (
            <Card key={a.id ?? a.affiliateCode}>
              <CardHeader className="p-4 pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {a.name || a.affiliateCode}
                  <Badge variant="outline" className="font-mono">{a.affiliateCode}</Badge>
                  <Badge variant="secondary">{residuals.length} residuals</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-4 pt-2">
                {residuals.length === 0 ? (
                  <Empty text="No referred residuals yet." />
                ) : (
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground">
                        <th className="py-2 pr-3 font-medium">Referred pro</th>
                        <th className="py-2 pr-3 font-medium">Amount</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Earned</th>
                        <th className="py-2 pr-3 font-medium">Matures</th>
                        <th className="py-2 pr-3 font-medium">Paid</th>
                        <th className="py-2 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {residuals.map((r: any) => {
                        const status = String(r.status ?? "").toLowerCase();
                        return (
                          <tr key={r.id} className="border-b last:border-0">
                            <td className="py-2 pr-3">{proName(r.proId)}</td>
                            <td className="py-2 pr-3">{money(r.amountUsd ?? 3)}</td>
                            <td className="py-2 pr-3"><Badge variant="outline">{r.status ?? "—"}</Badge></td>
                            <td className="py-2 pr-3">{r.earnedAt ? String(r.earnedAt).slice(0, 10) : "—"}</td>
                            <td className="py-2 pr-3">{r.maturesAt ? String(r.maturesAt).slice(0, 10) : "—"}</td>
                            <td className="py-2 pr-3">{r.paidAt ? String(r.paidAt).slice(0, 10) : "—"}</td>
                            <td className="py-2">
                              <div className="flex flex-wrap gap-1">
                                {status !== "paid" && status !== "clawed_back" && status !== "clawed-back" ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="min-h-11"
                                    disabled={residualAction.isPending}
                                    onClick={() => residualAction.mutate({ affiliateId: a.id, residualId: r.id, action: "pay" })}
                                  >
                                    Pay (record)
                                  </Button>
                                ) : null}
                                {status !== "clawed_back" && status !== "clawed-back" ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="min-h-11"
                                    disabled={residualAction.isPending}
                                    onClick={() => residualAction.mutate({ affiliateId: a.id, residualId: r.id, action: "clawback" })}
                                  >
                                    Clawback
                                  </Button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}

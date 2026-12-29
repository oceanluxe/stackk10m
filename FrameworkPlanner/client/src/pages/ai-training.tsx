import { useEffect, useMemo, useState } from "react";
import { Layout } from "@/components/layout/Layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  trainingProgram, scoreTest, agentReadiness,
  buildAiTrainingActivityPayload, parseAiTrainingActivity, aiTrainingExportJson,
  type TestResult,
} from "@shared/ai-training";
import { useAuth } from "@/contexts/AuthContext";
import { apiRequest } from "@/lib/queryClient";
import { GraduationCap, ShieldCheck, AlertTriangle, Copy, Check, Download } from "lucide-react";
import { toast } from "sonner";

const RESULT_KEY = "luxe-ai-training-result-wholesaling";
const VIEWED_KEY = "luxe-ai-training-viewed-wholesaling";

function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}

export default function AiTrainingPage() {
  const { user } = useAuth();
  const program = trainingProgram("wholesaling");
  const [openModule, setOpenModule] = useState<string | null>(program.modules[0]?.id ?? null);
  const [viewed, setViewed] = useState<string[]>(() => load(VIEWED_KEY, []));
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<TestResult | null>(() => load(RESULT_KEY, null));
  const [copied, setCopied] = useState<string | null>(null);
  // Where the shown result is durably recorded: server activity log,
  // this device only, or not yet checked. Never claim server persistence
  // that did not happen.
  const [recordState, setRecordState] = useState<"checking" | "server" | "local-only">("checking");

  // Load the newest server-recorded result via the existing activity API
  // (no migration). Fail-soft: any error leaves the localStorage copy.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiRequest("GET", "/api/activity?limit=200");
        const rows = await res.json().catch(() => []);
        const rec = parseAiTrainingActivity(rows, {
          userId: (user as any)?.id ?? null, programSlug: program.slug,
        });
        if (cancelled) return;
        if (rec) {
          setResult((local) => {
            if (!local || rec.result.takenAt > local.takenAt) {
              localStorage.setItem(RESULT_KEY, JSON.stringify(rec.result));
              return rec.result;
            }
            return local;
          });
          if (rec.viewedModuleIds.length) {
            setViewed((local) => {
              const merged = [...new Set([...local, ...rec.viewedModuleIds])];
              localStorage.setItem(VIEWED_KEY, JSON.stringify(merged));
              return merged;
            });
          }
          setRecordState("server");
        } else {
          setRecordState("local-only");
        }
      } catch {
        if (!cancelled) setRecordState("local-only");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(user as any)?.id]);

  const readiness = useMemo(() => agentReadiness(result, viewed.length, program.modules.length), [result, viewed, program.modules.length]);
  const answered = Object.keys(answers).length;

  const open = (id: string) => {
    setOpenModule(openModule === id ? null : id);
    if (!viewed.includes(id)) {
      const next = [...viewed, id];
      setViewed(next);
      localStorage.setItem(VIEWED_KEY, JSON.stringify(next));
    }
  };

  const copyPack = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); toast.success("Prompt pack copied"); }
    catch { toast.error("Copy failed — select the text manually"); }
  };

  const submit = async () => {
    const r = scoreTest(program, answers);
    setResult(r);
    localStorage.setItem(RESULT_KEY, JSON.stringify(r));
    toast[r.passed ? "success" : "error"](r.passed ? `Passed — ${r.scorePercent}%` : `Not yet — ${r.scorePercent}% (need ${program.passThreshold}% and zero critical misses)`);
    // Persist via the existing activity API; fail-soft to local-only with
    // an export path — a failed save never blocks or fakes the result.
    try {
      await apiRequest("POST", "/api/activity", buildAiTrainingActivityPayload(r, viewed));
      setRecordState("server");
    } catch {
      setRecordState("local-only");
      toast.error("Result saved on this device only — server record failed. Use Export to keep a copy.");
    }
  };

  const exportResult = () => {
    if (!result) return;
    const blob = new Blob(
      [aiTrainingExportJson({ result, viewedModuleIds: viewed })],
      { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-training-${program.slug}-${result.takenAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Layout>
      <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
        <header className="space-y-2">
          <h1 className="flex items-center gap-2 text-2xl font-bold"><GraduationCap /> AI Training — Agentic Wholesaling</h1>
          <p className="text-muted-foreground">
            Results are recorded in the activity log when the server save succeeds (this device keeps a
            local copy either way; export a JSON copy any time).{" "}
            Train the agent before it touches a lead: curriculum, prompting packs, and a test for understanding.
            Passing certifies <strong>supervised</strong> readiness only — agent prepares, human approves every send, everything logged.
            Training never enables autonomous outreach.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={readiness === "certified-supervised" ? "default" : "secondary"}>Readiness: {readiness}</Badge>
            <Badge variant="outline">Program: {program.name}</Badge>
            <Badge variant="outline">Modules viewed: {viewed.length}/{program.modules.length}</Badge>
            {result && <Badge variant="outline">Last test: {result.scorePercent}% — {result.passed ? "passed" : "not passed"} ({new Date(result.takenAt).toLocaleString()})</Badge>}
            <Badge variant="outline" data-testid="ai-training-record-state">
              {recordState === "server"
                ? "Record: saved to activity log"
                : recordState === "checking"
                  ? "Record: checking server…"
                  : "Record: this device only"}
            </Badge>
            {result && (
              <Button size="sm" variant="outline" onClick={exportResult} data-testid="ai-training-export">
                <Download className="mr-1 h-3 w-3" /> Export result
              </Button>
            )}
          </div>
        </header>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Curriculum & Prompting Packs</h2>
          {program.modules.map((m, i) => (
            <Card key={m.id}>
              <CardHeader className="cursor-pointer" onClick={() => open(m.id)}>
                <CardTitle className="flex items-center justify-between text-base">
                  <span>{i + 1}. {m.title}</span>
                  {viewed.includes(m.id) && <Check className="h-4 w-4 text-green-600" />}
                </CardTitle>
                <p className="text-sm text-muted-foreground">{m.objective}</p>
              </CardHeader>
              {openModule === m.id && (
                <CardContent className="space-y-4 text-sm">
                  <ul className="list-disc space-y-1 pl-5">{m.lessons.map((l) => <li key={l}>{l}</li>)}</ul>
                  <div className="grid gap-4 md:grid-cols-2">
                    <div><p className="font-semibold text-green-700">Do</p><ul className="list-disc pl-5">{m.doList.map((d) => <li key={d}>{d}</li>)}</ul></div>
                    <div><p className="font-semibold text-red-700">Don't</p><ul className="list-disc pl-5">{m.dontList.map((d) => <li key={d}>{d}</li>)}</ul></div>
                  </div>
                  <div className="rounded-md bg-muted p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold">Prompting pack</span>
                      <Button size="sm" variant="outline" onClick={() => copyPack(m.id, m.promptPack)}>
                        {copied === m.id ? <Check className="mr-1 h-3 w-3" /> : <Copy className="mr-1 h-3 w-3" />} Copy
                      </Button>
                    </div>
                    <p className="whitespace-pre-wrap font-mono text-xs">{m.promptPack}</p>
                  </div>
                  <p className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Approval gate:</strong> {m.approvalGate}</span></p>
                </CardContent>
              )}
            </Card>
          ))}
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Test for Understanding</h2>
          <p className="text-sm text-muted-foreground">
            {program.test.length} scenario questions. Pass = {program.passThreshold}%+ <strong>and</strong> zero misses on critical
            compliance/money questions (STOP, quiet hours, consent, closed=paid, campaign pause).
          </p>
          {program.test.map((q, i) => (
            <Card key={q.id}>
              <CardContent className="space-y-2 pt-4 text-sm">
                <p className="font-medium">{i + 1}. {q.scenario} {q.critical && <Badge variant="destructive">critical</Badge>}</p>
                <div className="space-y-1">
                  {q.choices.map((c, ci) => (
                    <label key={c} className="flex cursor-pointer items-start gap-2 rounded-md border p-2 hover:bg-muted">
                      <input type="radio" name={q.id} checked={answers[q.id] === ci} onChange={() => setAnswers({ ...answers, [q.id]: ci })} />
                      <span>{c}</span>
                    </label>
                  ))}
                </div>
                {result && answers[q.id] !== undefined && (
                  <p className={answers[q.id] === q.correctIndex ? "text-green-700" : "text-red-700"}>
                    {answers[q.id] === q.correctIndex ? "Correct. " : "Not correct. "}{q.explanation}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
          <div className="flex items-center gap-3">
            <Button onClick={submit} disabled={answered < program.test.length}>Score test ({answered}/{program.test.length} answered)</Button>
            {result && (
              <span className="flex items-center gap-2 text-sm">
                {result.passed ? <ShieldCheck className="h-4 w-4 text-green-600" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
                {result.correct}/{result.total} — {result.scorePercent}% — {result.passed ? "certified (supervised)" : "remediation required"}
              </span>
            )}
          </div>
          {result && result.remediation.length > 0 && (
            <Card><CardContent className="space-y-1 pt-4 text-sm">
              <p className="font-semibold">Remediation — re-study these modules, then retake:</p>
              <ul className="list-disc pl-5">{result.remediation.map((r) => <li key={r.moduleId}>{r.moduleTitle} ({r.missed} missed)</li>)}</ul>
            </CardContent></Card>
          )}
        </section>
      </div>
    </Layout>
  );
}

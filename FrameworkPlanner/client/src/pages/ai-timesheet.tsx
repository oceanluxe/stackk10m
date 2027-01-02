import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Bot, Car, Clock3, FileSpreadsheet } from "lucide-react";
import {
  TIMESHEET_LANES, aiTaskLabel, isAiShiftEntry, etClock, timesheetCsv,
  bookedLaneKeys, lanesToBook, laneBookingKey, noteLaneKey,
} from "@shared/ai-shift";

// AI Timesheet (Benjamin, Jan 1 2027): every bot books its 8-hour shift,
// D4D first 3 hours, tasks done + output counts + blocked/owner.
// Booked on the existing timesheet_entries table (employee = bot name,
// task prefixed "AI shift —") so no new table/migration and human rows
// never mix into AI totals. Empty = no bot has booked yet, never sample data.

const GOLD = "#D4AF37";

function todayEt(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}

export default function AiTimesheetPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [bot, setBot] = useState("");
  const [date, setDate] = useState(todayEt());
  const [lanesOn, setLanesOn] = useState<Record<string, boolean>>(
    Object.fromEntries(TIMESHEET_LANES.map((l) => [l.key, true])));
  const [outputs, setOutputs] = useState("");
  const [blocked, setBlocked] = useState("");

  const { data: entries = [], isLoading, isError } = useQuery<any[]>({
    queryKey: ["/api/timesheet", "ai"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/timesheet?limit=500");
      const json = await res.json().catch(() => []);
      return Array.isArray(json) ? json : [];
    },
  });
  const aiEntries = useMemo(() => entries.filter(isAiShiftEntry), [entries]);

  const grouped = useMemo(() => {
    const map = new Map<string, any[]>();
    aiEntries.forEach((e) => {
      const k = `${e.date} · ${e.employee}`;
      map.set(k, [...(map.get(k) || []), e]);
    });
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [aiEntries]);

  const bookedThisSession = useRef<Set<string>>(new Set());
  const book = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Not signed in");
      if (!bot.trim()) throw new Error("Bot name is required");
      const chosen = TIMESHEET_LANES.filter((l) => lanesOn[l.key]);
      if (!chosen.length) throw new Error("Pick at least one lane");
      // Idempotency: skip lanes already booked (server entries or succeeded
      // earlier this session) so a retry only re-POSTs failed lanes.
      const booked = new Set([...bookedLaneKeys(aiEntries), ...bookedThisSession.current]);
      const pending = lanesToBook(chosen, bot, date, booked);
      if (!pending.length) return 0;
      const noteKey = noteLaneKey(pending); // last lane actually POSTed
      for (const lane of pending) {
        const note = lane.key === noteKey
          ? [outputs.trim(), blocked.trim() && `Blocked: ${blocked.trim()}`].filter(Boolean).join(" | ")
          : "";
        const res = await apiRequest("POST", `/api/users/${user.id}/timesheet`, {
          date, employee: bot.trim(), task: aiTaskLabel(lane.label, note),
          startTime: lane.start, endTime: lane.end, hourlyRate: "0",
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || `Booking failed (${res.status})`);
        bookedThisSession.current.add(laneBookingKey(bot, date, lane.key));
      }
      return pending.length;
    },
    onSuccess: (n) => {
      toast({ title: "Shift booked", description: n ? `${n} lane entries saved for ${bot.trim()} on ${date}.` : `Already booked for ${bot.trim()} on ${date} — nothing duplicated.` });
      queryClient.invalidateQueries({ queryKey: ["/api/timesheet"] });
    },
    onError: (e: any) => toast({ title: e?.message || "Booking failed", variant: "destructive" }),
  });

  const downloadSheet = () => {
    const blob = new Blob([timesheetCsv(aiEntries)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "oceanluxe-ai-timesheet.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Layout>
      <div className="space-y-6 p-4 md:p-6 max-w-[1200px] mx-auto">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl md:text-4xl font-semibold tracking-tight flex items-center gap-3">
              <Bot className="w-8 h-8" style={{ color: GOLD }} /> AI Timesheet
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Every Ocean Luxe bot, 8-hour shift, 7 days a week — D4D first 3 hours. Now {etClock(new Date())} ET. Report due 6:30 PM ET.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={downloadSheet}><FileSpreadsheet className="w-4 h-4 mr-2" />Timesheet CSV</Button>
            <Link href="/d4d-ai"><Button style={{ background: GOLD, color: "#121212" }}><Car className="w-4 h-4 mr-2" />D4D AI</Button></Link>
          </div>
        </header>

        <Card className="lg-card">
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-lg"><Clock3 className="w-5 h-5" style={{ color: GOLD }} />Book a shift</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="bot">Bot name</Label>
                <Input id="bot" placeholder="e.g. Bowser, Merlow, Timmy, Sophia, Andrea" value={bot} onChange={(e) => setBot(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="date">Date (ET)</Label>
                <Input id="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              {TIMESHEET_LANES.map((lane) => (
                <button key={lane.key} type="button" onClick={() => setLanesOn((p) => ({ ...p, [lane.key]: !p[lane.key] }))}
                  className={`text-left rounded-xl border p-3 backdrop-blur transition-all ${lanesOn[lane.key] ? "border-[#D4AF37]/70 shadow-[0_0_18px_rgba(212,175,55,0.2)]" : "border-border/60 opacity-50"}`}>
                  <div className="text-xs" style={{ color: GOLD }}>{lane.start}–{lane.end} ET</div>
                  <div className="text-sm font-semibold">{lane.label}</div>
                </button>
              ))}
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="outputs">Tasks done + output counts</Label>
                <Textarea id="outputs" placeholder="Routes covered, flagged, net new, intake by feed, HOT/WARM/COLD, skip-trace queued/done, packets ready, mail/SMS prepared vs sent" value={outputs} onChange={(e) => setOutputs(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="blocked">Blocked + owner</Label>
                <Textarea id="blocked" placeholder="Exact blocker and who owns unblocking it — verified / stored / unknown kept separate" value={blocked} onChange={(e) => setBlocked(e.target.value)} />
              </div>
            </div>
            <Button onClick={() => book.mutate()} disabled={book.isPending} style={{ background: GOLD, color: "#121212" }}>
              {book.isPending ? "Booking…" : "Book shift"}
            </Button>
          </CardContent>
        </Card>

        <Card className="lg-card">
          <CardHeader className="pb-2"><CardTitle className="text-lg">Booked AI shifts {isLoading ? "" : `(${grouped.length})`}</CardTitle></CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-32 w-full" /> : isError ? (
              <p className="text-sm text-muted-foreground">Timesheet data unavailable right now — unknown, not zero.</p>
            ) : grouped.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No AI shift booked in the CRM yet. First shifts book here (Bowser starts 10 AM ET); until then the spreadsheet timesheet is the record — same headers, import-ready. No sample rows.
              </p>
            ) : (
              <div className="space-y-4">
                {grouped.map(([key, rows]) => {
                  const total = rows.reduce((s, r) => s + Number(r.hours || 0), 0);
                  return (
                    <div key={key} className="rounded-xl border border-border/60 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm">{key}</span>
                        <Badge style={{ background: GOLD, color: "#121212" }}>{total.toFixed(1)}h booked</Badge>
                        <Badge variant="outline">{rows[0]?.status || "draft"}</Badge>
                      </div>
                      <ul className="mt-2 space-y-1 text-sm">
                        {rows.map((r) => (
                          <li key={r.id} className="flex flex-wrap gap-x-3 text-muted-foreground">
                            <span className="text-foreground">{r.startTime}–{r.endTime}</span>
                            <span>{Number(r.hours || 0).toFixed(1)}h</span>
                            <span className="break-words">{r.task}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

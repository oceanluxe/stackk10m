import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  Car, Clock3, Flame, MapPin, ShieldCheck, PhoneCall, Mail, MessageSquare,
  AlertTriangle, Route, FileSpreadsheet, Bot, Target,
} from "lucide-react";
import {
  SHIFT_LANES, laneAtEt, shiftProgressEt, etClock, temperatureOf,
  offerFunnel, unknownStageCount, conversionPct, leadSheetCsv, collectPages,
  OPPORTUNITY_PAGE_SIZE, OPPORTUNITY_MAX_ROWS,
} from "@shared/ai-shift";

// D4D AI — Ocean Luxe AI shift command page (Benjamin, Jan 1 2027).
// Real CRM data only (GET /api/opportunities). Anything the CRM does not
// track yet renders as a labeled empty state — never invented rows/counts.
// Outreach stays draft-only until Benjamin approves an exact template.

const GOLD = "#D4AF37";

const TERRITORIES = [
  { name: "Weeki Wachee, FL 34614", detail: "Bowser / Corporate America — Weeki Wachee · Spring Hill · Brooksville · Hudson · Homosassa (~20 mi sweep, close routes first)", route: "Weeki Wachee Gardens / Shoal Line Blvd corridor + inland streets west of US-19, then Spring Hill expansion" },
  { name: "Florida — Orlando / Miami-Dade / Hillsborough", detail: "Lead Radar intake feeds already running", route: "Assigned per shift report" },
  { name: "Massachusetts / Rhode Island", detail: "Boston · Worcester · Providence intake", route: "Assigned per shift report" },
  { name: "Michigan", detail: "Detroit · Genesee · Saginaw · tax-sale intake", route: "Assigned per shift report" },
];

function money(v: unknown): string {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n)
    ? "—" : `$${Math.round(n).toLocaleString()}`;
}

function tempBadge(score: unknown) {
  const t = temperatureOf(score);
  if (t === "HOT") return <Badge className="bg-red-500/15 text-red-400 border-red-500/30"><Flame className="w-3 h-3 mr-1" />HOT</Badge>;
  if (t === "WARM") return <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/30">WARM</Badge>;
  if (t === "COLD") return <Badge variant="outline">COLD</Badge>;
  return <Badge variant="outline" className="opacity-60">UNSCORED</Badge>;
}

function signalsOf(row: any): string {
  const cf = row?.customFields || {};
  const raw = cf.distress_signals || cf.signals || row?.relasReasons;
  if (Array.isArray(raw)) return raw.map((r: any) => typeof r === "string" ? r : r?.label || r?.key || "").filter(Boolean).join(", ") || "—";
  return raw ? String(raw) : "—";
}

export default function D4dAiPage() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const clock = etClock(now);
  const lane = laneAtEt(clock);
  const progress = Math.round(shiftProgressEt(clock) * 100);

  const { data, isLoading, isError } = useQuery<{ rows: any[]; truncated: boolean }>({
    queryKey: ["/api/opportunities", "d4d-ai"],
    queryFn: () => collectPages(async (limit, offset) => {
      const res = await apiRequest("GET", `/api/opportunities?limit=${limit}&offset=${offset}`);
      const json = await res.json().catch(() => []);
      return Array.isArray(json) ? json : [];
    }, OPPORTUNITY_PAGE_SIZE, OPPORTUNITY_MAX_ROWS),
  });
  const rows = data?.rows || [];
  const truncated = !!data?.truncated;
  const unknownStages = unknownStageCount(rows);

  const funnel = useMemo(() => offerFunnel(rows), [rows]);
  const temps = useMemo(() => {
    const c = { HOT: 0, WARM: 0, COLD: 0, UNSCORED: 0 };
    rows.forEach((r) => { c[temperatureOf(r?.relasScore ?? r?.score)]++; });
    return c;
  }, [rows]);

  const packetReady = rows.filter((r) =>
    ["HOT", "WARM"].includes(temperatureOf(r?.relasScore ?? r?.score)) && r?.mao && r?.arv && r?.ownerName);
  const hotNoNextTouch = rows.filter((r) =>
    temperatureOf(r?.relasScore ?? r?.score) === "HOT" && !r?.nextActionAt);
  const noMao = rows.filter((r) => ["HOT", "WARM"].includes(temperatureOf(r?.relasScore ?? r?.score)) && !r?.mao);
  const mailPrepared = rows.filter((r) => /prepared|queued|draft/i.test(String(r?.customFields?.mail_status || ""))).length;
  const mailSent = rows.filter((r) => /^sent/i.test(String(r?.customFields?.mail_status || ""))).length;
  const smsPrepared = rows.filter((r) => /prepared|queued|draft/i.test(String(r?.customFields?.sms_status || ""))).length;
  const smsSent = rows.filter((r) => /^sent/i.test(String(r?.customFields?.sms_status || ""))).length;
  const skipDone = rows.filter((r) => /done|complete|hit/i.test(String(r?.customFields?.skiptrace_status || ""))).length;
  const skipQueued = rows.filter((r) => /queue|pending|running/i.test(String(r?.customFields?.skiptrace_status || ""))).length;

  const bottlenecks = [
    temps.UNSCORED > 0 && `${temps.UNSCORED} unscored — scoring lane is the first bottleneck; HOT/WARM/COLD can't route without RELAS.`,
    noMao.length > 0 && `${noMao.length} HOT/WARM without MAO — comp/MAO must finish while skip-trace runs, before human call.`,
    hotNoNextTouch.length > 0 && `${hotNoNextTouch.length} HOT with no next touch date — follow-up cadence gap; sellers engage after 5–12 touches.`,
    funnel[3].count > 0 && conversionPct(funnel[3].count, funnel[4].count) !== null &&
      `Offer→contract conversion ${conversionPct(funnel[3].count, funnel[4].count)}% — offer volume and follow-up speed drive contracts, not lead count alone.`,
    funnel[0].count > 0 && funnel[3].count === 0 && "Leads exist but zero offers — the bottleneck is conversations/appointments, not intake. Push human-call packets.",
  ].filter(Boolean) as string[];

  const downloadLeadSheet = () => {
    const blob = new Blob([leadSheetCsv(rows)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "oceanluxe-lead-sheet.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Layout>
      <div className="space-y-6 p-4 md:p-6 max-w-[1400px] mx-auto">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl md:text-4xl font-semibold tracking-tight flex items-center gap-3">
              <Car className="w-8 h-8" style={{ color: GOLD }} /> D4D AI
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Ocean Luxe AI shift command — 8 hours, 7 days a week, first 3 hours Driving for Dollars. Built to close deals: volume in, offers out, contracts signed.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={downloadLeadSheet}><FileSpreadsheet className="w-4 h-4 mr-2" />Lead sheet CSV</Button>
            <Link href="/ai-timesheet"><Button style={{ background: GOLD, color: "#121212" }}><Bot className="w-4 h-4 mr-2" />AI Timesheet</Button></Link>
          </div>
        </header>

        {/* Shift clock */}
        <Card className="lg-card overflow-hidden">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg"><Clock3 className="w-5 h-5" style={{ color: GOLD }} />
              Shift clock — {clock} ET {lane ? <Badge style={{ background: GOLD, color: "#121212" }}>{lane.label}</Badge> : <Badge variant="outline">Off shift (10 AM–6 PM ET)</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full transition-all duration-700" style={{ width: `${progress}%`, background: `linear-gradient(90deg, #8a6d1f, ${GOLD})` }} />
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              {SHIFT_LANES.map((l) => (
                <div key={l.key} className={`rounded-xl border p-3 backdrop-blur transition-all ${lane?.key === l.key ? "border-[#D4AF37]/70 shadow-[0_0_24px_rgba(212,175,55,0.25)]" : "border-border/60"}`}>
                  <div className="text-xs font-medium" style={{ color: lane?.key === l.key ? GOLD : undefined }}>{l.startEt}–{l.endEt} ET</div>
                  <div className="text-sm font-semibold mt-0.5">{l.label}</div>
                  <p className="text-xs text-muted-foreground mt-1 leading-snug">{l.detail}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Offer funnel */}
        <Card className="lg-card">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg"><Target className="w-5 h-5" style={{ color: GOLD }} />Offer pipeline — leads to closed</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-24 w-full" /> : isError ? (
              <p className="text-sm text-muted-foreground">CRM data unavailable right now — counts unknown, not zero. Retry once the CRM is restored.</p>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                {funnel.map((s, i) => (
                  <div key={s.key} className="rounded-xl border border-border/60 p-3 text-center backdrop-blur">
                    <div className="text-3xl font-semibold" style={{ color: i >= 3 ? GOLD : undefined }}>{s.count}</div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground mt-1">{s.label}</div>
                    {i > 0 && <div className="text-xs mt-1">{conversionPct(funnel[i - 1].count, s.count) === null ? "—" : `${conversionPct(funnel[i - 1].count, s.count)}% from ${funnel[i - 1].label.toLowerCase()}`}</div>}
                  </div>
                ))}
              </div>
            )}
            {truncated && <p className="text-xs mt-3 rounded-lg border border-[#D4AF37]/40 p-2">Showing first {OPPORTUNITY_MAX_ROWS} leads — more exist in the CRM. Counts below are a floor, not the full pipeline.</p>}
            {unknownStages > 0 && <p className="text-xs text-muted-foreground mt-2">{unknownStages} lead(s) have an unknown stage — excluded from the funnel above, never counted as Leads.</p>}
            <p className="text-xs text-muted-foreground mt-3">
              Target pace: 3–4 contracts/week needs roughly 4–6 signed at 70% close-through, which at industry offer→contract rates means a high, steady offer volume — every HOT/WARM packet should end in an offer or a dated next touch.
            </p>
          </CardContent>
        </Card>

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Territory */}
          <Card className="lg-card">
            <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-lg"><MapPin className="w-5 h-5" style={{ color: GOLD }} />Territory &amp; routes</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {TERRITORIES.map((t) => (
                <div key={t.name} className="rounded-xl border border-border/60 p-3">
                  <div className="text-sm font-semibold flex items-center gap-2"><Route className="w-4 h-4" style={{ color: GOLD }} />{t.name}</div>
                  <p className="text-xs text-muted-foreground mt-1">{t.detail}</p>
                  <p className="text-xs mt-1"><span className="text-muted-foreground">Route:</span> {t.route}</p>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Routes covered / flagged / net-new land in the daily 6:30 PM shift report (after-shift delivery, not a booked lane) and the AI timesheet — no route counts are shown here until a bot books them.</p>
            </CardContent>
          </Card>

          {/* Bottlenecks + packets */}
          <Card className="lg-card">
            <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-lg"><AlertTriangle className="w-5 h-5" style={{ color: GOLD }} />Bottlenecks &amp; human-call packets</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2">
                <Badge className="bg-red-500/15 text-red-400 border-red-500/30">HOT {temps.HOT}</Badge>
                <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/30">WARM {temps.WARM}</Badge>
                <Badge variant="outline">COLD {temps.COLD}</Badge>
                <Badge variant="outline" className="opacity-60">UNSCORED {temps.UNSCORED}</Badge>
              </div>
              <p className="flex items-center gap-2"><PhoneCall className="w-4 h-4" style={{ color: GOLD }} />
                <strong>{packetReady.length}</strong> packets ready for human call (HOT/WARM + owner + ARV + MAO on file)</p>
              <p className="text-xs text-muted-foreground">Skip-trace: {skipQueued} queued · {skipDone} done (from lead records; blank = not tracked yet, not zero effort).</p>
              {bottlenecks.length ? bottlenecks.map((b) => (
                <p key={b} className="text-xs leading-snug rounded-lg border border-[#D4AF37]/40 p-2">{b}</p>
              )) : <p className="text-xs text-muted-foreground">No bottleneck flags from current CRM data.</p>}
            </CardContent>
          </Card>

          {/* Mail/SMS + compliance */}
          <Card className="lg-card">
            <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="w-5 h-5" style={{ color: GOLD }} />Outreach &amp; compliance</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p className="flex items-center gap-2"><Mail className="w-4 h-4" style={{ color: GOLD }} />Direct mail: {mailPrepared} prepared · {mailSent} sent</p>
              <p className="flex items-center gap-2"><MessageSquare className="w-4 h-4" style={{ color: GOLD }} />SMS: {smsPrepared} prepared · {smsSent} sent</p>
              <ul className="text-xs text-muted-foreground space-y-1.5 leading-snug list-disc pl-4">
                <li>No outreach sends without Benjamin's approved exact template — drafts only until then.</li>
                <li>DNC scrub, 10DLC + consent before any texting, honor opt-outs, legal hours 8 AM–9 PM recipient-local.</li>
                <li>Public data only. No invented leads, owners, ARVs, or buyer demand. Unknown stays unknown.</li>
                <li>Wholesaling/assignment disclosed; no false licensed-broker or end-buyer claims; Benjamin approves price and contracts.</li>
                <li>Comp/MAO runs in parallel while skip-trace runs — packet ready before first human call.</li>
              </ul>
            </CardContent>
          </Card>
        </div>

        {/* Lead table */}
        <Card className="lg-card">
          <CardHeader className="pb-2">
            <CardTitle className="text-lg">Lead capture &amp; intake {isLoading ? "" : `(${rows.length})`}</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-40 w-full" /> : rows.length === 0 ? (
              <div className="text-sm text-muted-foreground space-y-2">
                <p>No leads in the CRM yet — this table fills from real intake (D4D flags, tax lien, pre-foreclosure, probate, code, FSBO, absentee) once bots book them. Nothing here is sample data.</p>
                <p>While intake ramps, capture on the lead sheet CSV (same headers, import-ready) and book the shift on the AI timesheet.</p>
              </div>
            ) : (
              <div className="overflow-x-auto -mx-2 px-2">
                <table className="w-full text-sm min-w-[980px]">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground border-b border-border/60">
                      <th className="py-2 pr-3">Address</th><th className="py-2 pr-3">Source</th><th className="py-2 pr-3">Signals</th>
                      <th className="py-2 pr-3">Temp</th><th className="py-2 pr-3">Skip-trace</th><th className="py-2 pr-3">ARV / MAO</th>
                      <th className="py-2 pr-3">Offer</th><th className="py-2">Next touch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 100).map((r) => (
                      <tr key={r.id} className="border-b border-border/40 hover:bg-muted/30 transition-colors">
                        <td className="py-2 pr-3"><Link href={`/property/${r.id}`} className="font-medium hover:underline">{r.address || r.title || `O-${r.id}`}</Link>
                          <div className="text-xs text-muted-foreground">{[r.city, r.state, r.zipCode].filter(Boolean).join(", ") || "—"}</div></td>
                        <td className="py-2 pr-3">{r.customFields?.source_channel || r.source || "—"}</td>
                        <td className="py-2 pr-3 max-w-[220px] truncate" title={signalsOf(r)}>{signalsOf(r)}</td>
                        <td className="py-2 pr-3">{tempBadge(r.relasScore ?? r.score)}</td>
                        <td className="py-2 pr-3">{r.customFields?.skiptrace_status || "—"}</td>
                        <td className="py-2 pr-3">{money(r.arv)} / {money(r.mao)}</td>
                        <td className="py-2 pr-3">{r.offerPrice ? money(r.offerPrice) : (r.stage || "—")}</td>
                        <td className="py-2">{r.nextActionAt ? new Date(r.nextActionAt).toLocaleDateString() : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 100 && <p className="text-xs text-muted-foreground mt-2">Showing first 100 of {rows.length} — full list in Opportunities.</p>}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

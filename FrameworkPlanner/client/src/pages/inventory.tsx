import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { apiRequest } from "@/lib/queryClient";
import { useActiveProgramConfig } from "@/lib/programConfig";
import { moduleEnabledForProgram } from "@shared/programs";
import { toast } from "sonner";

// Tech & Devices inventory: Logical Wireless dropship, no stock held.
// Prices are public listed (checked 2026-12-15); account cost and bare
// screen-part cost are UNVERIFIED. Retail markup is owner-set (admins only).
export default function InventoryPage() {
  const { program, tier, slug } = useActiveProgramConfig();
  const enabled = moduleEnabledForProgram(program, tier, "inventory");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [markupDraft, setMarkupDraft] = useState<Record<string, string>>({});
  const [quoteModel, setQuoteModel] = useState("");
  const [quoteHours, setQuoteHours] = useState("1");
  const [quotePart, setQuotePart] = useState("");
  const [quote, setQuote] = useState<any>(null);
  const queryClient = useQueryClient();

  const params = new URLSearchParams({ program: "tech-devices", limit: "100" });
  if (q) params.set("q", q);
  if (category) params.set("category", category);
  const { data, isLoading, error } = useQuery<any>({
    queryKey: ["/api/inventory", q, category],
    enabled,
    queryFn: async () => (await apiRequest("GET", `/api/inventory?${params}`)).json(),
  });

  const markupMutation = useMutation({
    mutationFn: async (input: { sku: string; markupPercent: number | null }) =>
      (await apiRequest("PATCH", "/api/inventory/markup", input)).json(),
    onSuccess: () => {
      toast.success("Markup saved");
      queryClient.invalidateQueries({ queryKey: ["/api/inventory"] });
    },
    onError: (e: any) => toast.error(e?.message || "Markup save failed (admins/super admins only)"),
  });

  async function runQuote() {
    try {
      const res = await apiRequest("POST", "/api/inventory/repair-quote?program=tech-devices", {
        model: quoteModel,
        laborHours: Number(quoteHours || 0),
        partCostUsd: quotePart.trim() === "" ? null : Number(quotePart),
      });
      setQuote(await res.json());
    } catch (e: any) {
      toast.error(e?.message || "Quote failed");
    }
  }

  if (!enabled) {
    return (
      <Layout>
        <main className="mx-auto w-full max-w-3xl px-4 py-6">
          <h1 className="text-xl font-semibold">Inventory</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Inventory is part of the Tech &amp; Devices program. Switch programs to use it
            (current program: {program.name}).
          </p>
        </main>
      </Layout>
    );
  }

  const summary = data?.summary;
  const money = (n: number) => `$${Number(n).toFixed(2)}`;

  return (
    <Layout>
      <main className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-4 sm:py-6">
        <h1 className="text-xl font-semibold sm:text-2xl">Tech &amp; Devices Inventory</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Supplier: Logical Wireless — dropship, no inventory held. Repair labor $45/hr,
          screen priced by model. Public listed prices checked 2026-12-15; account cost
          and bare screen-part cost are <strong>UNVERIFIED</strong> (login/quote-walled).
          Retail markup is owner-set — blank means not set, never invented.
        </p>

        {summary && (
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Seeded items", summary.totalSeeded],
              ["Devices / parts", summary.publicListedPrices],
              ["Screen service comps", summary.screenServiceCompPrices],
              ["Flagged UNVERIFIED", summary.flaggedUnverified?.length ?? 0],
            ].map(([label, value]) => (
              <Card key={String(label)}>
                <CardContent className="p-3">
                  <div className="text-lg font-semibold">{String(value)}</div>
                  <div className="text-xs text-muted-foreground">{String(label)}</div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <Card className="mt-4">
          <CardHeader className="p-4 pb-2"><CardTitle className="text-base">Repair quote ($45/hr + part by model)</CardTitle></CardHeader>
          <CardContent className="grid gap-2 p-4 pt-2 sm:grid-cols-4">
            <Input aria-label="Device model" placeholder="Model, e.g. iPhone 13" value={quoteModel} onChange={e => setQuoteModel(e.target.value)} className="min-h-11" />
            <Input aria-label="Labor hours" inputMode="decimal" placeholder="Labor hours" value={quoteHours} onChange={e => setQuoteHours(e.target.value)} className="min-h-11" />
            <Input aria-label="Part cost (owner-supplied)" inputMode="decimal" placeholder="Part cost $ (owner-supplied)" value={quotePart} onChange={e => setQuotePart(e.target.value)} className="min-h-11" />
            <Button onClick={runQuote} className="min-h-11">Quote</Button>
            {quote && (
              <div className="text-sm sm:col-span-4">
                {quote.complete
                  ? <p>Labor {money(quote.laborUsd)} + part {money(quote.partCostUsd)} = <strong>{money(quote.totalUsd)}</strong></p>
                  : <p className="text-amber-600 dark:text-amber-400">{quote.warning} Labor alone: {money(quote.laborUsd)}.</p>}
                {quote.screenServiceComp && (
                  <p className="mt-1 text-muted-foreground">
                    Comp only: Logical Wireless screen-replacement service for {quote.model} is {money(quote.screenServiceComp.servicePriceUsd)} (checked {quote.screenServiceComp.dateChecked}) — not part cost.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Input aria-label="Search inventory" placeholder="Search SKU, model, item…" value={q} onChange={e => setQ(e.target.value)} className="min-h-11 flex-1" />
          <div className="flex gap-1" role="group" aria-label="Category filter">
            {["", "device", "part", "screen"].map(c => (
              <Button key={c || "all"} variant={category === c ? "default" : "outline"} className="min-h-11 flex-1 sm:flex-none"
                onClick={() => setCategory(c)}>{c || "All"}</Button>
            ))}
          </div>
        </div>

        {isLoading && <p className="mt-4 text-sm">Loading inventory…</p>}
        {error && <p className="mt-4 text-sm text-destructive">Inventory failed to load.</p>}
        {data && <p className="mt-3 text-xs text-muted-foreground">{data.total} items (showing {data.items.length}) · program {slug}</p>}

        <div className="mt-2 grid gap-2">
          {(data?.items || []).map((item: any) => (
            <Card key={item.sku}>
              <CardContent className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{item.name}</span>
                    <Badge variant="outline">{item.category}</Badge>
                    {item.priceType === "screen_replacement_service_comp"
                      ? <Badge variant="secondary">service comp — part cost UNVERIFIED</Badge>
                      : <Badge variant="secondary">public list — account cost UNVERIFIED</Badge>}
                  </div>
                  <div className="mt-1 break-words text-xs text-muted-foreground">
                    {item.sku} · {item.model} · dropship (0 held) · checked {item.dateChecked} ·{" "}
                    <a className="underline" href={item.sourceUrl} target="_blank" rel="noreferrer">source</a>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-right">
                    <div className="font-semibold">
                      {item.costLowUsd === item.costHighUsd ? money(item.costLowUsd) : `${money(item.costLowUsd)}–${money(item.costHighUsd)}`}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.retail
                        ? `Retail ${money(item.retail.retailLowUsd)}–${money(item.retail.retailHighUsd)} (+${item.retail.markupPercent}%)`
                        : "Retail not set (owner markup)"}
                    </div>
                  </div>
                  <Input aria-label={`Markup percent for ${item.sku}`} inputMode="decimal" placeholder="Markup %"
                    className="min-h-11 w-24"
                    value={markupDraft[item.sku] ?? (item.retailMarkupPercent ?? "")}
                    onChange={e => setMarkupDraft({ ...markupDraft, [item.sku]: e.target.value })} />
                  <Button variant="outline" className="min-h-11"
                    onClick={() => {
                      const raw = (markupDraft[item.sku] ?? "").trim();
                      markupMutation.mutate({ sku: item.sku, markupPercent: raw === "" ? null : Number(raw) });
                    }}>
                    Save
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {summary?.flaggedUnverified?.length > 0 && (
          <Card className="mt-4">
            <CardHeader className="p-4 pb-2"><CardTitle className="text-base">Flagged — price UNVERIFIED, not seeded</CardTitle></CardHeader>
            <CardContent className="p-4 pt-2 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                {summary.flaggedUnverified.map((f: any) => (
                  <li key={f.item}><strong>{f.item}</strong> ({f.model}) — {f.reason}</li>
                ))}
              </ul>
              <p className="mt-3 font-medium">Owner-supplied to unlock real margins:</p>
              <ul className="list-disc space-y-1 pl-5">
                {summary.ownerSuppliedNeeded.map((x: string) => <li key={x}>{x}</li>)}
              </ul>
            </CardContent>
          </Card>
        )}
      </main>
    </Layout>
  );
}

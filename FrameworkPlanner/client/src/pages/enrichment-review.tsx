import { Layout } from "@/components/layout/Layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Check, X, Search, Sparkles, ExternalLink } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { apiRequest } from "@/lib/queryClient";

/**
 * Gap 3: AI enrichment review queue. Proposals arrive with source +
 * confidence and an AI-sourced label; nothing touches the record until a
 * human verifies here (verify applies + RELAS rescores server-side).
 */

const FIELD_LABELS: Record<string, string> = {
  ownerName: "Owner name",
  ownerMailingAddress: "Owner mailing address",
  ownerMailingCity: "Owner mailing city",
  ownerMailingState: "Owner mailing state",
  ownerMailingZip: "Owner mailing ZIP",
  lastSaleDate: "Last sale date",
  lastSalePrice: "Last sale price",
  ownerType: "Owner type",
  occupancy: "Occupancy",
};

type Proposal = {
  id: number;
  entityType: "opportunity" | "lead";
  entityId: number;
  entityAddress?: string | null;
  entityOwnerName?: string | null;
  field: string;
  proposedValue: string;
  currentValue?: string | null;
  source: string;
  sourceUrl?: string | null;
  confidence: number;
  status: string;
  proposedBy: string;
  aiSourced: boolean;
  label: string;
  retrievedAt?: string;
  createdAt?: string | null;
};

export default function EnrichmentReview() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("pending");
  const [entityType, setEntityType] = useState<"opportunity" | "lead">("opportunity");
  const [entityId, setEntityId] = useState("");
  const [research, setResearch] = useState<any>(null);
  const [form, setForm] = useState({ field: "ownerMailingAddress", proposedValue: "", source: "", sourceUrl: "", confidence: "0.9" });

  const { data, isLoading, isError, error } = useQuery<{ proposals: Proposal[]; count: number }>({
    queryKey: [`/api/enrichment/proposals?status=${status}`],
    retry: false,
  });
  const proposals = data?.proposals || [];

  const invalidate = () => {
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] || "").startsWith("/api/enrichment/proposals") });
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0] || "").startsWith("/api/metrics/truthful-counts") });
  };

  const reviewMutation = useMutation({
    mutationFn: async ({ id, action }: { id: number; action: "verify" | "reject" }) => {
      const res = await apiRequest("POST", `/api/enrichment/proposals/${id}/${action}`, {});
      return res.json();
    },
    onSuccess: (out: any, vars) => {
      toast.success(vars.action === "verify"
        ? `Verified + applied${out?.relasScore != null ? ` · RELAS ${out.relasScore}` : ""}`
        : "Proposal rejected");
      invalidate();
    },
    onError: (e: any) => toast.error(String(e?.message || e)),
  });

  const researchMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/enrichment/research", {
        entityType, entityId: parseInt(entityId, 10), runner: "manual",
      });
      return res.json();
    },
    onSuccess: (out) => setResearch(out),
    onError: (e: any) => toast.error(String(e?.message || e)),
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/enrichment/proposals", {
        entityType,
        entityId: parseInt(entityId, 10),
        field: form.field,
        proposedValue: form.proposedValue,
        source: form.source,
        sourceUrl: form.sourceUrl || null,
        confidence: parseFloat(form.confidence),
        proposedBy: "human",
      });
      return res.json();
    },
    onSuccess: (out: any) => {
      toast.success(out?.deduped ? "Already in the queue (deduped)" : "Proposal added to the review queue");
      setForm({ ...form, proposedValue: "", source: "", sourceUrl: "" });
      setStatus("pending");
      invalidate();
    },
    onError: (e: any) => toast.error(String(e?.message || e)),
  });

  const entityLabel = (p: Proposal) =>
    `${p.entityType === "opportunity" ? `O-${p.entityId}` : `Lead #${p.entityId}`}` +
    (p.entityAddress ? ` · ${p.entityAddress}` : "") +
    (p.entityOwnerName ? ` · ${p.entityOwnerName}` : "");

  return (
    <Layout>
      <div className="space-y-1">
        <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
          <Sparkles className="h-7 w-7" /> Enrichment Review
        </h1>
        <p className="text-muted-foreground">
          AI/human proposals for missing owner data. Source + confidence on every proposal;
          nothing is applied until you verify — then RELAS rescores automatically.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Research a record</CardTitle>
          <CardDescription>
            The manual runner lists missing fields and the free public sources to check
            (county property appraiser, clerk records, Sunbiz). It proposes nothing without evidence.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label>Record type</Label>
              <Select value={entityType} onValueChange={(v) => setEntityType(v as any)}>
                <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="opportunity">Opportunity</SelectItem>
                  <SelectItem value="lead">Lead</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Record ID</Label>
              <Input className="w-32" inputMode="numeric" placeholder="57" value={entityId}
                onChange={(e) => setEntityId(e.target.value.replace(/[^0-9]/g, ""))} />
            </div>
            <Button disabled={!entityId || researchMutation.isPending} onClick={() => researchMutation.mutate()}>
              <Search className="mr-2 h-4 w-4" /> Research checklist
            </Button>
          </div>

          {research && (
            <div className="rounded-md border p-3 text-sm space-y-2">
              <div className="font-medium">
                {research.status === "no_missing_fields"
                  ? "No missing enrichment fields — nothing to research."
                  : `${research.missingFields?.length || 0} missing field(s) — check these free public sources:`}
              </div>
              {(research.suggestedSources || []).map((s: any) => (
                <div key={s.field} className="flex flex-wrap gap-2">
                  <Badge variant="secondary">{FIELD_LABELS[s.field] || s.field}</Badge>
                  <span>{s.sourceName}</span>
                  <span className="text-muted-foreground">{s.note}</span>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-5">
            <div className="space-y-1">
              <Label>Field</Label>
              <Select value={form.field} onValueChange={(v) => setForm({ ...form, field: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(FIELD_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Proposed value</Label>
              <Input value={form.proposedValue} onChange={(e) => setForm({ ...form, proposedValue: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Source (required)</Label>
              <Input placeholder="OCPA parcel …" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Source URL</Label>
              <Input placeholder="https://…" value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label>Confidence 0–1</Label>
              <Input inputMode="decimal" value={form.confidence} onChange={(e) => setForm({ ...form, confidence: e.target.value })} />
            </div>
          </div>
          <Button variant="outline"
            disabled={!entityId || !form.proposedValue.trim() || !form.source.trim() || createMutation.isPending}
            onClick={() => createMutation.mutate()}>
            Add proposal to queue
          </Button>
        </CardContent>
      </Card>

      <Tabs value={status} onValueChange={setStatus}>
        <TabsList>
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="verified">Verified</TabsTrigger>
          <TabsTrigger value="rejected">Rejected</TabsTrigger>
          <TabsTrigger value="all">All</TabsTrigger>
        </TabsList>
      </Tabs>

      {isLoading ? (
        <p className="text-muted-foreground">Loading proposals…</p>
      ) : isError ? (
        <Card><CardContent className="py-6 text-sm">
          Could not load proposals: {String((error as any)?.message || error)}
        </CardContent></Card>
      ) : proposals.length === 0 ? (
        <Card><CardContent className="py-6 text-sm text-muted-foreground">
          No {status === "all" ? "" : status} proposals. Unknown fields stay no-data until evidence arrives.
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {proposals.map((p) => (
            <Card key={p.id}>
              <CardContent className="py-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entityLabel(p)}</span>
                  <Badge variant="outline">{FIELD_LABELS[p.field] || p.field}</Badge>
                  {p.aiSourced
                    ? <Badge>AI-sourced</Badge>
                    : <Badge variant="secondary">Human-sourced</Badge>}
                  <Badge variant={p.confidence >= 0.8 ? "default" : "secondary"}>
                    {Math.round(p.confidence * 100)}% confidence
                  </Badge>
                  <Badge variant="outline" className="capitalize">{p.status}</Badge>
                </div>
                <div className="text-sm">
                  <span className="text-muted-foreground">Current: </span>
                  {p.currentValue ? p.currentValue : <span className="italic">no data</span>}
                  <span className="mx-2">→</span>
                  <span className="font-medium">{p.proposedValue}</span>
                </div>
                <div className="text-sm text-muted-foreground flex flex-wrap items-center gap-2">
                  <span>{p.label}</span>
                  {p.sourceUrl && (
                    <a className="inline-flex items-center gap-1 underline" href={p.sourceUrl} target="_blank" rel="noreferrer">
                      source <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {p.retrievedAt && <span>· retrieved {new Date(p.retrievedAt).toLocaleDateString()}</span>}
                </div>
                {p.status === "pending" && (
                  <div className="flex gap-2 pt-1">
                    <Button size="sm" disabled={reviewMutation.isPending}
                      onClick={() => reviewMutation.mutate({ id: p.id, action: "verify" })}>
                      <Check className="mr-1 h-4 w-4" /> Verify + apply
                    </Button>
                    <Button size="sm" variant="outline" disabled={reviewMutation.isPending}
                      onClick={() => reviewMutation.mutate({ id: p.id, action: "reject" })}>
                      <X className="mr-1 h-4 w-4" /> Reject
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </Layout>
  );
}

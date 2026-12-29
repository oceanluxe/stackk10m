import { Layout } from "@/components/layout/Layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { VoiceActionDialog } from "@/components/leads/VoiceActionDialog";
import { UnderwriteDealWorkspace } from "@/components/underwriting/UnderwriteDealWorkspace";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Mic, RotateCcw, History, ArrowRight, FlaskConical } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

type PlaygroundSession = {
  id: number;
  address: string | null;
  createdAt?: string | null;
  created_at?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
};

function RecentSessions({ onResume }: { onResume: (s: PlaygroundSession) => void }) {
  const { data: sessions = [], isLoading } = useQuery<PlaygroundSession[]>({
    queryKey: ["/api/playground/sessions/recent"],
    queryFn: async () => {
      const res = await fetch("/api/playground/sessions/recent?limit=10", { credentials: "include" });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data) ? data : [];
    },
  });

  if (isLoading) {
    return <p className="text-sm text-muted-foreground py-4 text-center">Loading recent research…</p>;
  }

  if (!sessions.length) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base flex items-center gap-2">
          <History className="h-4 w-4 text-primary" aria-hidden />
          Recent research
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {sessions.map((s) => {
            const when = s.updated_at || s.updatedAt || s.created_at || s.createdAt;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onResume(s)}
                className="w-full flex items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted/50"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{s.address || `Session ${s.id}`}</p>
                  {when && (
                    <p className="text-xs text-muted-foreground">
                      {new Date(when).toLocaleDateString()} · {new Date(when).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  )}
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

type PlaygroundContext = {
  address: string;
  leadId: number | null;
  propertyId: number | null;
  sessionId: number | null;
};

function parseContextFromLocation(): PlaygroundContext {
  const params = new URLSearchParams(window.location.search);
  const address = String(params.get("address") || "").trim();
  const leadIdRaw = params.get("leadId");
  const propertyIdRaw = params.get("propertyId") || params.get("opportunityId");
  const sessionIdRaw = params.get("sessionId") || params.get("playgroundSessionId");
  const leadId = leadIdRaw ? parseInt(leadIdRaw, 10) : 0;
  const propertyId = propertyIdRaw ? parseInt(propertyIdRaw, 10) : 0;
  const sessionId = sessionIdRaw ? parseInt(sessionIdRaw, 10) : 0;
  return {
    address,
    leadId: leadId > 0 ? leadId : null,
    propertyId: propertyId > 0 ? propertyId : null,
    sessionId: sessionId > 0 ? sessionId : null,
  };
}

export default function Playground() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [context, setContext] = useState<PlaygroundContext>(() => parseContextFromLocation());
  const [addressInput, setAddressInput] = useState(context.address);
  const [resolvedAddress, setResolvedAddress] = useState(context.address);
  const [subject, setSubject] = useState<any>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceParsed, setVoiceParsed] = useState<any | null>(null);
  const [voicePreview, setVoicePreview] = useState<any | null>(null);
  const [voiceActionLogId, setVoiceActionLogId] = useState<number | null>(null);

  const sessionKey = useMemo(() => {
    if (context.sessionId) return `id:${context.sessionId}`;
    if (context.propertyId) return `property:${context.propertyId}`;
    if (context.leadId) return `lead:${context.leadId}`;
    return `addr:${resolvedAddress}`;
  }, [context.leadId, context.propertyId, context.sessionId, resolvedAddress]);

  const toastVoiceError = (error: any) => {
    const msg = String(error?.message || error || "");
    if (msg.startsWith("404:")) {
      toast({ title: "Voice", description: "Voice Playground is not enabled for your account." });
      return;
    }
    toast({ title: "Voice", description: msg || "Something went wrong." });
  };

  const playgroundVoiceContext = useMemo(
    () => ({
      address: resolvedAddress,
      sessionId: context.sessionId,
      leadId: context.leadId,
      propertyId: context.propertyId,
    }),
    [context.leadId, context.propertyId, context.sessionId, resolvedAddress],
  );

  useEffect(() => {
    const hydrate = async () => {
      if (context.address) {
        setResolvedAddress(context.address);
        return;
      }
      if (context.propertyId) {
        try {
          const res = await fetch(`/api/opportunities/${context.propertyId}`, { credentials: "include" });
          if (!res.ok) {
            if (res.status === 503) {
              toast({
                title: "Database unavailable",
                description: "Playground is running in limited mode. Some features may not save.",
                variant: "destructive",
              });
            }
            return;
          }
          const json = await res.json();
          const addr = String(json?.property?.address || "").trim();
          if (addr) setResolvedAddress(addr);
          if (json?.property) setSubject({ address: addr, beds: json.property.beds ?? null, baths: json.property.baths ?? null, sqft: json.property.sqft ?? null, yearBuilt: json.property.yearBuilt ?? null, propertyType: json.property.propertyType ?? null, occupancy: json.property.occupancy ?? null, arv: json.property.arv ?? null, repairCost: json.property.repairCost ?? null, assignmentFee: json.property.assignmentFee ?? null, mao: json.property.mao ?? null });
        } catch {
          toast({
            title: "Network error",
            description: "Could not load opportunity data. You can still enter an address manually.",
            variant: "destructive",
          });
        }
        return;
      }
      if (context.leadId) {
        try {
          const res = await fetch(`/api/leads/${context.leadId}`, { credentials: "include" });
          if (!res.ok) {
            if (res.status === 503) {
              toast({
                title: "Database unavailable",
                description: "Playground is running in limited mode. Some features may not save.",
                variant: "destructive",
              });
            } else if (res.status === 404) {
              toast({
                title: "Lead not found",
                description: "The lead could not be found. Enter an address manually to continue.",
                variant: "destructive",
              });
            }
            return;
          }
          const json = await res.json();
          const addr = String(json?.address || "").trim();
          if (addr) setResolvedAddress(addr);
        } catch {
          toast({
            title: "Network error",
            description: "Could not load lead data. Enter an address manually to continue.",
            variant: "destructive",
          });
        }
      }
    };
    hydrate();
  }, [context.address, context.leadId, context.propertyId]);

  const hasContext = Boolean(context.address || context.leadId || context.propertyId || context.sessionId);

  // Resume the most recent saved session when arriving without any context
  // (e.g. via the dashboard "Resume Playground" action).
  useEffect(() => {
    if (hasContext) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/playground/sessions/recent?limit=1", { credentials: "include" });
        if (!res.ok) return;
        const items = await res.json();
        const latest = Array.isArray(items) ? items[0] : null;
        if (!latest || cancelled) return;
        const addr = String(latest.address || "").trim();
        if (addr) {
          setContext({ address: addr, leadId: null, propertyId: null, sessionId: Number(latest.id) || null });
          setAddressInput(addr);
          setResolvedAddress(addr);
        }
      } catch {
        // stay in the intentional empty state
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasContext]);

  const voiceParseMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/ai/voice/parse", { transcript: voiceTranscript });
      return await res.json();
    },
    onSuccess: (data) => {
      setVoiceParsed(data);
      setVoicePreview(null);
      setVoiceActionLogId(null);
    },
    onError: toastVoiceError,
  });

  const voicePreviewMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/ai/voice/preview", { parsed: voiceParsed, playground: playgroundVoiceContext });
      return await res.json();
    },
    onSuccess: (data) => setVoicePreview(data),
    onError: toastVoiceError,
  });

  const voiceApplyMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/ai/voice/apply", { parsed: voiceParsed, transcript: voiceTranscript, playground: playgroundVoiceContext });
      return await res.json();
    },
    onSuccess: async (data: any) => {
      const id = Number(data?.actionLogId || 0);
      if (id) setVoiceActionLogId(id);
      const nextSessionId = Number(data?.playgroundSessionId || 0);
      if (nextSessionId && !context.sessionId) setContext((c) => ({ ...c, sessionId: nextSessionId }));
      await queryClient.invalidateQueries({ queryKey: ["/api/playground/sessions/open", sessionKey] });
    },
    onError: toastVoiceError,
  });

  const voiceUndoMutation = useMutation({
    mutationFn: async () => {
      if (!voiceActionLogId) throw new Error("Missing action id");
      const res = await apiRequest("POST", "/api/ai/voice/undo", { aiActionLogId: voiceActionLogId });
      return await res.json();
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/playground/sessions/open", sessionKey] });
    },
    onError: toastVoiceError,
  });

  return (
    <Layout>
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2" data-testid="page-title">
            <FlaskConical className="h-8 w-8 text-primary" />
            Research Lab
          </h1>
          <div className="text-sm text-muted-foreground">Full deal research workspace — comps, underwriting, notes, and checklists per property.</div>
        </div>
        <Badge variant="secondary" className="h-6">
          {context.sessionId ? `Session ${context.sessionId}` : "Live"}
        </Badge>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <MapPin className="h-4 w-4 text-primary" />
            Context
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-2">
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2">
              <div className="flex-1 w-full">
                <Input value={addressInput} onChange={(e) => setAddressInput(e.target.value)} placeholder="Address" />
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  const nextAddr = addressInput.trim();
                  setContext((c) => ({ ...c, address: nextAddr, sessionId: null }));
                  setResolvedAddress(nextAddr);
                  toast({ title: "Context updated", description: nextAddr || "—" });
                }}
              >
                Apply
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setVoiceTranscript("");
                  setVoiceParsed(null);
                  setVoicePreview(null);
                  setVoiceActionLogId(null);
                  setVoiceOpen(true);
                }}
              >
                <Mic className="h-4 w-4 mr-2" />
                Voice
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setContext((c) => ({ ...c, sessionId: null }));
                  toast({ title: "Session will reopen on next load" });
                }}
              >
                <RotateCcw className="h-4 w-4 mr-2" />
                Reopen session
              </Button>
            </div>
            <div className="text-xs text-muted-foreground">{resolvedAddress ? `Resolved: ${resolvedAddress}` : "Enter an address to start"}</div>
          </div>
        </CardContent>
      </Card>
      <VoiceActionDialog
        open={voiceOpen}
        onOpenChange={setVoiceOpen}
        mode="playground"
        selectionMode="explicit"
        selectedIds={[]}
        selectedLead={null}
        playgroundContext={playgroundVoiceContext}
        voiceTranscript={voiceTranscript}
        setVoiceTranscript={setVoiceTranscript}
        voiceParsed={voiceParsed}
        setVoiceParsed={setVoiceParsed}
        voicePreview={voicePreview}
        setVoicePreview={setVoicePreview}
        voiceActionLogId={voiceActionLogId}
        setVoiceActionLogId={setVoiceActionLogId}
        mutations={{
          parse: { mutate: () => voiceParseMutation.mutate(), isPending: voiceParseMutation.isPending },
          preview: { mutate: () => voicePreviewMutation.mutate(), isPending: voicePreviewMutation.isPending },
          apply: { mutate: () => voiceApplyMutation.mutate(), isPending: voiceApplyMutation.isPending },
          undo: { mutate: () => voiceUndoMutation.mutate(), isPending: voiceUndoMutation.isPending },
        }}
      />


      {resolvedAddress ? (
        <div className="min-w-0 overflow-hidden"><UnderwriteDealWorkspace address={resolvedAddress} propertyId={context.propertyId} leadId={context.leadId} sessionId={context.sessionId} subject={subject} /></div>
      ) : (
        <div className="space-y-4">
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center justify-center py-10 text-center">
              <FlaskConical className="h-12 w-12 text-primary/40 mb-3" aria-hidden />
              <p className="font-medium">Real estate research lab</p>
              <p className="text-sm text-muted-foreground mt-1 max-w-md">
                Enter a property address above to open the full workspace — in-app research browser,
                comp tracking, deal underwriting with ARV and MAO, notes, and checklists.
              </p>
            </CardContent>
          </Card>
          <RecentSessions
            onResume={(s) => {
              const addr = String(s.address || "").trim();
              if (!addr) return;
              setContext({ address: addr, leadId: null, propertyId: null, sessionId: s.id });
              setAddressInput(addr);
              setResolvedAddress(addr);
            }}
          />
        </div>
      )}
    </Layout>
  );
}

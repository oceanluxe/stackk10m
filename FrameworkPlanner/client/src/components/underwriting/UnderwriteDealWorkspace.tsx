import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { ResearchHub, type PlaygroundQuickLink, type PlaygroundResearchNote } from "@/components/underwriting/ResearchHub";
import { SaveCompDialog } from "@/components/underwriting/SaveCompDialog";
import { UnderwriteDealPanel } from "@/components/underwriting/UnderwriteDealPanel";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { makeAddressSearchUrl, getSafeLocalStorage } from "@/utils/playgroundPersistence";
import { makeEmptyUnderwritingV1, underwritingSchemaV1, type UnderwritingComp, type UnderwritingV1 } from "@shared/underwriting";

type PlaygroundChecklistItem = { id: string; label: string; done: boolean; createdAt: string };
type PlaygroundChecklistJson = { prefs?: { browserMode?: "iframe" | "external" }; items?: PlaygroundChecklistItem[] };

type SubjectSnapshot = {
  address: string;
  beds?: number | null;
  baths?: number | null;
  sqft?: number | null;
  yearBuilt?: number | null;
  propertyType?: string | null;
  occupancy?: string | null;
  arv?: number | string | null;
  repairCost?: number | string | null;
  assignmentFee?: number | string | null;
  mao?: number | string | null;
};

type TemplateDto = { id: number; name: string; config: any };

function nowIso() {
  return new Date().toISOString();
}

function makeCompId() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function safeJsonParse(value: unknown, fallback: any) {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function coerceQuickLinks(raw: any): PlaygroundQuickLink[] {
  if (!Array.isArray(raw)) return [];
  const out: PlaygroundQuickLink[] = [];
  for (const r of raw) {
    const id = typeof r?.id === "string" && r.id ? r.id : "";
    const name = typeof r?.name === "string" ? r.name : typeof r?.label === "string" ? r.label : "";
    const url = typeof r?.url === "string" ? r.url : "";
    const createdAt = typeof r?.createdAt === "string" && r.createdAt ? r.createdAt : new Date().toISOString();
    if (!id || !name || !url) continue;
    out.push({ id, name, url, createdAt });
  }
  return out;
}

function coerceNotes(raw: any): PlaygroundResearchNote[] {
  if (!Array.isArray(raw)) return [];
  const out: PlaygroundResearchNote[] = [];
  for (const r of raw) {
    const id = typeof r?.id === "string" && r.id ? r.id : "";
    const typeRaw = typeof r?.type === "string" ? r.type : "residential";
    const type =
      typeRaw === "land_vacant" || typeRaw === "commercial" || typeRaw === "multi_family" || typeRaw === "residential"
        ? typeRaw
        : "residential";
    const title = typeof r?.title === "string" ? r.title : "";
    const content = typeof r?.content === "string" ? r.content : "";
    const createdAt = typeof r?.createdAt === "string" && r.createdAt ? r.createdAt : new Date().toISOString();
    const updatedAt = typeof r?.updatedAt === "string" && r.updatedAt ? r.updatedAt : createdAt;
    if (!id) continue;
    out.push({ id, type, title, content, createdAt, updatedAt });
  }
  return out;
}

function coerceTags(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const t of raw) {
    const v = typeof t === "string" ? t.trim() : "";
    if (!v) continue;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

function coerceChecklist(raw: any): PlaygroundChecklistJson {
  if (!raw || typeof raw !== "object") return {};
  const prefsRaw = (raw as any).prefs;
  const prefsMode = prefsRaw?.browserMode === "external" ? "external" : prefsRaw?.browserMode === "iframe" ? "iframe" : undefined;
  const itemsRaw = (raw as any).items;
  const items: PlaygroundChecklistItem[] = [];
  if (Array.isArray(itemsRaw)) {
    for (const i of itemsRaw) {
      const id = typeof i?.id === "string" && i.id ? i.id : "";
      const label = typeof i?.label === "string" ? i.label : "";
      const done = Boolean(i?.done);
      const createdAt = typeof i?.createdAt === "string" && i.createdAt ? i.createdAt : new Date().toISOString();
      if (!id || !label.trim()) continue;
      items.push({ id, label: label.trim(), done, createdAt });
    }
  }
  return { prefs: prefsMode ? { browserMode: prefsMode } : undefined, items };
}

export function UnderwriteDealWorkspace(props: {
  address: string;
  propertyId?: number | null;
  leadId?: number | null;
  subject?: SubjectSnapshot | null;
  sessionId?: number | null;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const address = String(props.address || "").trim();
  const propertyId = props.propertyId ?? null;
  const leadId = props.leadId ?? null;
  const subject = props.subject ?? null;

  const sessionKey = props.sessionId ? `id:${props.sessionId}` : propertyId ? `property:${propertyId}` : leadId ? `lead:${leadId}` : `addr:${address}`;

  const localStateKey = `playground_workspace_local:${sessionKey}`;

  type WorkspaceLocalState = {
    currentUrl?: string;
    underwriting?: any;
    quickLinks?: PlaygroundQuickLink[];
    notes?: PlaygroundResearchNote[];
    tags?: string[];
    checklist?: PlaygroundChecklistItem[];
    browserMode?: "iframe" | "external";
    assignedTo?: number | null;
    assignmentDueAt?: string | null;
    assignmentStatus?: string | null;
  };

  function loadLocalState(): WorkspaceLocalState | null {
    try {
      const ls = getSafeLocalStorage().storage;
      const raw = ls.getItem(localStateKey);
      if (!raw) return null;
      return JSON.parse(raw) as WorkspaceLocalState;
    } catch {
      return null;
    }
  }

  function saveLocalState(state: WorkspaceLocalState): void {
    try {
      const ls = getSafeLocalStorage().storage;
      ls.setItem(localStateKey, JSON.stringify(state));
    } catch {}
  }

  const {
    data: session,
    isLoading: sessionLoading,
    error: sessionError,
  } = useQuery<any>({
    queryKey: ["/api/playground/sessions/open", sessionKey],
    queryFn: async () => {
      if (props.sessionId && props.sessionId > 0) {
        const res = await fetch(`/api/playground/sessions/${props.sessionId}`, { credentials: "include" });
        const json = await res.json();
        if (!res.ok) {
          const err: any = new Error(json?.message || "Failed to load session");
          err.status = res.status;
          err.kind = json?.kind;
          throw err;
        }
        return json;
      }
      if (!address) throw new Error("Address is required");
      const res = await fetch(`/api/playground/sessions/open`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, propertyId: propertyId ?? undefined, leadId: leadId ?? undefined }),
      });
      const json = await res.json();
      if (!res.ok) {
        const err: any = new Error(json?.message || "Failed to open session");
        err.status = res.status;
        err.kind = json?.kind;
        throw err;
      }
      return json;
    },
    enabled: Boolean(address) || (props.sessionId ? props.sessionId > 0 : false),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });

  const sessionErr = sessionError as any;
  const dbUnavailable = sessionErr?.status === 503 || sessionErr?.kind === "db_unavailable";

  const { data: templates } = useQuery<TemplateDto[]>({
    queryKey: ["/api/underwriting/templates"],
    queryFn: async () => {
      const res = await fetch("/api/underwriting/templates", { credentials: "include" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Failed to load templates");
      return Array.isArray(json) ? json : [];
    },
  });

  const [currentUrl, setCurrentUrl] = useState<string>(() => makeAddressSearchUrl(address));
  const [underwriting, setUnderwriting] = useState<UnderwritingV1>(() => makeEmptyUnderwritingV1(nowIso()));
  // Slice 2 carry-over: seed ARV/repairs from the Opportunity (single source) when present.
  useEffect(() => {
    const arv = subject?.arv != null ? Number(subject.arv) : null;
    const repairs = subject?.repairCost != null ? Number(subject.repairCost) : null;
    if (!arv && !repairs) return;
    setUnderwriting((u:any) => ({ ...u,
      arv: arv && !u.arv?.value ? { ...u.arv, method: "manual", value: arv } : u.arv,
      repairs: repairs && !(u.repairs?.liteEstimate) ? { ...u.repairs, mode: "lite", liteEstimate: repairs } : u.repairs }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject?.arv, subject?.repairCost]);
  const [quickLinks, setQuickLinks] = useState<PlaygroundQuickLink[]>([]);
  const [notes, setNotes] = useState<PlaygroundResearchNote[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [checklist, setChecklist] = useState<PlaygroundChecklistItem[]>([]);
  const [browserMode, setBrowserMode] = useState<"iframe" | "external">("iframe");
  const [assignedTo, setAssignedTo] = useState<number | null>(null);
  const [assignmentDueAt, setAssignmentDueAt] = useState<string | null>(null);
  const [assignmentStatus, setAssignmentStatus] = useState<string | null>(null);
  // Save-comp dialog state — shared by the header button and the Shift+C hotkey.
  const [saveCompOpen, setSaveCompOpen] = useState(false);
  // M7 fix: hydrate local state from the session ONLY on first load per session id.
  // Previously this effect depended on the whole `session` object, so every debounced
  // PATCH response (setQueryData) re-ran it and reset currentUrl/notes/etc. from the
  // server, clobbering whatever the user had just typed/navigated to.
  const hydratedSessionIdRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const dbToastShownRef = useRef(false);

  useEffect(() => {
    if (sessionLoading) return;

    const sessionForHydration = session as any;
    const sessionIdNum = typeof sessionForHydration?.id === "number" ? sessionForHydration.id : null;
    if (sessionIdNum !== null && hydratedSessionIdRef.current === sessionIdNum) return; // already hydrated this session

    if (session && session.id) {
      const nextUrl = String(session?.currentUrl || "").trim() || String(session?.current_url || "").trim() || makeAddressSearchUrl(address);
      setCurrentUrl(nextUrl);
      let raw: any = {};
      try {
        raw = session?.underwritingJson ? JSON.parse(session.underwritingJson) : {};
      } catch {
        raw = {};
      }
      const parsed = underwritingSchemaV1.safeParse(raw);
      setUnderwriting(parsed.success ? parsed.data : makeEmptyUnderwritingV1(nowIso()));
      const nextLinks = coerceQuickLinks(safeJsonParse(session?.bookmarksJson, []));
      const nextNotes = coerceNotes(safeJsonParse(session?.notesJson, []));
      const nextTags = coerceTags(safeJsonParse(session?.tagsJson, []));
      const checklistJson = coerceChecklist(safeJsonParse(session?.checklistJson, {}));
      setQuickLinks(nextLinks);
      setNotes(nextNotes);
      setTags(nextTags);
      setChecklist(checklistJson.items || []);
      setBrowserMode(checklistJson.prefs?.browserMode || "iframe");
      setAssignedTo(typeof session?.assignedTo === "number" ? session.assignedTo : null);
      setAssignmentDueAt(session?.assignmentDueAt ? new Date(session.assignmentDueAt as any).toISOString().slice(0, 10) : null);
      setAssignmentStatus(typeof session?.assignmentStatus === "string" && session.assignmentStatus.trim() ? session.assignmentStatus : null);
      hydratedSessionIdRef.current = sessionIdNum;
      hydratedRef.current = true;
      return;
    }

    if (dbUnavailable) {
      if (!dbToastShownRef.current) {
        dbToastShownRef.current = true;
        toast({
          title: "Limited mode — database unavailable",
          description: "Changes are saved locally in your browser and will sync when the database is back online.",
          variant: "destructive",
        });
      }
    }

    const saved = loadLocalState();
    if (saved) {
      setCurrentUrl(saved.currentUrl || makeAddressSearchUrl(address));
      setUnderwriting(saved.underwriting ? underwritingSchemaV1.safeParse(saved.underwriting).success ? underwritingSchemaV1.parse(saved.underwriting) : makeEmptyUnderwritingV1(nowIso()) : makeEmptyUnderwritingV1(nowIso()));
      setQuickLinks(saved.quickLinks || []);
      setNotes(saved.notes || []);
      setTags(saved.tags || []);
      setChecklist(saved.checklist || []);
      setBrowserMode(saved.browserMode || "iframe");
      setAssignedTo(saved.assignedTo ?? null);
      setAssignmentDueAt(saved.assignmentDueAt ?? null);
      setAssignmentStatus(saved.assignmentStatus ?? null);
    }
    hydratedRef.current = true;
    hydratedSessionIdRef.current = sessionIdNum; // null in local-only mode; effect can re-run harmlessly
  }, [session, sessionLoading, dbUnavailable, address]);

  useEffect(() => {
    if (!dbUnavailable) dbToastShownRef.current = false;
  }, [dbUnavailable]);

  const patchSession = useMutation({
    mutationFn: async (patch: any) => {
      if (!session?.id) return null;
      const res = await fetch(`/api/playground/sessions/${session.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || "Failed to save session");
      return json;
    },
    onSuccess: (updated) => {
      if (!updated) return;
      qc.setQueryData(["/api/playground/sessions/open", sessionKey], updated);
    },
    onError: (e: any) => {
      toast({ title: "Save failed", description: e?.message || "Unknown error", variant: "destructive" });
    },
  });

  useEffect(() => {
    // Autosave only after the initial hydration has completed.
    if (!hydratedRef.current) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);

    const state: WorkspaceLocalState = {
      currentUrl,
      tags: tags || [],
      quickLinks: quickLinks || [],
      checklist: checklist || [],
      notes: notes || [],
      browserMode,
      underwriting: { ...underwriting, updatedAt: nowIso() },
      assignedTo,
      assignmentDueAt,
      assignmentStatus,
    };

    if (session && session.id) {
      saveTimerRef.current = window.setTimeout(() => {
        patchSession.mutate({
          currentUrl,
          tagsJson: JSON.stringify(tags || []),
          bookmarksJson: JSON.stringify(quickLinks || []),
          checklistJson: JSON.stringify({ prefs: { browserMode }, items: checklist || [] }),
          notesJson: JSON.stringify(notes || []),
          underwritingJson: JSON.stringify({ ...underwriting, updatedAt: nowIso() }),
          assignedTo,
          assignmentDueAt: assignmentDueAt ? new Date(`${assignmentDueAt}T00:00:00.000Z`).toISOString() : null,
          assignmentStatus,
        });
        saveTimerRef.current = null;
      }, 500);
    } else {
      saveTimerRef.current = window.setTimeout(() => {
        saveLocalState(state);
        saveTimerRef.current = null;
      }, 500);
    }

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [currentUrl, notes, quickLinks, underwriting, tags, checklist, browserMode, assignedTo, assignmentDueAt, assignmentStatus, session?.id]);

  const { data: activeTeamResp } = useQuery<any>({
    queryKey: ["/api/teams/active"],
  });

  const activeTeamId = typeof activeTeamResp?.teamId === "number" ? activeTeamResp.teamId : null;

  const { data: teamMembers = [] } = useQuery<any[]>({
    queryKey: ["/api/teams", activeTeamId, "members"],
    enabled: !!activeTeamId,
  });

  const users = useMemo(() => (Array.isArray(teamMembers) ? teamMembers.map((m: any) => m?.user).filter(Boolean) : []), [teamMembers]);

  const selectedTemplate = useMemo(() => {
    const tid = underwriting.templateId ? parseInt(underwriting.templateId, 10) : NaN;
    if (!Number.isFinite(tid)) return null;
    return (templates || []).find((t) => t.id === tid) || null;
  }, [templates, underwriting.templateId]);

  const addComp = (partial: { address?: string; url?: string; soldPrice?: number | null; sqft?: number | null; beds?: number | null; baths?: number | null; domDays?: number | null; distanceMi?: number | null; soldDate?: string | null; yearBuilt?: number | null; status?: "sold" | "active" | "pending" | null; listPrice?: number | null }) => {
    const comp: UnderwritingComp = {
      id: makeCompId(),
      address: String(partial.address || address || "Comp").trim() || "Comp",
      url: partial.url || null,
      distanceMi: partial.distanceMi ?? null,
      domDays: partial.domDays ?? null,
      soldPrice: partial.soldPrice ?? null,
      sqft: partial.sqft ?? null,
      beds: partial.beds ?? null,
      baths: partial.baths ?? null,
      soldDate: partial.soldDate ?? null,
      yearBuilt: partial.yearBuilt ?? null,
      status: partial.status ?? null,
      listPrice: partial.listPrice ?? null,
      included: true,
      primary: false,
      createdAt: nowIso(),
    };
    setUnderwriting((u) => ({ ...u, comps: [comp, ...u.comps], updatedAt: nowIso() }));
    toast({ title: "Comp saved" });
  };

  const handleHotkeys = useRef<(e: KeyboardEvent) => void>(() => {});
  handleHotkeys.current = (e) => {
    if (e.defaultPrevented) return;
    // Skip hotkeys when user is typing in an input, textarea, or contentEditable
    const tag = (e.target as HTMLElement)?.tagName;
    const isEditable = (e.target as HTMLElement)?.isContentEditable;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || isEditable) return;
    const k = e.key.toLowerCase();
    // M8 fix: Shift+C opens the Save-comp dialog (prefilled from the current URL and
    // clipboard) instead of instantly saving the subject page as a $0 junk comp. The
    // deliberate Shift combo avoids accidental saves from stray "c" presses.
    if (k === "c" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
      if (saveCompOpen) return;
      e.preventDefault();
      setSaveCompOpen(true);
      return;
    }
    if (k === "1" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setCurrentUrl(makeAddressSearchUrl(`${address} site:zillow.com`));
      return;
    }
    if (k === "2" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setCurrentUrl(makeAddressSearchUrl(`${address} site:redfin.com`));
      return;
    }
    if (k === "3" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setCurrentUrl(makeAddressSearchUrl(`${address} google maps`));
      return;
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => handleHotkeys.current(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (sessionLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  return (
    <>
      {dbUnavailable && (
        <div className="mb-4 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/20 px-4 py-3 text-sm">
          <div className="flex items-start gap-3">
            <svg className="h-5 w-5 text-amber-600 dark:text-amber-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8.25v4.25m0 4.25h.009M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z" />
            </svg>
            <div>
              <p className="font-medium text-amber-800 dark:text-amber-400">Limited mode — database unavailable</p>
              <p className="text-amber-700 dark:text-amber-500 mt-1">
                Your tags, checklist, notes, bookmarks, and browser history are being saved locally in your browser. They will sync to the server once the database is back online.
              </p>
            </div>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 min-h-[70vh] xl:hidden">
        <div className="min-h-[70vh] min-w-0 max-w-full overflow-x-hidden">
          <ResearchHub
            address={address}
            currentUrl={currentUrl}
            onUrlChange={setCurrentUrl}
            browserMode={browserMode}
            onBrowserModeChange={setBrowserMode}
            quickLinks={quickLinks}
            onQuickLinksChange={setQuickLinks}
            notes={notes}
            onNotesChange={setNotes}
            tags={tags}
            onTagsChange={setTags}
            checklist={checklist}
            onChecklistChange={setChecklist}
            assignedTo={assignedTo}
            onAssignedToChange={setAssignedTo}
            assignmentDueAt={assignmentDueAt}
            onAssignmentDueAtChange={setAssignmentDueAt}
            assignmentStatus={assignmentStatus}
            onAssignmentStatusChange={setAssignmentStatus}
            users={users || []}
            onOpenSaveComp={() => setSaveCompOpen(true)}
            onSaveComp={(comp) => addComp({ ...comp, url: comp.url || currentUrl })}
          />
        </div>
        <div className="min-h-[70vh] min-w-0">
          <UnderwriteDealPanel
            subject={subject}
            underwriting={underwriting}
            templates={templates || []}
            selectedTemplate={selectedTemplate}
            onUnderwritingChange={setUnderwriting}
            onCreateTemplate={async (name, config) => {
              const res = await fetch("/api/underwriting/templates", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name, config }),
              });
              const json = await res.json();
              if (!res.ok) throw new Error(json?.message || "Failed to create template");
              qc.invalidateQueries({ queryKey: ["/api/underwriting/templates"] });
              return json;
            }}
            onRunAi={async (payload) => {
              const res = await fetch("/api/underwriting/ai", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              });
              const json = await res.json();
              if (!res.ok) throw new Error(json?.message || "AI request failed");
              return json;
            }}
          />
        </div>
      </div>

      <div className="hidden xl:block min-h-[70vh]">
        <ResizablePanelGroup direction="horizontal" className="min-h-[70vh]" autoSaveId="underwrite-workspace">
          <ResizablePanel defaultSize={65} minSize={35}>
            <div className="h-full min-w-0">
              <ResearchHub
                address={address}
                currentUrl={currentUrl}
                onUrlChange={setCurrentUrl}
                browserMode={browserMode}
                onBrowserModeChange={setBrowserMode}
                quickLinks={quickLinks}
                onQuickLinksChange={setQuickLinks}
                notes={notes}
                onNotesChange={setNotes}
                tags={tags}
                onTagsChange={setTags}
                checklist={checklist}
                onChecklistChange={setChecklist}
                assignedTo={assignedTo}
                onAssignedToChange={setAssignedTo}
                assignmentDueAt={assignmentDueAt}
                onAssignmentDueAtChange={setAssignmentDueAt}
                assignmentStatus={assignmentStatus}
                onAssignmentStatusChange={setAssignmentStatus}
                users={users || []}
                onSaveComp={(comp) => addComp({ ...comp, url: comp.url || currentUrl })}
              />
            </div>
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel defaultSize={35} minSize={25}>
            <div className="h-full min-w-0">
              <UnderwriteDealPanel
                subject={subject}
                underwriting={underwriting}
                templates={templates || []}
                selectedTemplate={selectedTemplate}
                onUnderwritingChange={setUnderwriting}
                onCreateTemplate={async (name, config) => {
                  const res = await fetch("/api/underwriting/templates", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ name, config }),
                  });
                  const json = await res.json();
                  if (!res.ok) throw new Error(json?.message || "Failed to create template");
                  qc.invalidateQueries({ queryKey: ["/api/underwriting/templates"] });
                  return json;
                }}
                onRunAi={async (payload) => {
                  const res = await fetch("/api/underwriting/ai", {
                    method: "POST",
                    credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  });
                  const json = await res.json();
                  if (!res.ok) throw new Error(json?.message || "AI request failed");
                  return json;
                }}
              />
            </div>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      <SaveCompDialog
        open={saveCompOpen}
        onOpenChange={setSaveCompOpen}
        defaultAddress={address}
        defaultUrl={currentUrl}
        onSave={(comp) => addComp({ ...comp, url: comp.url || currentUrl })}
      />
    </>
  );
}

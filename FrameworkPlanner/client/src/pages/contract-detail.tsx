import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useRef, useState } from "react";
import { useParams, useLocation } from "wouter";
import { FileText, Download, Send, Eye, CheckCircle, AlertCircle, Users, Clock, History, Paperclip, StickyNote, ListTodo, Trash2 } from "lucide-react";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-500",
  ready_to_send: "bg-blue-400",
  sent: "bg-blue-600",
  viewed: "bg-blue-400",
  partially_signed: "bg-yellow-600",
  signed: "bg-green-600",
  executed: "bg-green-700",
  declined: "bg-red-600",
  expired: "bg-gray-600",
  voided: "bg-red-700",
};

export default function ContractDetail() {
  const { id } = useParams();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const contractId = parseInt(id || "0", 10);
  const [sendOpen, setSendOpen] = useState(false);
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [signerUrl, setSignerUrl] = useState("");
  const [voidReason, setVoidReason] = useState("");
  const [voidOpen, setVoidOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [signingMode, setSigningMode] = useState("parallel");
  const [newSignerRole, setNewSignerRole] = useState("signer");
  const [newSignerOrder, setNewSignerOrder] = useState("1");
  const [newSignerAccessCode, setNewSignerAccessCode] = useState("");
  const [fieldType, setFieldType] = useState("signature");
  const [fieldSignerId, setFieldSignerId] = useState("");
  const [fieldPage, setFieldPage] = useState("1");
  const [fieldLabel, setFieldLabel] = useState("");
  const [fieldPos, setFieldPos] = useState({ x: 0.1, y: 0.85 });
  const [, setLocation] = useLocation();

  const { data: contract, isLoading } = useQuery<any>({
    queryKey: [`/api/contracts/${contractId}`],
    enabled: Number.isFinite(contractId) && contractId > 0,
  });

  const { data: signers = [] } = useQuery<any[]>({
    queryKey: [`/api/contracts/${contractId}/signers`],
    enabled: Number.isFinite(contractId) && contractId > 0,
  });

  const { data: fields = [] } = useQuery<any[]>({
    queryKey: [`/api/contracts/${contractId}/fields`],
    enabled: Number.isFinite(contractId) && contractId > 0,
  });

  const { data: events = [] } = useQuery<any[]>({
    queryKey: [`/api/contracts/${contractId}/events`],
    enabled: Number.isFinite(contractId) && contractId > 0,
  });

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!contractId) throw new Error("Missing contract");
      const res = await fetch(`/api/contracts/${contractId}/send`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signingMode }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        let msg = text;
        try { msg = JSON.parse(text)?.message || text; } catch {}
        throw new Error(msg || `Failed to send (${res.status})`);
      }
      return res.json();
    },
    onSuccess: (result: any) => {
      const failed = (result?.signerResults || []).filter((r: any) => !r.emailSent);
      if (failed.length > 0) {
        toast({
          title: "Contract sent, but some emails failed",
          description: failed.map((r: any) => `${r.email || `signer ${r.signerId}`}: ${r.emailError || "delivery failed"}`).join("; "),
          variant: "destructive",
        });
      } else {
        toast({ title: "Contract sent for signature" });
      }
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/signers`] });
      setSendOpen(false);
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to send", variant: "destructive" }),
  });

  const voidMutation = useMutation({
    mutationFn: async () => {
      if (!contractId) throw new Error("Missing contract");
      const res = await fetch(`/api/contracts/${contractId}/void`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason: voidReason }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || `Failed to void (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Contract voided" });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}`] });
      setVoidOpen(false);
      setVoidReason("");
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to void", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!contractId) throw new Error("Missing contract");
      const res = await fetch(`/api/contracts/${contractId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || `Failed to delete (${res.status})`);
      }
      return res.json().catch(() => ({}));
    },
    onSuccess: () => {
      toast({ title: "Contract deleted" });
      setDeleteOpen(false);
      setLocation("/contracts");
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to delete", variant: "destructive" }),
  });

  const executeMutation = useMutation({
    mutationFn: async () => {
      if (!contractId) throw new Error("Missing contract");
      const res = await fetch(`/api/contracts/${contractId}/execute`, { method: "POST", credentials: "include" });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text || `Failed to execute (${res.status})`);
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Contract executed" });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}`] });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to execute", variant: "destructive" }),
  });

  // M51: the signed copy is a real file — stored in the document vault and
  // linked to the contract via executedDocumentId.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      if (!contractId) throw new Error("Missing contract");
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/contracts/${contractId}/upload-signed`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      if (!res.ok) {
        let msg = `Failed to upload (${res.status})`;
        try {
          const j = JSON.parse(await res.text());
          if (j?.message) msg = j.message;
        } catch {}
        throw new Error(msg);
      }
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Signed copy uploaded", description: "Stored in the document vault and linked to this contract." });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}`] });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to upload", variant: "destructive" }),
  });

  // E-sign Slice 1: raw signing tokens are unrecoverable by design (only a
  // hash is stored), so there is no link to copy — Resend re-mints a fresh
  // link (killing the old one) and re-emails it. If email delivery fails,
  // the fresh link is copied to the clipboard as the fallback.
  const resendMutation = useMutation({
    mutationFn: async (signer: any) => {
      const res = await fetch(`/api/contracts/${contractId}/signers/${signer.id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || `Failed to resend (${res.status})`);
      return json;
    },
    onSuccess: async (result: any) => {
      if (result.emailSent) {
        toast({ title: "Signing email resent", description: `Fresh link sent to ${result.email}. The previous link no longer works.` });
      } else {
        try {
          await navigator.clipboard.writeText(result.signingUrl);
          toast({
            title: "Email failed — fresh link copied",
            description: `${result.emailError || "Email delivery failed"}. Paste the copied link to the signer yourself.`,
            variant: "destructive",
          });
        } catch {
          toast({ title: "Email failed", description: result.emailError || "Email delivery failed", variant: "destructive" });
        }
      }
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/signers`] });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}`] });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to resend", variant: "destructive" }),
  });

  const addSignerMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/contracts/${contractId}/signers`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: signerName.trim(), email: signerEmail.trim(),
          role: newSignerRole, signingOrder: parseInt(newSignerOrder, 10) || 0,
          accessCode: newSignerAccessCode.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || "Failed to add recipient");
      return json;
    },
    onSuccess: () => {
      toast({ title: "Recipient added" });
      setSignerName(""); setSignerEmail(""); setNewSignerAccessCode("");
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/signers`] });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to add recipient", variant: "destructive" }),
  });

  const lifecycleMutation = useMutation({
    mutationFn: async (input: { path: string; body?: any; label: string }) => {
      const res = await fetch(input.path, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.body || {}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || `Failed to ${input.label}`);
      return { ...json, label: input.label };
    },
    onSuccess: (result: any) => {
      toast({ title: `${result.label} done` });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/signers`] });
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/events`] });
    },
    onError: (e: any) => toast({ title: e?.message || "Action failed", variant: "destructive" }),
  });

  const addFieldMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/contracts/${contractId}/fields`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fieldType,
          signerId: fieldSignerId ? parseInt(fieldSignerId, 10) : null,
          page: parseInt(fieldPage, 10) || 1,
          x: fieldPos.x, y: fieldPos.y,
          width: fieldType === "checkbox" ? 0.08 : 0.3,
          height: 0.05,
          required: true,
          fieldLabel: fieldLabel.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || "Failed to add field");
      return json;
    },
    onSuccess: () => {
      toast({ title: "Field placed" });
      setFieldLabel("");
      queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/fields`] });
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to add field", variant: "destructive" }),
  });

  const deleteFieldMutation = useMutation({
    mutationFn: async (fieldId: number) => {
      const res = await fetch(`/api/contracts/fields/${fieldId}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error("Failed to delete field");
      return res.json().catch(() => ({}));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/contracts/${contractId}/fields`] }),
    onError: (e: any) => toast({ title: e?.message || "Failed to delete field", variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <Layout>
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      </Layout>
    );
  }

  if (!contract) {
    return (
      <Layout>
        <div className="text-center py-12">
          <AlertCircle className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-muted-foreground">Contract not found</p>
        </div>
      </Layout>
    );
  }

  const progress = signers.length > 0 ? Math.round((signers.filter((s: any) => s.status === "signed").length / signers.length) * 100) : 0;

  return (
    <Layout>
      <div className="p-4 md:p-8 space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <h1 className="text-2xl md:text-4xl font-display font-bold text-foreground" data-testid="page-title">
                {contract.title || `Contract #${contract.id}`}
              </h1>
              <Badge className={`${STATUS_COLORS[contract.status] || "bg-gray-500"} text-white capitalize`}>{contract.status}</Badge>
              {contract.expiresAt && new Date(contract.expiresAt).getTime() < Date.now() && !["executed", "voided", "declined"].includes(String(contract.status)) && (
                <Badge variant="destructive">Offer expired {new Date(contract.expiresAt).toLocaleDateString()}</Badge>
              )}
            </div>
            <p className="text-muted-foreground">Contract #{contract.id} • {contract.contractType || "Contract"}</p>
          </div>
          <div className="flex items-center gap-2">
            {contract.status === "draft" || contract.status === "ready_to_send" ? (
              <Button size="sm" onClick={() => setSendOpen(true)} data-testid="button-send">
                <Send className="w-4 h-4 mr-2" /> Send for Signature
              </Button>
            ) : null}
            {["signed", "sent", "viewed", "partially_signed"].includes(contract.status) ? (
              <Button size="sm" onClick={() => executeMutation.mutate()} data-testid="button-execute">
                <CheckCircle className="w-4 h-4 mr-2" /> Execute
              </Button>
            ) : null}
            {contract.status !== "executed" && contract.status !== "voided" ? (
              <Button size="sm" variant="outline" onClick={() => setVoidOpen(true)} data-testid="button-void">
                Void
              </Button>
            ) : null}
            {["sent", "viewed", "partially_signed", "signed", "executed"].includes(contract.status) ? (
              <Button size="sm" variant="secondary" onClick={() => fileInputRef.current?.click()} data-testid="button-upload-signed">
                <Paperclip className="w-4 h-4 mr-2" /> Upload Signed Copy
              </Button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <Tabs defaultValue="overview" className="space-y-4">
              <TabsList>
                <TabsTrigger value="overview" data-testid="tab-overview">Overview</TabsTrigger>
                <TabsTrigger value="signers" data-testid="tab-signers">Signers</TabsTrigger>
                <TabsTrigger value="fields" data-testid="tab-fields">Fields</TabsTrigger>
                <TabsTrigger value="timeline" data-testid="tab-timeline">Timeline</TabsTrigger>
                <TabsTrigger value="related" data-testid="tab-related">Related</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Terms</CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <span className="text-muted-foreground">Purchase Price</span>
                      <div className="font-medium">${parseFloat(contract.purchasePrice || contract.amount || "0").toLocaleString()}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Earnest Money</span>
                      <div className="font-medium">${parseFloat(contract.earnestMoney || "0").toLocaleString()}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Closing Date</span>
                      <div className="font-medium">{contract.executedAt ? new Date(contract.executedAt).toLocaleDateString() : "—"}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Inspection Deadline</span>
                      <div className="font-medium">{contract.inspectionDeadline ? new Date(contract.inspectionDeadline).toLocaleDateString() : "—"}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Created</span>
                      <div className="font-medium">{contract.createdAt ? new Date(contract.createdAt).toLocaleString() : "—"}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Sent At</span>
                      <div className="font-medium">{contract.sentAt ? new Date(contract.sentAt).toLocaleString() : "—"}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Signed At</span>
                      <div className="font-medium">{contract.signedAt ? new Date(contract.signedAt).toLocaleString() : "—"}</div>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Executed At</span>
                      <div className="font-medium">{contract.executedAt ? new Date(contract.executedAt).toLocaleString() : "—"}</div>
                    </div>
                    {contract.documentHash && (
                      <div className="col-span-2">
                        <span className="text-muted-foreground">Document SHA-256 (as presented)</span>
                        <div className="font-mono text-xs break-all">{contract.documentHash}</div>
                      </div>
                    )}
                    {contract.sealedPdfHash && (
                      <div className="col-span-2">
                        <span className="text-muted-foreground">Sealed PDF SHA-256</span>
                        <div className="font-mono text-xs break-all">{contract.sealedPdfHash}</div>
                      </div>
                    )}
                    {contract.expiresAt && (
                      <div>
                        <span className="text-muted-foreground">Expires At</span>
                        <div className={"font-medium " + (new Date(contract.expiresAt).getTime() < Date.now() && !["executed", "voided", "declined"].includes(String(contract.status)) ? "text-destructive" : "")}>
                          {new Date(contract.expiresAt).toLocaleString()}
                          {new Date(contract.expiresAt).getTime() < Date.now() && !["executed", "voided", "declined"].includes(String(contract.status)) ? " (expired)" : ""}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {contract.notes && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Notes</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm whitespace-pre-wrap">{contract.notes}</p>
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              <TabsContent value="signers" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Signer Progress</CardTitle>
                    <CardDescription>{signers.length} signer(s) • {progress}% complete</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-3">
                      {signers.map((signer: any) => (
                        <div key={signer.id} className="flex items-center justify-between p-3 border border-border rounded-lg">
                          <div className="flex items-center gap-3">
                            <div className={`p-2 rounded-full ${STATUS_COLORS[signer.status] || "bg-gray-500"}`}>
                              <Users className="w-4 h-4 text-white" />
                            </div>
                            <div>
                              <div className="font-medium">{signer.name}</div>
                              <div className="text-sm text-muted-foreground">
                                {signer.email} • {signer.role}
                                {typeof signer.signingOrder === "number" ? ` • order ${signer.signingOrder}` : ""}
                                {signer.hasAccessCode ? " • access code" : ""}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="capitalize">{String(signer.status).replace(/_/g, " ")}</Badge>
                            {!["signed", "approved", "declined", "cc", "waiting", "voided"].includes(String(signer.status)) && (
                              <>
                                <Button
                                  variant="outline" size="sm"
                                  onClick={() => resendMutation.mutate(signer)}
                                  disabled={resendMutation.isPending}
                                >
                                  <Send className="w-3 h-3 mr-1" /> Resend
                                </Button>
                                <Button
                                  variant="outline" size="sm"
                                  onClick={() => lifecycleMutation.mutate({ path: `/api/contracts/${contractId}/remind`, body: { signerId: signer.id }, label: "Reminder" })}
                                  disabled={lifecycleMutation.isPending}
                                >
                                  Remind
                                </Button>
                              </>
                            )}
                            {!["signed", "approved", "cc", "voided"].includes(String(signer.status)) && (
                              <Button
                                variant="outline" size="sm"
                                onClick={() => {
                                  const email = window.prompt(`Correct email for ${signer.name} (old link dies, fresh link is emailed):`, signer.email || "");
                                  if (email && email.trim()) {
                                    lifecycleMutation.mutate({
                                      path: `/api/contracts/${contractId}/signers/${signer.id}/correct`,
                                      body: { email: email.trim() }, label: "Correct recipient",
                                    });
                                  }
                                }}
                                disabled={lifecycleMutation.isPending}
                              >
                                Correct
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="grid gap-3 pt-4 border-t mt-4">
                      <div className="text-sm font-medium">Add recipient</div>
                      <div className="grid grid-cols-2 gap-2">
                        <Input value={signerName} onChange={(e) => setSignerName(e.target.value)} placeholder="Name" aria-label="Recipient name" />
                        <Input value={signerEmail} onChange={(e) => setSignerEmail(e.target.value)} placeholder="email@example.com" aria-label="Recipient email" />
                        <select
                          className="border rounded-md h-10 px-2 bg-background" value={newSignerRole}
                          onChange={(e) => setNewSignerRole(e.target.value)} aria-label="Recipient role"
                        >
                          <option value="signer">Signer</option>
                          <option value="approver">Approver</option>
                          <option value="cc">CC (receives copy)</option>
                          <option value="viewer">Viewer</option>
                        </select>
                        <Input value={newSignerOrder} onChange={(e) => setNewSignerOrder(e.target.value)} placeholder="Signing order" aria-label="Signing order" inputMode="numeric" />
                        <Input value={newSignerAccessCode} onChange={(e) => setNewSignerAccessCode(e.target.value)} placeholder="Access code (optional, share separately)" aria-label="Access code" />
                        <Button
                          onClick={() => addSignerMutation.mutate()}
                          disabled={!signerName.trim() || !signerEmail.trim() || addSignerMutation.isPending}
                        >
                          Add recipient
                        </Button>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          variant="outline" size="sm"
                          onClick={() => lifecycleMutation.mutate({ path: `/api/contracts/${contractId}/remind`, label: "Remind all" })}
                          disabled={lifecycleMutation.isPending}
                        >
                          Remind all pending
                        </Button>
                        <Button
                          variant="outline" size="sm"
                          onClick={() => lifecycleMutation.mutate({ path: `/api/contracts/${contractId}/extend-expiry`, body: { expiresInDays: 30 }, label: "Extend expiry" })}
                          disabled={lifecycleMutation.isPending}
                        >
                          Extend expiry 30 days
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="fields" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Field placement</CardTitle>
                    <CardDescription>
                      Click the page to position a field, choose its type and signer, then place it.
                      Coordinates are stored as page fractions and stamped on the signed PDF.
                      Anchor tokens like {"{{SIG_seller}}"} in the document text also work without placement.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div
                      className="relative border rounded-md bg-white mx-auto cursor-crosshair"
                      style={{ width: "100%", maxWidth: 420, aspectRatio: "612 / 792" }}
                      role="button" tabIndex={0}
                      aria-label="Page preview. Click to set field position."
                      onClick={(e) => {
                        const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
                        setFieldPos({
                          x: Math.min(0.65, Math.max(0, (e.clientX - rect.left) / rect.width)),
                          y: Math.min(0.93, Math.max(0, (e.clientY - rect.top) / rect.height)),
                        });
                      }}
                    >
                      {fields.filter((f: any) => f.fieldType && f.fieldType !== "merge" && Number(f.page || 1) === (parseInt(fieldPage, 10) || 1)).map((f: any) => (
                        <div
                          key={f.id}
                          className="absolute border border-blue-500 bg-blue-100/60 text-[10px] text-blue-900 px-1 overflow-hidden"
                          style={{
                            left: `${Number(f.x || 0) * 100}%`, top: `${Number(f.y || 0) * 100}%`,
                            width: `${Number(f.width || 0.3) * 100}%`, height: `${Number(f.height || 0.05) * 100}%`,
                          }}
                        >
                          {f.fieldType}{f.fieldLabel ? `: ${f.fieldLabel}` : ""}
                        </div>
                      ))}
                      <div
                        className="absolute border-2 border-dashed border-green-600 bg-green-100/50 text-[10px] text-green-900 px-1"
                        style={{
                          left: `${fieldPos.x * 100}%`, top: `${fieldPos.y * 100}%`,
                          width: fieldType === "checkbox" ? "8%" : "30%", height: "5%",
                        }}
                      >
                        new {fieldType}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        className="border rounded-md h-10 px-2 bg-background" value={fieldType}
                        onChange={(e) => setFieldType(e.target.value)} aria-label="Field type"
                      >
                        <option value="signature">Signature</option>
                        <option value="initials">Initials</option>
                        <option value="date">Date</option>
                        <option value="text">Text</option>
                        <option value="checkbox">Checkbox</option>
                      </select>
                      <select
                        className="border rounded-md h-10 px-2 bg-background" value={fieldSignerId}
                        onChange={(e) => setFieldSignerId(e.target.value)} aria-label="Field signer"
                      >
                        <option value="">Any signer</option>
                        {signers.map((sg: any) => (
                          <option key={sg.id} value={sg.id}>{sg.name} ({sg.role})</option>
                        ))}
                      </select>
                      <Input value={fieldPage} onChange={(e) => setFieldPage(e.target.value)} placeholder="Page" aria-label="Field page" inputMode="numeric" />
                      <Input value={fieldLabel} onChange={(e) => setFieldLabel(e.target.value)} placeholder="Label (optional)" aria-label="Field label" />
                    </div>
                    <Button onClick={() => addFieldMutation.mutate()} disabled={addFieldMutation.isPending}>
                      Place field on page {fieldPage || 1}
                    </Button>
                    <div className="space-y-2">
                      {fields.filter((f: any) => f.fieldType && f.fieldType !== "merge").map((f: any) => (
                        <div key={f.id} className="flex items-center justify-between p-2 border rounded-md text-sm">
                          <span>
                            {f.fieldType} • page {f.page || 1} • ({Number(f.x || 0).toFixed(2)}, {Number(f.y || 0).toFixed(2)})
                            {f.fieldLabel ? ` • ${f.fieldLabel}` : ""}
                            {f.fieldValue ? ` • value: ${f.fieldValue}` : ""}
                          </span>
                          <Button variant="ghost" size="sm" onClick={() => deleteFieldMutation.mutate(f.id)}>
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      ))}
                      {fields.filter((f: any) => f.fieldType && f.fieldType !== "merge").length === 0 && (
                        <p className="text-sm text-muted-foreground">No placed fields yet. The signer still signs at the end of the document.</p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="timeline" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Activity Timeline</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <div className="space-y-4">
                      {events.map((event: any) => (
                        <div key={event.id} className="flex gap-3">
                          <div className="mt-1">
                            <History className="w-4 h-4 text-muted-foreground" />
                          </div>
                          <div>
                            <div className="text-sm font-medium capitalize">{event.eventType.replace(/_/g, " ")}</div>
                            <div className="text-xs text-muted-foreground">{new Date(event.createdAt).toLocaleString()}</div>
                            {event.actorType === "user" && <div className="text-xs text-muted-foreground">By user #{event.actorUserId}</div>}
                          </div>
                        </div>
                      ))}
                      {events.length === 0 && (
                        <div className="text-center text-muted-foreground py-8">No events yet</div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="related" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Related Records</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div><span className="text-muted-foreground">Property:</span> #{contract.propertyId}</div>
                    {contract.leadId && <div><span className="text-muted-foreground">Lead:</span> #{contract.leadId}</div>}
                    {contract.buyerId && <div><span className="text-muted-foreground">Buyer:</span> #{contract.buyerId}</div>}
                    {contract.sellerContactId && <div><span className="text-muted-foreground">Seller Contact:</span> #{contract.sellerContactId}</div>}
                    {contract.generatedDocumentId && <div><span className="text-muted-foreground">Generated Document:</span> #{contract.generatedDocumentId}</div>}
                    {contract.executedDocumentId && <div><span className="text-muted-foreground">Executed Document:</span> #{contract.executedDocumentId}</div>}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Quick Actions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                <Button variant="outline" className="w-full justify-start" size="sm" onClick={() => setSendOpen(true)} disabled={contract.status !== "draft" && contract.status !== "ready_to_send"}>
                  <Send className="w-4 h-4 mr-2" /> Send for Signature
                </Button>
                <Button variant="outline" className="w-full justify-start" size="sm" disabled={!["signed", "sent", "viewed", "partially_signed"].includes(contract.status)} onClick={() => executeMutation.mutate()}>
                  <CheckCircle className="w-4 h-4 mr-2" /> Execute Contract
                </Button>
                <Button variant="outline" className="w-full justify-start" size="sm" onClick={() => fileInputRef.current?.click()} disabled={!["sent", "viewed", "partially_signed", "signed", "executed"].includes(contract.status)}>
                  <Paperclip className="w-4 h-4 mr-2" /> Upload Signed Copy
                </Button>
                <Button variant="outline" className="w-full justify-start" size="sm" onClick={() => setVoidOpen(true)} disabled={contract.status === "executed" || contract.status === "voided"}>
                  <AlertCircle className="w-4 h-4 mr-2" /> Void Contract
                </Button>
                <Button variant="outline" className="w-full justify-start text-destructive hover:text-destructive" size="sm" onClick={() => setDeleteOpen(true)} disabled={contract.status === "executed"}>
                  <Trash2 className="w-4 h-4 mr-2" /> Delete Contract
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Status</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center gap-2">
                  <div className={`w-3 h-3 rounded-full ${STATUS_COLORS[contract.status] || "bg-gray-500"}`} />
                  <span className="font-medium capitalize">{contract.status}</span>
                </div>
                <div className="mt-2 text-sm text-muted-foreground">
                  Created: {new Date(contract.createdAt).toLocaleDateString()}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,image/*"
          className="hidden"
          data-testid="input-upload-signed"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadMutation.mutate(f);
            e.target.value = "";
          }}
        />

        <Dialog open={sendOpen} onOpenChange={setSendOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Send for Signature</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="text-sm text-muted-foreground">{contract.title}</div>
              <div className="grid gap-2">
                <Label>Signer name</Label>
                <Input value={signerName} onChange={(e) => setSignerName(e.target.value)} placeholder="Seller name" />
              </div>
              <div className="grid gap-2">
                <Label>Signing order</Label>
                <select
                  className="border rounded-md h-10 px-2 bg-background" value={signingMode}
                  onChange={(e) => setSigningMode(e.target.value)} aria-label="Signing order mode"
                >
                  <option value="parallel">Parallel — everyone at once</option>
                  <option value="serial">Serial — in signing order, one group at a time</option>
                </select>
              </div>
              <div className="grid gap-2">
                <Label>Signer email</Label>
                <Input value={signerEmail} onChange={(e) => setSignerEmail(e.target.value)} placeholder="seller@email.com" />
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => sendMutation.mutate()} disabled={!signerName.trim() || !signerEmail.trim() || sendMutation.isPending}>
                {sendMutation.isPending ? "Sending..." : "Send"}
              </Button>
              <Button variant="outline" onClick={() => setSendOpen(false)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete Contract</DialogTitle>
            </DialogHeader>
            <div className="text-sm text-muted-foreground">
              Delete this contract permanently? This cannot be undone. Executed
              contracts cannot be deleted — void them instead.
            </div>
            <DialogFooter>
              <Button variant="destructive" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>
                {deleteMutation.isPending ? "Deleting..." : "Delete Contract"}
              </Button>
              <Button variant="outline" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Void Contract</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div className="text-sm text-muted-foreground">This action cannot be undone.</div>
              <div className="grid gap-2">
                <Label>Reason</Label>
                <Textarea value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Reason for voiding..." />
              </div>
            </div>
            <DialogFooter>
              <Button variant="destructive" onClick={() => voidMutation.mutate()} disabled={voidMutation.isPending}>
                {voidMutation.isPending ? "Voiding..." : "Void Contract"}
              </Button>
              <Button variant="outline" onClick={() => setVoidOpen(false)}>Cancel</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}

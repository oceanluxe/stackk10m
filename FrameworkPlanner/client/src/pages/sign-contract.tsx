import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRoute } from "wouter";

/**
 * Public signing page, no account required. Two backends, one UI:
 * - kind="envelope": /sign/:token        -> /api/sign/envelopes/:token (Store B)
 * - kind="signer":   /sign/signer/:token -> /api/sign/signers/:token   (Store A, Slice 1)
 */
export default function SignContractPage({ kind = "envelope" }: { kind?: "envelope" | "signer" }) {
  const { toast } = useToast();
  const [, envelopeParams] = useRoute("/sign/:token");
  const [, signerParams] = useRoute("/sign/signer/:token");
  const token = String((kind === "signer" ? signerParams : envelopeParams)?.token || "");
  const apiBase = kind === "signer" ? "/api/sign/signers" : "/api/sign/envelopes";

  const { data, error, isLoading, refetch } = useQuery<any>({
    queryKey: [apiBase, token],
    enabled: !!token,
    queryFn: async () => {
      const res = await fetch(`${apiBase}/${token}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || "Not found");
      return json;
    },
    retry: false,
  });

  useEffect(() => {
    if (!token) return;
    fetch(`${apiBase}/${token}/viewed`, { method: "POST" }).catch(() => {});
  }, [apiBase, token]);

  const party = kind === "signer" ? data?.signer : data?.envelope;
  const document = data?.document;
  const status = String(party?.status || "");
  const canSign = !!status && status !== "signed" && status !== "declined";

  const [signatureType, setSignatureType] = useState<"typed" | "drawn">("typed");
  const [signatureText, setSignatureText] = useState("");
  const [legalName, setLegalName] = useState("");
  const [consent, setConsent] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const name = String(party?.name || party?.signerName || "");
    if (name) {
      setLegalName((v) => v || name);
      setSignatureText((v) => v || name);
    }
  }, [party?.name, party?.signerName]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111";
  }, [signatureType, status]);

  const clearCanvas = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
  };

  const getCanvasBase64 = () => {
    const c = canvasRef.current;
    if (!c) return "";
    const dataUrl = c.toDataURL("image/png");
    return dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
  };

  // Canvas backing store is 900x220 but CSS width is fluid — scale pointer
  // coordinates into canvas pixels or the signature lands offset/shrunk.
  const canvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return { x: 0, y: 0 };
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    };
  };

  const signMutation = useMutation({
    mutationFn: async () => {
      const payload: any = { signatureType, consent, legalName: legalName.trim() || undefined };
      if (signatureType === "typed") payload.signatureText = signatureText;
      if (signatureType === "drawn") payload.signatureImageBase64 = getCanvasBase64();
      const res = await fetch(`${apiBase}/${token}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || "Sign failed");
      return json;
    },
    onSuccess: async () => {
      toast({ title: "Signed", description: "A copy has been stored. You can download it below." });
      await refetch();
    },
    onError: (e: any) => toast({ title: e?.message || "Sign failed", variant: "destructive" }),
  });

  const declineMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${apiBase}/${token}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: declineReason.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || "Decline failed");
      return json;
    },
    onSuccess: async () => {
      toast({ title: "Declined", description: "The sender has been notified." });
      await refetch();
    },
    onError: (e: any) => toast({ title: e?.message || "Decline failed", variant: "destructive" }),
  });

  const signerLabel = useMemo(() => {
    const name = String(party?.name || party?.signerName || "");
    const email = String(party?.email || party?.signerEmail || "");
    if (name && email) return `${name} <${email}>`;
    return name || email || "";
  }, [party?.email, party?.name, party?.signerEmail, party?.signerName]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
        <p className="text-sm text-muted-foreground">Loading document…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
        <Card className="w-full max-w-3xl">
          <CardHeader>
            <CardTitle>Signing link unavailable</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-sm">{(error as any)?.message || "Not found"}</p>
            <p className="text-sm text-muted-foreground">
              This link may have expired or been replaced by a newer one. Ask the sender to
              resend the signing request and use the most recent link.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
      <div className="w-full max-w-3xl space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>{String(document?.title || "Document")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-sm text-muted-foreground">
              Status: <span className="text-foreground capitalize">{status.replace(/_/g, " ") || "—"}</span>
              {signerLabel ? <span className="ml-2">Signer: <span className="text-foreground">{signerLabel}</span></span> : null}
              {party?.expiresAt && canSign ? (
                <span className="ml-2">Expires: <span className="text-foreground">{new Date(party.expiresAt).toLocaleDateString()}</span></span>
              ) : null}
            </div>
            <Textarea value={String(document?.content || "")} readOnly className="min-h-[260px]" aria-label="Document contents" />
            {status === "signed" && (
              <div className="flex gap-2">
                <Button asChild>
                  <a href={`${apiBase}/${token}/pdf`} target="_blank" rel="noreferrer">
                    View signed PDF
                  </a>
                </Button>
              </div>
            )}
            {status === "declined" && (
              <p className="text-sm text-muted-foreground">You declined this signing request. The sender has been notified.</p>
            )}
          </CardContent>
        </Card>

        {canSign && (
          <Card>
            <CardHeader>
              <CardTitle>Sign</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-2">
                <Label htmlFor="legal-name">Your full legal name</Label>
                <Input
                  id="legal-name"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="Your full legal name"
                  autoComplete="name"
                />
              </div>
              <div className="grid gap-2">
                <Label>Signature type</Label>
                <Select value={signatureType} onValueChange={(v) => setSignatureType(v as any)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="typed">Typed</SelectItem>
                    <SelectItem value="drawn">Drawn</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {signatureType === "typed" ? (
                <div className="grid gap-2">
                  <Label htmlFor="signature-text">Type your signature</Label>
                  <Input
                    id="signature-text"
                    value={signatureText}
                    onChange={(e) => setSignatureText(e.target.value)}
                    placeholder="Your full name"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <Label>Draw your signature</Label>
                  <div className="border rounded-md overflow-hidden bg-white">
                    <canvas
                      ref={canvasRef}
                      width={900}
                      height={220}
                      className="w-full h-[140px] touch-none"
                      aria-label="Signature drawing area"
                      onPointerDown={(e) => {
                        const c = canvasRef.current;
                        const ctx = c?.getContext("2d");
                        if (!c || !ctx) return;
                        drawing.current = true;
                        const p = canvasPoint(e);
                        ctx.beginPath();
                        ctx.moveTo(p.x, p.y);
                      }}
                      onPointerMove={(e) => {
                        if (!drawing.current) return;
                        const c = canvasRef.current;
                        const ctx = c?.getContext("2d");
                        if (!c || !ctx) return;
                        const p = canvasPoint(e);
                        ctx.lineTo(p.x, p.y);
                        ctx.stroke();
                      }}
                      onPointerUp={() => {
                        drawing.current = false;
                      }}
                      onPointerLeave={() => {
                        drawing.current = false;
                      }}
                    />
                  </div>
                  <Button variant="secondary" onClick={clearCanvas}>
                    Clear
                  </Button>
                </div>
              )}

              <div className="flex items-start gap-2">
                <Checkbox
                  id="esign-consent"
                  checked={consent}
                  onCheckedChange={(v) => setConsent(v === true)}
                  className="mt-0.5"
                />
                <Label htmlFor="esign-consent" className="text-sm font-normal leading-snug cursor-pointer">
                  {String(data?.consentText || "I agree to sign this document electronically.")}
                </Label>
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => signMutation.mutate()}
                  disabled={!consent || !legalName.trim() || signMutation.isPending}
                >
                  {signMutation.isPending ? "Signing…" : "Sign"}
                </Button>
              </div>

              <div className="grid gap-2 pt-2 border-t">
                <Label htmlFor="decline-reason">Decline (optional reason)</Label>
                <Input
                  id="decline-reason"
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  placeholder="Reason for declining (optional)"
                />
                <div>
                  <Button
                    variant="destructive"
                    onClick={() => declineMutation.mutate()}
                    disabled={declineMutation.isPending}
                  >
                    Decline
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

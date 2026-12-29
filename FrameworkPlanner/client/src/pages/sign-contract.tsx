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
 * - kind="signer":   /sign/signer/:token -> /api/sign/signers/:token   (Store A)
 *
 * Slices 5+7: English/Spanish UI (?lang=es or toggle), access-code gate,
 * per-signer field prompts (text/checkbox/initials/date), approver mode,
 * serial-order waiting state, and an accessibility pass (landmarks, labels,
 * aria-live status, keyboard-operable typed signature as the canvas
 * alternative). Spanish consent wording comes from the server and needs
 * attorney review before it is marketed (gap doc §6).
 */
const STRINGS = {
  en: {
    loading: "Loading document…",
    unavailable: "Signing link unavailable",
    unavailableHelp: "This link may have expired or been replaced by a newer one. Ask the sender to resend the signing request and use the most recent link.",
    status: "Status",
    signer: "Signer",
    expires: "Expires",
    documentContents: "Document contents",
    viewSignedPdf: "View signed PDF",
    declinedNote: "You declined this signing request. The sender has been notified.",
    voidedNote: "This signing request has been voided by the sender.",
    waitingNote: "You are next in the signing order after an earlier signer. We will email you when it is your turn — this link will work then.",
    accessTitle: "Access code required",
    accessHelp: "The sender protected this document with an access code and shared it with you separately. Enter it to view the document.",
    accessLabel: "Access code",
    accessButton: "Unlock document",
    accessWrong: "Incorrect access code. Check the code the sender shared with you.",
    sign: "Sign",
    approve: "Approve",
    approveNote: "You are an approver on this document. Approving records your name, consent, and this session; you are not signing as a party.",
    legalName: "Your full legal name",
    signatureType: "Signature type",
    typed: "Typed",
    drawn: "Drawn",
    typeSignature: "Type your signature",
    drawSignature: "Draw your signature",
    drawHelp: "Draw with your finger or mouse, or switch to Typed to sign with the keyboard.",
    clear: "Clear",
    initials: "Your initials",
    fieldsTitle: "Fields for you to complete",
    required: "required",
    signing: "Signing…",
    approving: "Approving…",
    signedToast: "Signed",
    approvedToast: "Approved",
    signedHelp: "A copy has been stored and emailed to all parties. You can download it below.",
    signFailed: "Sign failed",
    decline: "Decline",
    declineReason: "Decline (optional reason)",
    declinePlaceholder: "Reason for declining (optional)",
    declinedToast: "Declined",
    declinedHelp: "The sender has been notified.",
    language: "Español",
  },
  es: {
    loading: "Cargando documento…",
    unavailable: "Enlace de firma no disponible",
    unavailableHelp: "Este enlace puede haber vencido o haber sido reemplazado por uno más reciente. Pida al remitente que reenvíe la solicitud y use el enlace más reciente.",
    status: "Estado",
    signer: "Firmante",
    expires: "Vence",
    documentContents: "Contenido del documento",
    viewSignedPdf: "Ver PDF firmado",
    declinedNote: "Usted rechazó esta solicitud de firma. El remitente ha sido notificado.",
    voidedNote: "El remitente anuló esta solicitud de firma.",
    waitingNote: "Usted sigue en el orden de firma después de un firmante anterior. Le enviaremos un correo cuando sea su turno; este enlace funcionará entonces.",
    accessTitle: "Código de acceso requerido",
    accessHelp: "El remitente protegió este documento con un código de acceso y se lo compartió por separado. Ingréselo para ver el documento.",
    accessLabel: "Código de acceso",
    accessButton: "Desbloquear documento",
    accessWrong: "Código de acceso incorrecto. Verifique el código que le compartió el remitente.",
    sign: "Firmar",
    approve: "Aprobar",
    approveNote: "Usted es aprobador en este documento. Al aprobar se registra su nombre, su consentimiento y esta sesión; no firma como parte del contrato.",
    legalName: "Su nombre legal completo",
    signatureType: "Tipo de firma",
    typed: "Escrita",
    drawn: "Dibujada",
    typeSignature: "Escriba su firma",
    drawSignature: "Dibuje su firma",
    drawHelp: "Dibuje con el dedo o el ratón, o cambie a Escrita para firmar con el teclado.",
    clear: "Borrar",
    initials: "Sus iniciales",
    fieldsTitle: "Campos que debe completar",
    required: "obligatorio",
    signing: "Firmando…",
    approving: "Aprobando…",
    signedToast: "Firmado",
    approvedToast: "Aprobado",
    signedHelp: "Se guardó una copia y se envió por correo a todas las partes. Puede descargarla abajo.",
    signFailed: "No se pudo firmar",
    decline: "Rechazar",
    declineReason: "Rechazar (motivo opcional)",
    declinePlaceholder: "Motivo del rechazo (opcional)",
    declinedToast: "Rechazado",
    declinedHelp: "El remitente ha sido notificado.",
    language: "English",
  },
} as const;

type Lang = keyof typeof STRINGS;

export default function SignContractPage({ kind = "envelope" }: { kind?: "envelope" | "signer" }) {
  const { toast } = useToast();
  const [, envelopeParams] = useRoute("/sign/:token");
  const [, signerParams] = useRoute("/sign/signer/:token");
  const token = String((kind === "signer" ? signerParams : envelopeParams)?.token || "");
  const apiBase = kind === "signer" ? "/api/sign/signers" : "/api/sign/envelopes";
  const [lang, setLang] = useState<Lang>(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("lang") === "es"
      ? "es" : "en");
  const t = STRINGS[lang];
  const [accessCode, setAccessCode] = useState("");
  const [accessCodeInput, setAccessCodeInput] = useState("");
  const [accessError, setAccessError] = useState("");

  const { data, error, isLoading, refetch } = useQuery<any>({
    queryKey: [apiBase, token, lang, accessCode],
    enabled: !!token,
    queryFn: async () => {
      const res = await fetch(`${apiBase}/${token}?lang=${lang}`, {
        credentials: "include",
        headers: accessCode ? { "x-esign-access-code": accessCode } : {},
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err: any = new Error((json as any).message || "Not found");
        err.code = (json as any).code;
        err.requiresAccessCode = (json as any).requiresAccessCode;
        throw err;
      }
      return json;
    },
    retry: false,
  });

  const needsAccessCode = !!(error as any)?.requiresAccessCode;
  const viewedSent = useRef(false);
  useEffect(() => {
    if (!token || !data || viewedSent.current) return;
    viewedSent.current = true;
    fetch(`${apiBase}/${token}/viewed`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(accessCode ? { "x-esign-access-code": accessCode } : {}),
      },
      body: JSON.stringify({ accessCode: accessCode || undefined }),
    }).catch(() => {});
  }, [apiBase, token, data, accessCode]);

  const party = kind === "signer" ? data?.signer : data?.envelope;
  const document = data?.document;
  const status = String(party?.status || "");
  const role = String(party?.role || "signer");
  const isApprover = role === "approver";
  const waiting = !!party?.waitingOnEarlierSigner;
  const canSign = !!status && !["signed", "approved", "declined", "voided", "cc"].includes(status) && !waiting;
  const fields: any[] = Array.isArray(data?.fields) ? data.fields : [];
  const promptFields = fields.filter((f) => f.fieldType === "text" || f.fieldType === "checkbox");

  const [signatureType, setSignatureType] = useState<"typed" | "drawn">("typed");
  const [signatureText, setSignatureText] = useState("");
  const [legalName, setLegalName] = useState("");
  const [initials, setInitials] = useState("");
  const [consent, setConsent] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [fieldValues, setFieldValues] = useState<Record<string, string | boolean>>({});
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const name = String(party?.name || party?.signerName || "");
    if (name) {
      setLegalName((v) => v || name);
      setSignatureText((v) => v || name);
      setInitials((v) => v || name.split(/\s+/).map((w) => w[0]).join("").slice(0, 4).toUpperCase());
    }
  }, [party?.name, party?.signerName]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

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

  const canvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return { x: 0, y: 0 };
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    };
  };

  const missingFields = promptFields.filter((f) => {
    if (!f.required) return false;
    const v = fieldValues[f.fieldKey];
    return f.fieldType === "checkbox" ? v !== true : !String(v ?? "").trim();
  });

  const signMutation = useMutation({
    mutationFn: async () => {
      const payload: any = {
        signatureType, consent, language: lang,
        legalName: legalName.trim() || undefined,
        initials: initials.trim() || undefined,
        accessCode: accessCode || undefined,
        fieldValues,
      };
      if (signatureType === "typed") payload.signatureText = signatureText;
      if (signatureType === "drawn") payload.signatureImageBase64 = getCanvasBase64();
      const res = await fetch(`${apiBase}/${token}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || t.signFailed);
      return json;
    },
    onSuccess: async () => {
      toast({ title: isApprover ? t.approvedToast : t.signedToast, description: t.signedHelp });
      await refetch();
    },
    onError: (e: any) => toast({ title: e?.message || t.signFailed, variant: "destructive" }),
  });

  const declineMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`${apiBase}/${token}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: declineReason.trim() || undefined, accessCode: accessCode || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as any).message || t.signFailed);
      return json;
    },
    onSuccess: async () => {
      toast({ title: t.declinedToast, description: t.declinedHelp });
      await refetch();
    },
    onError: (e: any) => toast({ title: e?.message || t.signFailed, variant: "destructive" }),
  });

  const signerLabel = useMemo(() => {
    const name = String(party?.name || party?.signerName || "");
    const email = String(party?.email || party?.signerEmail || "");
    if (name && email) return `${name} <${email}>`;
    return name || email || "";
  }, [party?.email, party?.name, party?.signerEmail, party?.signerName]);

  const langToggle = (
    <div className="flex justify-end">
      <Button
        type="button" variant="ghost" size="sm"
        onClick={() => setLang(lang === "en" ? "es" : "en")}
        aria-label={lang === "en" ? "Cambiar a español" : "Switch to English"}
      >
        {t.language}
      </Button>
    </div>
  );

  if (isLoading) {
    return (
      <main className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
        <p className="text-sm text-muted-foreground" role="status">{t.loading}</p>
      </main>
    );
  }

  if (needsAccessCode && !data) {
    return (
      <main className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
        <div className="w-full max-w-md space-y-2">
          {langToggle}
          <Card>
            <CardHeader><CardTitle>{t.accessTitle}</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">{t.accessHelp}</p>
              <div className="grid gap-2">
                <Label htmlFor="access-code">{t.accessLabel}</Label>
                <Input
                  id="access-code" value={accessCodeInput} autoComplete="one-time-code"
                  onChange={(e) => setAccessCodeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && accessCodeInput.trim()) {
                      setAccessError("");
                      setAccessCode(accessCodeInput.trim());
                    }
                  }}
                  aria-describedby={accessError ? "access-error" : undefined}
                />
              </div>
              {(accessError || (error as any)?.code === "ACCESS_CODE_INVALID") && (
                <p id="access-error" role="alert" className="text-sm text-destructive">{t.accessWrong}</p>
              )}
              <Button
                onClick={() => { setAccessError(""); setAccessCode(accessCodeInput.trim()); }}
                disabled={!accessCodeInput.trim()}
              >
                {t.accessButton}
              </Button>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
        <div className="w-full max-w-3xl space-y-2">
          {langToggle}
          <Card>
            <CardHeader><CardTitle>{t.unavailable}</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <p className="text-sm" role="alert">{(error as any)?.message || "Not found"}</p>
              <p className="text-sm text-muted-foreground">{t.unavailableHelp}</p>
            </CardContent>
          </Card>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground p-4 flex items-start justify-center">
      <div className="w-full max-w-3xl space-y-4">
        {langToggle}
        <Card>
          <CardHeader>
            <CardTitle>{String(document?.title || "Document")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-sm text-muted-foreground" aria-live="polite">
              {t.status}: <span className="text-foreground capitalize">{status.replace(/_/g, " ") || "—"}</span>
              {signerLabel ? <span className="ml-2">{t.signer}: <span className="text-foreground">{signerLabel}</span></span> : null}
              {party?.expiresAt && canSign ? (
                <span className="ml-2">{t.expires}: <span className="text-foreground">{new Date(party.expiresAt).toLocaleDateString(lang === "es" ? "es" : "en-US")}</span></span>
              ) : null}
            </div>
            <Textarea value={String(document?.content || "")} readOnly className="min-h-[260px]" aria-label={t.documentContents} />
            {(status === "signed" || status === "approved") && (
              <div className="flex gap-2">
                <Button asChild>
                  <a href={`${apiBase}/${token}/pdf`} target="_blank" rel="noreferrer">{t.viewSignedPdf}</a>
                </Button>
              </div>
            )}
            {status === "declined" && <p className="text-sm text-muted-foreground">{t.declinedNote}</p>}
            {status === "voided" && <p className="text-sm text-muted-foreground">{t.voidedNote}</p>}
            {waiting && <p className="text-sm text-muted-foreground" role="status">{t.waitingNote}</p>}
          </CardContent>
        </Card>

        {canSign && (
          <Card>
            <CardHeader>
              <CardTitle>{isApprover ? t.approve : t.sign}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {isApprover && <p className="text-sm text-muted-foreground">{t.approveNote}</p>}
              <div className="grid gap-2">
                <Label htmlFor="legal-name">{t.legalName}</Label>
                <Input
                  id="legal-name" value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder={t.legalName} autoComplete="name" required
                />
              </div>
              {!isApprover && (
                <>
                  <div className="grid gap-2">
                    <Label htmlFor="signature-type">{t.signatureType}</Label>
                    <Select value={signatureType} onValueChange={(v) => setSignatureType(v as any)}>
                      <SelectTrigger id="signature-type"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="typed">{t.typed}</SelectItem>
                        <SelectItem value="drawn">{t.drawn}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {signatureType === "typed" ? (
                    <div className="grid gap-2">
                      <Label htmlFor="signature-text">{t.typeSignature}</Label>
                      <Input
                        id="signature-text" value={signatureText}
                        onChange={(e) => setSignatureText(e.target.value)}
                        placeholder={t.legalName} autoComplete="name"
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="signature-canvas">{t.drawSignature}</Label>
                      <p className="text-sm text-muted-foreground">{t.drawHelp}</p>
                      <div className="border rounded-md overflow-hidden bg-white">
                        <canvas
                          id="signature-canvas" ref={canvasRef} width={900} height={220}
                          className="w-full h-[140px] touch-none" role="img"
                          aria-label={t.drawSignature}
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
                            const ctx = canvasRef.current?.getContext("2d");
                            if (!ctx) return;
                            const p = canvasPoint(e);
                            ctx.lineTo(p.x, p.y);
                            ctx.stroke();
                          }}
                          onPointerUp={() => { drawing.current = false; }}
                          onPointerLeave={() => { drawing.current = false; }}
                        />
                      </div>
                      <Button type="button" variant="secondary" onClick={clearCanvas}>{t.clear}</Button>
                    </div>
                  )}
                  <div className="grid gap-2 max-w-[160px]">
                    <Label htmlFor="initials">{t.initials}</Label>
                    <Input
                      id="initials" value={initials} maxLength={20}
                      onChange={(e) => setInitials(e.target.value.toUpperCase())}
                    />
                  </div>
                </>
              )}

              {promptFields.length > 0 && (
                <fieldset className="space-y-3 border rounded-md p-3">
                  <legend className="text-sm font-medium px-1">{t.fieldsTitle}</legend>
                  {promptFields.map((f) => {
                    const label = `${f.fieldLabel && !String(f.fieldLabel).startsWith("{{") ? f.fieldLabel : f.fieldKey}${f.required ? ` (${t.required})` : ""}`;
                    if (f.fieldType === "checkbox") {
                      return (
                        <div key={f.fieldKey} className="flex items-start gap-2">
                          <Checkbox
                            id={`field-${f.fieldKey}`}
                            checked={fieldValues[f.fieldKey] === true}
                            onCheckedChange={(v) => setFieldValues((prev) => ({ ...prev, [f.fieldKey]: v === true }))}
                            className="mt-0.5"
                          />
                          <Label htmlFor={`field-${f.fieldKey}`} className="text-sm font-normal leading-snug cursor-pointer">
                            {label}
                          </Label>
                        </div>
                      );
                    }
                    return (
                      <div key={f.fieldKey} className="grid gap-2">
                        <Label htmlFor={`field-${f.fieldKey}`}>{label}</Label>
                        <Input
                          id={`field-${f.fieldKey}`}
                          value={String(fieldValues[f.fieldKey] ?? "")}
                          onChange={(e) => setFieldValues((prev) => ({ ...prev, [f.fieldKey]: e.target.value }))}
                          required={!!f.required}
                        />
                      </div>
                    );
                  })}
                </fieldset>
              )}

              <div className="flex items-start gap-2">
                <Checkbox
                  id="esign-consent" checked={consent}
                  onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5"
                />
                <Label htmlFor="esign-consent" className="text-sm font-normal leading-snug cursor-pointer">
                  {String(data?.consentText || "")}
                </Label>
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => signMutation.mutate()}
                  disabled={!consent || !legalName.trim() || missingFields.length > 0 || signMutation.isPending}
                >
                  {signMutation.isPending
                    ? (isApprover ? t.approving : t.signing)
                    : (isApprover ? t.approve : t.sign)}
                </Button>
              </div>

              <div className="grid gap-2 pt-2 border-t">
                <Label htmlFor="decline-reason">{t.declineReason}</Label>
                <Input
                  id="decline-reason" value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  placeholder={t.declinePlaceholder}
                />
                <div>
                  <Button
                    type="button" variant="destructive"
                    onClick={() => declineMutation.mutate()}
                    disabled={declineMutation.isPending}
                  >
                    {t.decline}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}

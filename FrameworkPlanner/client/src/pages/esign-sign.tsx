/**
 * Public signer page for the self-built e-sign module (v2).
 * Route: /esign/:token — token-gated, NO session auth.
 *
 * Ceremony: review document -> e-consent -> signature capture (draw / type /
 * upload) -> intent confirmation (type full legal name) -> submit -> success +
 * Certificate of Completion view.
 */
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRoute } from "wouter";
import { ESIGN_SIGN_STRINGS, normalizeEsignLang, type EsignLang } from "@shared/esign-sign-i18n";

type Phase = "review" | "consent" | "capture" | "intent" | "done";

export default function EsignSignPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/esign/:token");
  const token = String(params?.token || "");

  const [phase, setPhase] = useState<Phase>("review");
  const [consented, setConsented] = useState(false);
  const [sigMode, setSigMode] = useState<"drawn" | "typed" | "uploaded">("drawn");
  const [typedName, setTypedName] = useState("");
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
  const [legalName, setLegalName] = useState("");
  const [certificate, setCertificate] = useState<any>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [showDecline, setShowDecline] = useState(false);
  const [ctx, setCtx] = useState<any>(null);
  // EN/ES toggle (?lang=es preselects Spanish). The chosen language is
  // sent with sign/decline and recorded server-side with the consent.
  const [lang, setLang] = useState<EsignLang>(() =>
    normalizeEsignLang(new URLSearchParams(window.location.search).get("lang")));
  const t = ESIGN_SIGN_STRINGS[lang];
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const hasDrawn = useRef(false);

  useEffect(() => {
    // Fetch once: the response carries consentTexts in BOTH languages, so
    // toggling EN/ES never refetches (a consumed single-use token must not
    // be re-presented after signing just to change language).
    if (!token || ctx) return;
    (async () => {
      try {
        const res = await fetch(`/api/esign/sign/${token}?lang=${lang}`);
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || ESIGN_SIGN_STRINGS[lang].linkNotFound);
        setCtx(json);
      } catch (e: any) {
        setLoadError(e?.message || ESIGN_SIGN_STRINGS[lang].failedToLoad);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    if (!token) return;
    fetch(`/api/esign/sign/${token}/viewed`, { method: "POST" }).catch(() => {});
  }, [token]);

  const envelope = ctx?.envelope;
  const signer = ctx?.signer;
  const document = ctx?.document;

  const signerDone = useMemo(() => ["signed", "declined"].includes(String(signer?.status || "")), [signer?.status]);
  const envelopeDone = useMemo(() => ["completed", "voided", "expired"].includes(String(envelope?.status || "")), [envelope?.status]);

  useEffect(() => {
    if (signerDone || envelopeDone) setPhase("done");
  }, [signerDone, envelopeDone]);

  // canvas setup
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx2 = c.getContext("2d");
    if (!ctx2) return;
    ctx2.lineWidth = 2.4;
    ctx2.lineCap = "round";
    ctx2.lineJoin = "round";
    ctx2.strokeStyle = "#1a1a2e";
  }, [phase]);

  const toCanvasCoords = (e: React.PointerEvent) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * c.width, y: ((e.clientY - rect.top) / rect.height) * c.height };
  };

  const clearCanvas = () => {
    const c = canvasRef.current;
    const ctx2 = c?.getContext("2d");
    if (c && ctx2) ctx2.clearRect(0, 0, c.width, c.height);
    hasDrawn.current = false;
  };

  const getCanvasDataUrl = () => {
    const c = canvasRef.current;
    if (!c || !hasDrawn.current) return null;
    return c.toDataURL("image/png");
  };

  const onFileUpload = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g)$/i.test(file.type)) {
      toast({ title: t.uploadTypeError, variant: "destructive" });
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      toast({ title: t.uploadSizeError, variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setUploadDataUrl(String(reader.result));
    reader.readAsDataURL(file);
  };

  const signaturePayload = (): { signatureType: string; signatureText?: string; signatureImageBase64?: string } | null => {
    if (sigMode === "typed") {
      const t = typedName.trim();
      if (!t) return null;
      return { signatureType: "typed", signatureText: t };
    }
    if (sigMode === "drawn") {
      const url = getCanvasDataUrl();
      if (!url) return null;
      return { signatureType: "drawn", signatureImageBase64: url };
    }
    if (!uploadDataUrl) return null;
    return { signatureType: "uploaded", signatureImageBase64: uploadDataUrl };
  };

  const submitSignature = async () => {
    const payload = signaturePayload();
    if (!payload) {
      toast({ title: t.captureFirst, variant: "destructive" });
      return;
    }
    if (!legalName.trim()) {
      toast({ title: t.legalNameRequired, variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/esign/sign/${token}/sign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, legalName: legalName.trim(), consent: true, language: lang, consentLanguage: lang }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || t.signingFailed);
      setCertificate(json.certificate || null);
      setPhase("done");
      toast({ title: t.documentSigned });
    } catch (e: any) {
      toast({ title: e?.message || t.signingFailed, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const submitDecline = async () => {
    try {
      const res = await fetch(`/api/esign/sign/${token}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: declineReason, language: lang }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || t.declineFailed);
      setPhase("done");
    } catch (e: any) {
      toast({ title: e?.message || t.declineFailed, variant: "destructive" });
    }
  };

  const loadCertificate = async () => {
    try {
      const res = await fetch(`/api/esign/sign/${token}/certificate`);
      const json = await res.json().catch(() => ({}));
      if (res.ok) setCertificate(json);
    } catch {}
  };

  useEffect(() => {
    if (phase === "done" && !certificate) loadCertificate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const langToggle = (
    <Button
      type="button" variant="ghost" size="sm" data-testid="esign-lang-toggle"
      className="text-amber-400 hover:text-amber-300"
      aria-label={lang === "en" ? "Cambiar a español" : "Switch to English"}
      onClick={() => setLang(lang === "en" ? "es" : "en")}
    >
      {t.languageToggle}
    </Button>
  );

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-950 text-neutral-100 p-6">
        <Card className="max-w-md w-full bg-neutral-900 border-neutral-800">
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <CardTitle className="text-amber-400">{t.linkUnavailable}</CardTitle>
              {langToggle}
            </div>
            <CardDescription className="text-neutral-400">{loadError}</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-neutral-400">
            {t.linkUnavailableHelp}
          </CardContent>
        </Card>
      </div>
    );
  }
  if (!ctx) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-950 text-neutral-100">
        <div className="flex items-center gap-3">
          <p className="text-neutral-400 animate-pulse">{t.loading}</p>
          {langToggle}
        </div>
      </div>
    );
  }

  const stepLabel = t.steps[phase];
  const consentText = ctx.consentTexts?.[lang] || ctx.consentText;

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="border-b border-neutral-800">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <p className="text-xs tracking-[0.25em] text-amber-400 font-semibold">OCEAN LUXE</p>
            <h1 className="text-lg font-serif">{String(document?.title || t.document)}</h1>
          </div>
          <div className="flex items-center gap-2">
            {langToggle}
            <span className="text-xs text-neutral-400 border border-neutral-700 rounded-full px-3 py-1">{stepLabel}</span>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        {phase === "review" && (
          <Card className="bg-neutral-900 border-neutral-800">
            <CardHeader>
              <CardTitle className="text-neutral-100">{t.reviewTitle}</CardTitle>
              <CardDescription className="text-neutral-400">
                {t.signingAs} <span className="text-neutral-200 font-medium">{signer?.name}</span>
                {signer?.email ? ` <${signer.email}>` : ""} · {t.expires}{" "}
                {envelope?.expiresAt ? new Date(envelope.expiresAt).toLocaleString(lang === "es" ? "es" : "en-US") : "—"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="bg-white text-neutral-900 rounded-md p-6 max-h-[55vh] overflow-y-auto prose prose-sm max-w-none"
                dangerouslySetInnerHTML={{ __html: String(document?.content || "") }} />
              <div className="flex gap-2">
                <Button className="bg-amber-400 text-black hover:bg-amber-300" onClick={() => setPhase("consent")}>
                  {t.continue}
                </Button>
                <Button variant="ghost" className="text-neutral-400" onClick={() => setShowDecline(true)}>
                  {t.declineToSign}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {phase === "consent" && (
          <Card className="bg-neutral-900 border-neutral-800">
            <CardHeader>
              <CardTitle className="text-neutral-100">{t.consentTitle}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-neutral-300 leading-relaxed">{consentText}</p>
              <label className="flex items-start gap-3 text-sm text-neutral-300 cursor-pointer">
                <Checkbox checked={consented} onCheckedChange={(v) => setConsented(Boolean(v))} className="mt-0.5" />
                <span>{t.consentAgree}</span>
              </label>
              <div className="flex gap-2">
                <Button variant="ghost" className="text-neutral-400" onClick={() => setPhase("review")}>{t.back}</Button>
                <Button className="bg-amber-400 text-black hover:bg-amber-300" disabled={!consented} onClick={() => setPhase("capture")}>
                  {t.agreeContinue}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {phase === "capture" && (
          <Card className="bg-neutral-900 border-neutral-800">
            <CardHeader>
              <CardTitle className="text-neutral-100">{t.captureTitle}</CardTitle>
              <CardDescription className="text-neutral-400">{t.captureHelp}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Tabs value={sigMode} onValueChange={(v) => setSigMode(v as any)}>
                <TabsList className="bg-neutral-800">
                  <TabsTrigger value="drawn">{t.draw}</TabsTrigger>
                  <TabsTrigger value="typed">{t.type}</TabsTrigger>
                  <TabsTrigger value="uploaded">{t.upload}</TabsTrigger>
                </TabsList>
                <TabsContent value="drawn" className="space-y-2">
                  <div className="border border-neutral-700 rounded-md overflow-hidden bg-white">
                    <canvas
                      ref={canvasRef}
                      width={900}
                      height={220}
                      className="w-full h-[150px] touch-none cursor-crosshair"
                      onPointerDown={(e) => {
                        (e.target as HTMLElement).setPointerCapture(e.pointerId);
                        drawing.current = true;
                        hasDrawn.current = true;
                        const ctx2 = canvasRef.current?.getContext("2d");
                        const p = toCanvasCoords(e);
                        ctx2?.beginPath();
                        ctx2?.moveTo(p.x, p.y);
                      }}
                      onPointerMove={(e) => {
                        if (!drawing.current) return;
                        const ctx2 = canvasRef.current?.getContext("2d");
                        const p = toCanvasCoords(e);
                        ctx2?.lineTo(p.x, p.y);
                        ctx2?.stroke();
                      }}
                      onPointerUp={() => { drawing.current = false; }}
                      onPointerCancel={() => { drawing.current = false; }}
                    />
                  </div>
                  <Button variant="secondary" size="sm" onClick={clearCanvas}>{t.clear}</Button>
                </TabsContent>
                <TabsContent value="typed" className="space-y-2">
                  <Label className="text-neutral-300">{t.typeFullName}</Label>
                  <Input
                    value={typedName}
                    onChange={(e) => setTypedName(e.target.value)}
                    placeholder={t.typePlaceholder}
                    className="bg-neutral-800 border-neutral-700 text-2xl font-serif italic"
                  />
                </TabsContent>
                <TabsContent value="uploaded" className="space-y-2">
                  <Label className="text-neutral-300">{t.uploadLabel}</Label>
                  <Input
                    type="file"
                    accept="image/png,image/jpeg"
                    className="bg-neutral-800 border-neutral-700"
                    onChange={(e) => onFileUpload(e.target.files?.[0])}
                  />
                  {uploadDataUrl && (
                    <img src={uploadDataUrl} alt={t.uploadedAlt} className="bg-white rounded-md max-h-28 border border-neutral-700" />
                  )}
                </TabsContent>
              </Tabs>
              <div className="flex gap-2">
                <Button variant="ghost" className="text-neutral-400" onClick={() => setPhase("consent")}>{t.back}</Button>
                <Button
                  className="bg-amber-400 text-black hover:bg-amber-300"
                  disabled={!signaturePayload()}
                  onClick={() => setPhase("intent")}
                >
                  {t.continue}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {phase === "intent" && (
          <Card className="bg-neutral-900 border-neutral-800">
            <CardHeader>
              <CardTitle className="text-neutral-100">{t.intentTitle}</CardTitle>
              <CardDescription className="text-neutral-400">
                {t.intentHelp}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label className="text-neutral-300">{t.legalName}</Label>
                <Input
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder={t.legalNamePlaceholder}
                  className="bg-neutral-800 border-neutral-700"
                />
              </div>
              <div className="flex gap-2">
                <Button variant="ghost" className="text-neutral-400" onClick={() => setPhase("capture")}>{t.back}</Button>
                <Button
                  className="bg-amber-400 text-black hover:bg-amber-300"
                  disabled={!legalName.trim() || submitting}
                  onClick={submitSignature}
                >
                  {submitting ? t.signing : t.signDocument}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {phase === "done" && (
          <Card className="bg-neutral-900 border-neutral-800">
            <CardHeader>
              <CardTitle className="text-amber-400">
                {String(signer?.status) === "declined" ? t.declinedTitle : t.signedTitle}
              </CardTitle>
              <CardDescription className="text-neutral-400">
                {envelope?.status === "completed"
                  ? t.allComplete
                  : t.recorded}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {envelope?.status === "completed" && (
                <Button asChild className="bg-amber-400 text-black hover:bg-amber-300">
                  <a href={`/api/esign/sign/${token}/pdf`} target="_blank" rel="noreferrer">
                    {t.downloadPdf}
                  </a>
                </Button>
              )}
              {certificate && (
                <div className="border border-neutral-700 rounded-md p-4 space-y-2 text-sm">
                  <p className="font-semibold text-neutral-100 tracking-wide">{t.certificate}</p>
                  <dl className="grid grid-cols-[160px_1fr] gap-y-1 text-neutral-300">
                    <dt className="text-neutral-500">{t.certEnvelope}</dt><dd>#{certificate.envelopeId}</dd>
                    <dt className="text-neutral-500">{t.certDocument}</dt><dd>{certificate.title}</dd>
                    <dt className="text-neutral-500">{t.certStatus}</dt><dd>{certificate.status}</dd>
                    <dt className="text-neutral-500">{t.certCompleted}</dt><dd>{certificate.completedAt || "—"}</dd>
                    <dt className="text-neutral-500">Document SHA-256</dt>
                    <dd className="break-all font-mono text-xs">{certificate.documentSha256 || "—"}</dd>
                    <dt className="text-neutral-500">Audit chain head</dt>
                    <dd className="break-all font-mono text-xs">{certificate.auditChainHead || "—"}</dd>
                  </dl>
                  <div className="pt-2">
                    <p className="text-neutral-500 text-xs mb-1">{t.certSigners}</p>
                    {certificate.signers?.map((s: any, i: number) => (
                      <p key={i} className="text-neutral-300 text-xs">
                        {s.name}{s.email ? ` <${s.email}>` : ""} — {s.signatureType || "—"} — {s.signedAt || t.pending}{s.consentLanguage ? ` — ${t.certLanguage}: ${s.consentLanguage}` : ""}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {showDecline && (
          <Card className="bg-neutral-900 border-red-900">
            <CardHeader>
              <CardTitle className="text-red-400">{t.declineToSign}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Label className="text-neutral-300">{t.declineReasonLabel}</Label>
              <Input
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                className="bg-neutral-800 border-neutral-700"
                placeholder={t.declineReasonPlaceholder}
              />
              <div className="flex gap-2">
                <Button variant="ghost" className="text-neutral-400" onClick={() => setShowDecline(false)}>{t.cancel}</Button>
                <Button variant="destructive" onClick={submitDecline}>{t.confirmDecline}</Button>
              </div>
            </CardContent>
          </Card>
        )}
      </main>

      <footer className="max-w-4xl mx-auto px-4 pb-8 text-xs text-neutral-500">
        {t.footer}
      </footer>
    </div>
  );
}

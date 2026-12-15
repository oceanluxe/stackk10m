// Gap 5: tenant tier, white-label branding, and activation checklist
// (including the AI assistant account setup step — state only; this system
// never creates an external account).
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bot, CheckCircle2, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { apiRequest } from "@/lib/queryClient";
import { useTenant } from "@/lib/tenant";
import { ACTIVATION_STEPS, FEATURE_LABELS } from "@shared/tenant";

export function TenantActivation() {
  const tenant = useTenant();
  const qc = useQueryClient();
  const [tier, setTier] = useState(tenant.tier);
  const [productName, setProductName] = useState(tenant.branding.productName);
  const [logoUrl, setLogoUrl] = useState(tenant.branding.logoUrl || "");
  const [primaryColor, setPrimaryColor] = useState(tenant.branding.primaryColor);
  const [supportEmail, setSupportEmail] = useState(tenant.branding.supportEmail || "");
  const [whiteLabel, setWhiteLabel] = useState(tenant.branding.whiteLabel);
  const [aiEmail, setAiEmail] = useState(tenant.activation.aiAssistant.accountEmail || "");

  useEffect(() => {
    setTier(tenant.tier);
    setProductName(tenant.branding.productName);
    setLogoUrl(tenant.branding.logoUrl || "");
    setPrimaryColor(tenant.branding.primaryColor);
    setSupportEmail(tenant.branding.supportEmail || "");
    setWhiteLabel(tenant.branding.whiteLabel);
    setAiEmail(tenant.activation.aiAssistant.accountEmail || "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant.teamId, tenant.source]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["/api/tenant/config"] });
  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PATCH", "/api/tenant/config", {
        tier,
        branding: {
          productName, logoUrl: logoUrl.trim() || null, primaryColor,
          supportEmail: supportEmail.trim() || null, whiteLabel,
        },
      });
      return await res.json();
    },
    onSuccess: async () => { toast.success("Tenant settings saved"); await invalidate(); },
    onError: (e: any) => toast.error(String(e?.message || "Save failed (team admin required)")),
  });
  const stepMutation = useMutation({
    mutationFn: async ({ step, done }: { step: string; done: boolean }) => {
      const res = await apiRequest("POST", `/api/tenant/activation/${step}`, {
        done, ...(step === "ai_assistant" ? { aiAssistantEmail: aiEmail.trim() || null } : {}),
      });
      return await res.json();
    },
    onSuccess: async () => { await invalidate(); },
    onError: (e: any) => toast.error(String(e?.message || "Update failed (team admin required)")),
  });

  const progress = tenant.activationProgress;
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Plan &amp; White Label</CardTitle>
          <CardDescription>
            Internal (Ocean Luxe) is free with full features. External is ${50}/mo with the core subset —
            dialer, RVM, and skip trace are internal-only and hidden/blocked for external tenants.
            Branding renders in the app shell. Source: {tenant.source}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Tier</Label>
              <Select value={tier} onValueChange={(v) => setTier(v as typeof tier)}>
                <SelectTrigger data-testid="tenant-tier"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="internal">Internal — full features, $0</SelectItem>
                  <SelectItem value="external">External — core subset, $50/mo</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Product name</Label>
              <Input value={productName} onChange={(e) => setProductName(e.target.value)} data-testid="tenant-product-name" />
            </div>
            <div className="space-y-2">
              <Label>Logo URL (https or /path, optional)</Label>
              <Input value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} placeholder="/luxe-logo.png" />
            </div>
            <div className="space-y-2">
              <Label>Primary color</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-9 w-12 rounded border" />
                <Input value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="w-32" />
                <span className="text-sm font-semibold" style={{ color: primaryColor }}>{productName || "Preview"}</span>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Support email (optional)</Label>
              <Input value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="support@example.com" />
            </div>
            <div className="flex items-center gap-3 pt-6">
              <Switch checked={whiteLabel} onCheckedChange={setWhiteLabel} id="tenant-white-label" />
              <Label htmlFor="tenant-white-label">White label (customer branding)</Label>
            </div>
          </div>
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} data-testid="button-save-tenant">
            {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}Save tenant settings
          </Button>
          <div className="border-t pt-4">
            <Label className="text-sm font-medium">Features on the {tenant.tier} plan</Label>
            <div className="flex flex-wrap gap-2 mt-2">
              {Object.entries(tenant.features).map(([key, on]) => (
                <Badge key={key} variant={on ? "secondary" : "outline"} className={on ? "" : "text-muted-foreground line-through"}>
                  {FEATURE_LABELS[key] || key}{!on && tenant.internalOnlyFeatures.includes(key) ? " · internal only" : ""}
                </Badge>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Activation checklist
            <Badge variant={progress.complete ? "secondary" : "outline"}>
              {progress.done}/{progress.total}{progress.complete ? " complete" : ""}
            </Badge>
          </CardTitle>
          <CardDescription>
            Activation includes setting up the included AI assistant account with our help.
            This checklist only records state — no external account is created automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {ACTIVATION_STEPS.map((step) => {
            const state = tenant.activation.steps[step.key];
            return (
              <div key={step.key} className="border rounded-md p-3 space-y-2">
                <div className="flex items-start gap-3">
                  <Checkbox
                    checked={Boolean(state?.done)}
                    disabled={stepMutation.isPending}
                    onCheckedChange={(v) => stepMutation.mutate({ step: step.key, done: Boolean(v) })}
                    data-testid={`activation-${step.key}`}
                  />
                  <div className="flex-1">
                    <div className="text-sm font-medium flex items-center gap-2">
                      {step.key === "ai_assistant" && <Bot className="h-4 w-4" />}
                      {step.label}
                      {state?.done && <CheckCircle2 className="h-4 w-4 text-green-600" />}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">{step.hint}</p>
                    {state?.completedAt && (
                      <p className="text-xs text-muted-foreground">Completed {new Date(state.completedAt).toLocaleString()}</p>
                    )}
                  </div>
                </div>
                {step.key === "ai_assistant" && (
                  <div className="ml-7 space-y-1">
                    <Label className="text-xs">AI assistant account email (recorded only)</Label>
                    <Input
                      value={aiEmail} onChange={(e) => setAiEmail(e.target.value)}
                      placeholder="assistant@example.com" className="max-w-sm"
                      data-testid="ai-assistant-email"
                    />
                    <p className="text-xs text-muted-foreground">
                      Status: {tenant.activation.aiAssistant.status.replace("_", " ")}.
                      Check the step above after setup to record it.
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}

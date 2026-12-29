import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  calculatorSpec, runProgramCalculator, type CalculatorOutput,
} from "@shared/program-calculators";

/** Service calculator for the active program's formulaKey (job quote, solar
 *  estimate, repair quote, merchant margin, project quote, referral bonus).
 *  Wholesaling keeps the full underwriting/MAO page. Every output is an
 *  EST; unknown rates stay "No data", never invented. */
export function ProgramCalculator({ formulaKey, programName }: {
  formulaKey: string; programName: string;
}) {
  const spec = calculatorSpec(formulaKey);
  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const init: Record<string, string | boolean> = {};
    for (const f of spec?.fields || []) {
      init[f.key] = f.type === "boolean" ? Boolean(f.defaultValue)
        : f.defaultValue !== undefined ? String(f.defaultValue) : "";
    }
    return init;
  });

  const result = useMemo(() => {
    const inputs: Record<string, unknown> = {};
    for (const f of spec?.fields || []) {
      const v = values[f.key];
      inputs[f.key] = f.type === "boolean" ? Boolean(v)
        : f.type === "select" ? String(v ?? "")
        : v === "" || v === undefined ? undefined : Number(v);
    }
    return runProgramCalculator(formulaKey, inputs);
  }, [formulaKey, spec, values]);

  if (!spec) {
    return (
      <Card><CardContent className="py-8 text-sm text-muted-foreground">
        No calculator formula is defined for {programName} yet — nothing is estimated.
      </CardContent></Card>
    );
  }

  const fmt = (o: CalculatorOutput): string => {
    if (o.text) return o.text;
    if (o.value === null) return "No data";
    if (o.format === "money") return `$${o.value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    if (o.format === "percent") return `${o.value}%`;
    if (o.format === "days") return `${o.value} days`;
    return String(o.value);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="program-calculator">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {spec.label} <Badge variant="secondary">EST</Badge>
          </CardTitle>
          <CardDescription>{spec.description}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {spec.fields.map(f => (
            <div key={f.key} className="grid gap-1">
              <Label htmlFor={`calc-${f.key}`}>{f.label}</Label>
              {f.type === "boolean" ? (
                <input id={`calc-${f.key}`} type="checkbox" className="h-4 w-4"
                  checked={Boolean(values[f.key])}
                  onChange={e => setValues(v => ({ ...v, [f.key]: e.target.checked }))} />
              ) : f.type === "select" ? (
                <select id={`calc-${f.key}`}
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={String(values[f.key] ?? "")}
                  onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))}>
                  {(f.options || []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <Input id={`calc-${f.key}`} type="number" inputMode="decimal" min="0"
                  value={String(values[f.key] ?? "")}
                  onChange={e => setValues(v => ({ ...v, [f.key]: e.target.value }))} />
              )}
              {f.help && <div className="text-xs text-muted-foreground">{f.help}</div>}
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Estimate <Badge variant="secondary">EST — not a quote</Badge>
          </CardTitle>
          <CardDescription>{programName} · formula: {formulaKey}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {result.outputs.map(o => (
            <div key={o.key} className="flex items-baseline justify-between gap-3 border-b pb-2 last:border-0">
              <span className="text-sm text-muted-foreground">{o.label}</span>
              <span className="font-semibold text-right">{fmt(o)}</span>
            </div>
          ))}
          {result.warnings.map(w => (
            <div key={w} className="text-xs text-muted-foreground">{w}</div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

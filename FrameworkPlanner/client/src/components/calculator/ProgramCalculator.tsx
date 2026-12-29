import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  CALCULATOR_INPUTS, computeProgramCalculator,
} from "@shared/program-calculator";

/** Per-program calculator: inputs/outputs come from the program's
 *  formulaKey config; math is shared/program-calculator.ts (same code
 *  the API runs). Assumptions and warnings are always shown — an
 *  estimate never masquerades as a quote. */
export function ProgramCalculator({ formulaKey, title }: { formulaKey: string; title: string }) {
  const defs = CALCULATOR_INPUTS[formulaKey] || CALCULATOR_INPUTS.generic_quote;
  const [inputs, setInputs] = useState<Record<string, unknown>>({});
  const result = useMemo(
    () => computeProgramCalculator(formulaKey, inputs),
    [formulaKey, inputs],
  );
  const fmt = (value: number | null, unit: string) => {
    if (value === null) return "Unknown — see note";
    if (unit === "usd") return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    if (unit === "points") return `${value.toLocaleString()} points`;
    if (unit === "sofid") return `$${value.toLocaleString()} SOFID`;
    if (unit === "kwh") return `${value.toLocaleString()} kWh/mo`;
    return value.toLocaleString();
  };
  return (
    <Card data-testid="program-calculator">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {defs.map(d => (
            <div key={d.key} className="space-y-1">
              <Label htmlFor={`calc-${d.key}`}>{d.label}</Label>
              {d.kind === "select" ? (
                <Select
                  value={String(inputs[d.key] ?? d.options?.[0] ?? "")}
                  onValueChange={v => setInputs({ ...inputs, [d.key]: v })}
                >
                  <SelectTrigger id={`calc-${d.key}`} data-testid={`calc-input-${d.key}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(d.options || []).map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                  </SelectContent>
                </Select>
              ) : d.kind === "boolean" ? (
                <Checkbox
                  id={`calc-${d.key}`}
                  checked={Boolean(inputs[d.key])}
                  onCheckedChange={c => setInputs({ ...inputs, [d.key]: Boolean(c) })}
                  data-testid={`calc-input-${d.key}`}
                />
              ) : (
                <Input
                  id={`calc-${d.key}`}
                  type={d.kind === "number" ? "number" : "text"}
                  placeholder={d.placeholder}
                  value={String(inputs[d.key] ?? "")}
                  onChange={e => setInputs({ ...inputs, [d.key]: e.target.value })}
                  data-testid={`calc-input-${d.key}`}
                />
              )}
              {d.help && <p className="text-xs text-muted-foreground">{d.help}</p>}
            </div>
          ))}
        </div>
        <div className="rounded-md border p-4 space-y-2" data-testid="calc-outputs">
          {result.outputs.map(o => (
            <div key={o.key} className="flex items-baseline justify-between gap-4">
              <span className="text-sm text-muted-foreground">{o.label}</span>
              <span className="font-semibold">{fmt(o.value, o.unit)}</span>
            </div>
          ))}
        </div>
        {result.assumptions.length > 0 && (
          <div className="text-xs text-muted-foreground space-y-1">
            <div className="font-medium">Assumptions</div>
            {result.assumptions.map((a, i) => <p key={i}>• {a}</p>)}
          </div>
        )}
        {result.warnings.length > 0 && (
          <div className="text-xs text-amber-700 dark:text-amber-400 space-y-1">
            {result.warnings.map((w, i) => <p key={i}>⚠ {w}</p>)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

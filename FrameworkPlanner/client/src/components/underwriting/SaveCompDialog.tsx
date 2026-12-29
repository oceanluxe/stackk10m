import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { extractCompFromClipboardText, validateCompEntry } from "@/components/underwriting/comp-text";

export type SaveCompDialogValues = {
  address: string;
  url: string;
  soldPrice: string;
  beds: string;
  baths: string;
  sqft: string;
  soldDate: string;
  yearBuilt: string;
  distanceMi: string;
};

function parseNullableNumber(v: string): number | null {
  const s = String(v || "").trim();
  if (!s) return null;
  const n = parseFloat(s.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * M8 fix: comps are now saved through this dialog with explicit, user-editable
 * fields (price/beds/baths/sqft) prefilled from the clipboard when possible.
 * The old "C" hotkey saved the subject page itself as a $0 junk comp.
 */
export function SaveCompDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultAddress: string;
  defaultUrl: string;
  /** Prefilled numeric fields (e.g. from reader-mode extraction). Clipboard fills any that stay empty. */
  defaultFields?: { soldPrice?: string; beds?: string; baths?: string; sqft?: string };
  onSave: (comp: {
    address?: string;
    url?: string;
    soldPrice?: number | null;
    beds?: number | null;
    baths?: number | null;
    sqft?: number | null;
    soldDate?: string | null;
    yearBuilt?: number | null;
    distanceMi?: number | null;
    status?: "sold" | "active" | "pending" | null;
    listPrice?: number | null;
    domDays?: number | null;
  }) => void;
}) {
  const [values, setValues] = useState<SaveCompDialogValues>(() => ({
    address: props.defaultAddress,
    url: props.defaultUrl,
    soldPrice: props.defaultFields?.soldPrice || "",
    beds: props.defaultFields?.beds || "",
    baths: props.defaultFields?.baths || "",
    sqft: props.defaultFields?.sqft || "",
    soldDate: "",
    yearBuilt: "",
    distanceMi: "",
  }));
  const [clipboardTried, setClipboardTried] = useState(false);

  // Reset to the latest defaults every time the dialog opens, so extracted
  // comp values from the Research Lab actually appear.
  useEffect(() => {
    if (!props.open) return;
    setValues({
      address: props.defaultAddress,
      url: props.defaultUrl,
      soldPrice: props.defaultFields?.soldPrice || "",
      beds: props.defaultFields?.beds || "",
      baths: props.defaultFields?.baths || "",
      sqft: props.defaultFields?.sqft || "",
      soldDate: "",
      yearBuilt: "",
      distanceMi: "",
    });
    setClipboardTried(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  useEffect(() => {
    if (!props.open) {
      setClipboardTried(false);
      return;
    }
    if (clipboardTried) return;
    setClipboardTried(true);
    let cancelled = false;
    (async () => {
      let clip = "";
      try {
        clip = await navigator.clipboard.readText();
      } catch {
        // clipboard unavailable/denied — fields stay empty for manual entry
      }
      if (cancelled || !clip) return;
      const extracted = extractCompFromClipboardText(clip);
      setValues((v) => ({
        ...v,
        soldPrice: v.soldPrice || (extracted.soldPrice != null ? String(extracted.soldPrice) : ""),
        beds: v.beds || (extracted.beds != null ? String(extracted.beds) : ""),
        baths: v.baths || (extracted.baths != null ? String(extracted.baths) : ""),
        sqft: v.sqft || (extracted.sqft != null ? String(extracted.sqft) : ""),
        soldDate: v.soldDate || (extracted.soldDate ?? ""),
        yearBuilt: v.yearBuilt || (extracted.yearBuilt != null ? String(extracted.yearBuilt) : ""),
        distanceMi: v.distanceMi || (extracted.distanceMi != null ? String(extracted.distanceMi) : ""),
        address: v.address || (extracted.address ?? ""),
      }));
    })();
    return () => {
      cancelled = true;
    };
  }, [props.open, clipboardTried]);

  const set = (patch: Partial<SaveCompDialogValues>) => setValues((v) => ({ ...v, ...patch }));

  const validation = validateCompEntry({
    address: values.address.trim(),
    soldPrice: parseNullableNumber(values.soldPrice),
    sqft: parseNullableNumber(values.sqft),
    beds: parseNullableNumber(values.beds),
    baths: parseNullableNumber(values.baths),
    soldDate: values.soldDate.trim() || null,
    yearBuilt: parseNullableNumber(values.yearBuilt),
    distanceMi: parseNullableNumber(values.distanceMi),
  });

  const submit = () => {
    props.onSave({
      address: values.address.trim(),
      url: values.url.trim(),
      soldPrice: parseNullableNumber(values.soldPrice),
      beds: parseNullableNumber(values.beds),
      baths: parseNullableNumber(values.baths),
      sqft: parseNullableNumber(values.sqft),
      soldDate: values.soldDate.trim() || null,
      yearBuilt: parseNullableNumber(values.yearBuilt),
      distanceMi: parseNullableNumber(values.distanceMi),
    });
    props.onOpenChange(false);
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle>Save comp</DialogTitle>
          <DialogDescription>
            Prefilled from your clipboard when possible — review before saving.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 space-y-1">
            <Label htmlFor="comp-address">Address</Label>
            <Input
              id="comp-address"
              value={values.address}
              onChange={(e) => set({ address: e.target.value })}
              placeholder="Comp address"
            />
          </div>
          <div className="col-span-2 space-y-1">
            <Label htmlFor="comp-url">URL</Label>
            <Input
              id="comp-url"
              value={values.url}
              onChange={(e) => set({ url: e.target.value })}
              placeholder="https://…"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-price">Sold price ($)</Label>
            <Input
              id="comp-price"
              inputMode="decimal"
              value={values.soldPrice}
              onChange={(e) => set({ soldPrice: e.target.value })}
              placeholder="e.g. 215000"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-sqft">Sqft</Label>
            <Input
              id="comp-sqft"
              inputMode="decimal"
              value={values.sqft}
              onChange={(e) => set({ sqft: e.target.value })}
              placeholder="e.g. 1450"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-beds">Beds</Label>
            <Input
              id="comp-beds"
              inputMode="decimal"
              value={values.beds}
              onChange={(e) => set({ beds: e.target.value })}
              placeholder="e.g. 3"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-baths">Baths</Label>
            <Input
              id="comp-baths"
              inputMode="decimal"
              value={values.baths}
              onChange={(e) => set({ baths: e.target.value })}
              placeholder="e.g. 2"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-sold-date">Sold date</Label>
            <Input id="comp-sold-date" type="date" value={values.soldDate} onChange={(e) => set({ soldDate: e.target.value })} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-year">Year built</Label>
            <Input id="comp-year" inputMode="numeric" value={values.yearBuilt} onChange={(e) => set({ yearBuilt: e.target.value })} placeholder="e.g. 1962" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="comp-distance">Distance (mi)</Label>
            <Input id="comp-distance" inputMode="decimal" value={values.distanceMi} onChange={(e) => set({ distanceMi: e.target.value })} placeholder="e.g. 0.4" />
          </div>
        </div>
        {validation.errors.length || validation.warnings.length ? (
          <div className="text-xs space-y-1">
            {validation.errors.map((e) => <div key={e} className="text-destructive">{e}</div>)}
            {validation.warnings.map((w) => <div key={w} className="text-muted-foreground">{w} (lowers ARV confidence)</div>)}
          </div>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => props.onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={validation.errors.length > 0}>Save comp</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

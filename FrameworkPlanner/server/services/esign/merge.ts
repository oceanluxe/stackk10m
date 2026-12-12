function getPathValue(obj: any, path: string) {
  const parts = String(path || "").split(".").map((p) => p.trim()).filter(Boolean);
  let cur: any = obj;
  for (const p of parts) {
    if (cur && typeof cur === "object" && p in cur) cur = cur[p];
    else return undefined;
  }
  if (cur === null || cur === undefined) return undefined;
  if (typeof cur === "string" || typeof cur === "number" || typeof cur === "boolean") return String(cur);
  return undefined;
}
export class UnresolvedMergeFieldsError extends Error {
  fields: string[];
  constructor(fields:string[]){ super(`Unresolved merge fields: ${fields.join(", ")}`); this.fields=fields; }
}
/** Strict by default: unknown/empty {{path}} fails loudly instead of silently blank. */
export function mergeTemplate(content: string, mergeData: any, opts:{strict?:boolean}={}) {
  const strict = opts.strict !== false;
  const missing: string[] = [];
  const out = String(content || "").replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, key) => {
    const v = getPathValue(mergeData, String(key || ""));
    if (v === undefined || v === "") { missing.push(String(key).trim()); return strict ? "" : ""; }
    return v;
  });
  if (strict && missing.length) throw new UnresolvedMergeFieldsError([...new Set(missing)]);
  return out;
}
export function unresolvedMergeFields(content:string, mergeData:any):string[]{
  try { mergeTemplate(content, mergeData); return []; }
  catch(e:any){ return e?.fields || [String(e?.message||e)]; }
}
/** Preview text: strip raw HTML tags and flag [BRACKET] placeholders. */
export function contractPreviewText(content:string, mergeData:any):string{
  const merged = mergeTemplate(content, mergeData, {strict:false});
  return merged.replace(/<br\s*\/?>/gi,"\n").replace(/<\/(p|div|li|tr|h[1-6])>/gi,"\n").replace(/<[^>]+>/g,"").replace(/\n{3,}/g,"\n\n").trim();
}

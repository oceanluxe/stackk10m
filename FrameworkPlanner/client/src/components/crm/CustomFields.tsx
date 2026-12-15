import type { CustomFieldDef, CustomFieldEntity } from "@shared/programs";

/** Renders admin-defined custom fields for a record (detail/form).
 *  Values live in the record's customFields JSONB; unknown = no data. */
export function CustomFields({ defs, entity, values, onChange }: {
  defs: CustomFieldDef[]; entity: CustomFieldEntity;
  values?: Record<string, unknown> | null;
  onChange?: (next: Record<string, unknown>) => void;
}) {
  const mine = (defs || []).filter(d => d.entity === entity && d.showInDetail !== false);
  if (!mine.length) return null;
  const v = values || {};
  return (
    <div data-testid="custom-fields" style={{ display: "grid", gap: 8 }}>
      {mine.map(d => (
        <label key={d.key} style={{ display: "block", fontSize: 13 }}>
          {d.label}{d.required ? " *" : ""}
          {onChange ? (
            d.type === "boolean" ? (
              <input type="checkbox" checked={Boolean(v[d.key])}
                onChange={e => onChange({ ...v, [d.key]: e.target.checked })} />
            ) : d.type === "select" ? (
              <select value={String(v[d.key] ?? "")} style={{ display: "block", width: "100%" }}
                onChange={e => onChange({ ...v, [d.key]: e.target.value })}>
                <option value="">—</option>
                {(d.options || []).map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input type={d.type === "date" ? "date" : d.type === "email" ? "email"
                  : (d.type === "number" || d.type === "money") ? "number" : "text"}
                value={String(v[d.key] ?? "")} style={{ display: "block", width: "100%" }}
                onChange={e => onChange({ ...v, [d.key]: e.target.value })} />
            )
          ) : (
            <span style={{ display: "block" }}>
              {v[d.key] === undefined || v[d.key] === null || v[d.key] === "" ? "No data" : String(v[d.key])}
            </span>
          )}
        </label>
      ))}
    </div>
  );
}

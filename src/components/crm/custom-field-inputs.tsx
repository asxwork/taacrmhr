import { Field } from "@/components/ui";

/** One of the company's own lead fields, as it reaches the form (only fields this person may see). */
export type CustomInput = { id: string; label: string; kind: string; opts: string[]; hint: string | null; required: boolean; section: string; value: unknown; editable: boolean };

/** The form inputs for a section's custom fields. Read-only ones show their value; the server ignores them anyway. */
export function CustomFieldInputs({ fields }: { fields: CustomInput[] }) {
  return (
    <>
      {fields.map((f) => {
        const v = f.value;
        const name = `cf_${f.id}`;
        const label = <>{f.label}{f.required && f.editable && <span className="text-red-600"> *</span>}{!f.editable && <span className="ml-1.5 text-[10px] font-normal uppercase tracking-wide text-muted">view only</span>}</>;
        const common = { name, disabled: !f.editable, className: "input disabled:bg-canvas/60 disabled:text-muted" };
        let input: React.ReactNode;
        if (f.kind === "textarea") input = <textarea {...common} rows={2} defaultValue={String(v ?? "")} className={`${common.className} resize-y`} />;
        else if (f.kind === "select") input = <select {...common} defaultValue={String(v ?? "")}><option value="">—</option>{f.opts.map((o) => <option key={o}>{o}</option>)}</select>;
        else if (f.kind === "multiselect") {
          const picked = Array.isArray(v) ? v.map(String) : [];
          input = <div className="flex flex-wrap gap-1.5">{f.opts.map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-sm has-[:checked]:border-navy-900/40 has-[:checked]:bg-navy-900/[0.05]">
              <input type="checkbox" name={name} value={o} defaultChecked={picked.includes(o)} disabled={!f.editable} className="accent-navy-900" /> {o}
            </label>
          ))}</div>;
        } else if (f.kind === "checkbox") input = <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} defaultChecked={v === true} disabled={!f.editable} className="size-4 accent-navy-900" /> Yes</label>;
        else input = <input {...common} type={f.kind === "date" ? "date" : f.kind === "url" ? "url" : f.kind === "phone" ? "tel" : "text"} inputMode={f.kind === "number" || f.kind === "money" ? "decimal" : undefined} defaultValue={String(v ?? "")} placeholder={f.kind === "money" ? "e.g. 2500000" : f.kind === "url" ? "https://…" : undefined} />;
        // Tick boxes sit in a plain block (a <label> around several boxes would tick the first one on a click).
        if (f.kind === "multiselect" || f.kind === "checkbox") return (
          <div key={f.id} className="space-y-1.5">
            <span className="text-[13px] font-medium text-ink/85">{label}</span>
            {f.editable && <input type="hidden" name={`cf_present_${f.id}`} value="1" />}
            {input}
            {f.hint && <span className="block text-xs text-muted">{f.hint}</span>}
          </div>
        );
        return (
          <Field key={f.id} label={label} hint={f.hint ?? undefined}>
            {f.editable && <input type="hidden" name={`cf_present_${f.id}`} value="1" />}
            {input}
          </Field>
        );
      })}
    </>
  );
}

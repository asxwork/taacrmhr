import Link from "@/components/link";
import { ArrowDown, ArrowUp, Eye, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { LEAD_FIELD_KINDS, LEAD_FIELD_SECTIONS, leadFields, type LeadFieldDef } from "@/lib/lead-fields";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Drawer, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteLeadField, moveLeadField, saveLeadField } from "./actions";

export const metadata = { title: "Lead fields" };
const kindLabel = (k: string) => LEAD_FIELD_KINDS.find(([v]) => v === k)?.[1] ?? k;
const sectionLabel = (k: string) => LEAD_FIELD_SECTIONS.find(([v]) => v === k)?.[1] ?? k;

/** Settings → CRM → Lead fields: the company's own fields on every lead, and which roles see or change each one. */
export default async function LeadFieldsPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const user = await requirePermission("settings.company");
  const sp = await searchParams;
  const canEdit = can(user, "settings.company", "edit");
  const [fields, roles] = await Promise.all([leadFields(true), db.role.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const who = (list: string[], all: string) => (list.length ? list.map((r) => roleName.get(r) ?? "deleted role").join(", ") : all);
  const editing = sp.edit === "new" ? null : fields.find((f) => f.id === sp.edit);

  return (
    <>
      <PageHeader eyebrow="CRM settings" title="Lead fields" description="Add your own fields to every lead (nationality, unit size wanted, payment plan…). Choose where each shows on the lead, whether it's required, and which roles can see or change it. Super Admins always see everything."
        actions={canEdit && <LinkButton href="/settings/crm/lead-fields?edit=new" scroll={false}><Plus className="size-4" /> Add field</LinkButton>} />
      <Card className="overflow-hidden">
        {fields.length === 0 ? <EmptyState title="No lead fields yet" description="Add one, e.g. “Nationality” (dropdown) or “Expected possession” (date). It appears on every lead's page and form." /> : (
          <table className="w-full text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="w-16 px-4 py-2.5" /><th className="px-4 py-2.5">Field</th><th className="px-4 py-2.5">Shows in</th><th className="px-4 py-2.5">Who sees it</th><th className="px-4 py-2.5">Who can change it</th><th className="px-4 py-2.5" /></tr></thead>
            <tbody className="divide-y divide-line">
              {fields.map((f, i) => (
                <tr key={f.id} className={cn("align-top", !f.active && "opacity-50")}>
                  <td className="px-2 py-3">
                    {canEdit && <div className="flex flex-col items-center">
                      <form action={moveLeadField}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="dir" value="up" /><button disabled={i === 0} className="rounded p-0.5 text-muted hover:bg-canvas disabled:opacity-20" aria-label="Move up"><ArrowUp className="size-3.5" /></button></form>
                      <form action={moveLeadField}><input type="hidden" name="id" value={f.id} /><input type="hidden" name="dir" value="down" /><button disabled={i === fields.length - 1} className="rounded p-0.5 text-muted hover:bg-canvas disabled:opacity-20" aria-label="Move down"><ArrowDown className="size-3.5" /></button></form>
                    </div>}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{f.label} {f.required && <span className="text-red-600">*</span>}</p>
                    <p className="text-xs text-muted">{kindLabel(f.kind)}{f.opts.length ? ` · ${f.opts.slice(0, 5).join(", ")}${f.opts.length > 5 ? "…" : ""}` : ""}</p>
                    <div className="mt-1 flex gap-1">{!f.active && <Badge>Off</Badge>}{f.showInList && <Badge tone="navy">On the leads list</Badge>}</div>
                  </td>
                  <td className="px-4 py-3 text-muted">{sectionLabel(f.section)}</td>
                  <td className="px-4 py-3"><span className="inline-flex items-start gap-1.5"><Eye className="mt-0.5 size-3.5 shrink-0 text-muted" />{who(f.view, "Everyone who sees the lead")}</span></td>
                  <td className="px-4 py-3"><span className="inline-flex items-start gap-1.5"><Lock className="mt-0.5 size-3.5 shrink-0 text-muted" />{who(f.edit, "Everyone who can edit the lead")}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {canEdit && <>
                      <Link href={`/settings/crm/lead-fields?edit=${f.id}`} scroll={false} className="inline-flex rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink" aria-label={`Edit ${f.label}`}><Pencil className="size-4" /></Link>
                      <form action={deleteLeadField} className="inline"><input type="hidden" name="id" value={f.id} /><ConfirmButton message={`Delete the field “${f.label}”? Values saved on leads stop showing. (Switch it off instead to hide it for now.)`} className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-600" title="Delete"><Trash2 className="size-4" /></ConfirmButton></form>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted">Only the roles ticked can see a field (or change it); everyone else never gets its value, on the page, the form or exports. Required fields must be filled when someone who can change them saves the lead.</p>

      {canEdit && sp.edit && (editing !== undefined) && <FieldDrawer f={editing} roles={roles} />}
    </>
  );
}

function FieldDrawer({ f, roles }: { f: LeadFieldDef | null; roles: { id: string; name: string }[] }) {
  const roleBoxes = (name: string, picked: string[], allName: string, allLabel: string) => (
    <div className="rounded-xl border border-line p-3">
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name={allName} defaultChecked={!picked.length} className="accent-navy-900" /> {allLabel}</label>
      <p className="mb-2 mt-1 text-xs text-muted">Or untick that and pick the roles:</p>
      <div className="grid grid-cols-2 gap-1.5">
        {roles.map((r) => <label key={r.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value={r.id} defaultChecked={picked.includes(r.id)} className="accent-navy-900" /> {r.name}</label>)}
      </div>
    </div>
  );
  return (
    <Drawer title={f ? `Edit ${f.label}` : "Add a lead field"} closeHref="/settings/crm/lead-fields" width="max-w-xl">
      <ActionForm action={saveLeadField} successHref="/settings/crm/lead-fields" className="space-y-4">
        {f && <input type="hidden" name="id" value={f.id} />}
        <Field label="Field name"><input name="label" required defaultValue={f?.label} className="input" placeholder="e.g. Nationality" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><select name="kind" defaultValue={f?.kind ?? "text"} className="input">{LEAD_FIELD_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Shows in"><select name="section" defaultValue={f?.section ?? "more"} className="input">{LEAD_FIELD_SECTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        </div>
        <Field label="Choices" hint="Only for Dropdown and Tick boxes: one per line."><textarea name="options" rows={4} defaultValue={f?.opts.join("\n")} className="input font-mono text-xs" placeholder={"Pakistani\nUAE\nSaudi\nOther"} /></Field>
        <Field label="Help text (optional)"><input name="hint" defaultValue={f?.hint ?? ""} className="input" placeholder="Shown under the field on the form" /></Field>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" name="required" defaultChecked={f?.required} className="accent-navy-900" /> Required</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="showInList" defaultChecked={f?.showInList} className="accent-navy-900" /> Show on the leads list</label>
          {f && <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={f.active} className="accent-navy-900" /> On</label>}
        </div>
        <div><p className="mb-1.5 text-sm font-medium">Who can see it</p>{roleBoxes("viewRoles", f?.view ?? [], "viewAll", "Everyone who can see the lead")}</div>
        <div><p className="mb-1.5 text-sm font-medium">Who can change it</p>{roleBoxes("editRoles", f?.edit ?? [], "editAll", "Everyone who can edit the lead")}</div>
        <SubmitButton>{f ? "Save" : "Add field"}</SubmitButton>
      </ActionForm>
    </Drawer>
  );
}

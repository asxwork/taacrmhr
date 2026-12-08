import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, LinkButton } from "@/components/ui";
import { ProjectPicker } from "@/components/crm/project-picker";
import { INTERESTS, PROPERTY_TYPES } from "@/lib/crm-shared";
import { EmailList, PhoneList, UnitPicker, type UnitOption } from "@/components/crm/contact-lists";
import { saveLead } from "./actions";
import { CustomFieldInputs, type CustomInput } from "@/components/crm/custom-field-inputs";

type LeadValues = {
  id: string; name: string; phone: string | null; phone2: string | null; email: string | null; sourceId: string | null;
  sourceInfo: string | null; projectId: string | null; projectName?: string | null; unitId: string | null; phones: string | null; emails: string | null;
  campaign: string | null; interest: string | null; propertyType: string | null; location: string | null;
  budgetMin: number | null; budgetMax: number | null; notes: string | null; ownerId: string | null;
};

type Opt = { id: string; name: string };

/** Bitrix-style "Lead information" panel form: one column, grouped, with the save bar stuck to the bottom. */
export function LeadForm({
  lead,
  sources,
  projects,
  units,
  owners,
  stages,
  currentUserId,
  cancelHref,
  locked = {},
  custom = [],
  canConfigure = false,
  prefill,
}: {
  /** New lead started from somewhere else (e.g. a site visit): name, phone and the visit to link. */
  prefill?: { name?: string; phone?: string; visitId?: string };
  /** Settings access: show "+ Add field" / "Configure fields" (Settings → CRM → Lead fields). */
  canConfigure?: boolean;
  /** The company's own lead fields this person may see, with their values. */
  custom?: CustomInput[];
  lead?: LeadValues | null;
  /** Field rules: these fields are shown (masked or plain) but can't be changed here; the server keeps the stored values. */
  locked?: { phone?: boolean; email?: boolean; budget?: boolean };
  sources: Opt[];
  projects: Opt[];
  units: UnitOption[];
  owners: Opt[];
  /** Only when creating: the stage the new lead starts in. */
  stages?: Opt[];
  currentUserId: string;
  cancelHref: string;
}) {
  return (
    <ActionForm action={saveLead} className="space-y-4">
      {lead && <input type="hidden" name="id" value={lead.id} />}
      {!lead && prefill?.visitId && <input type="hidden" name="visitId" value={prefill.visitId} />}
      {canConfigure && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-navy-900/25 bg-navy-900/[0.03] px-3 py-2 text-xs">
          <span className="text-muted">Need another field on leads?</span>
          <span className="flex items-center gap-3 font-medium">
            <a href="/settings/crm/lead-fields?edit=new" target="_blank" rel="noreferrer" className="text-navy-900 hover:underline">+ Add field</a>
            <a href="/settings/crm/lead-fields" target="_blank" rel="noreferrer" className="text-muted hover:text-ink hover:underline">Configure fields</a>
          </span>
        </div>
      )}

      <Group title="Lead">
        {stages && stages.length > 0 && (
          <Field label="Stage">
            <select name="statusId" defaultValue={stages[0]!.id} className="input">
              {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Client name">
          <input name="name" required defaultValue={lead?.name ?? prefill?.name} className="input" autoFocus={!lead} placeholder="e.g. Ahmed Siddiqui" />
        </Field>
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink/80">Phone</p>
          {locked.phone ? <p className="input flex items-center bg-canvas/60 text-muted">{lead?.phone ?? "Hidden"}</p> : <PhoneList name="phones" initial={entries(lead?.phones, [lead?.phone ?? prefill?.phone ?? null, lead?.phone2], "Mobile")} />}
        </div>
        <div>
          <p className="mb-1.5 text-xs font-medium text-ink/80">E-mail</p>
          {locked.email ? <p className="input flex items-center bg-canvas/60 text-muted">{lead?.email ?? "Hidden"}</p> : <EmailList name="emails" initial={entries(lead?.emails, [lead?.email], "Work")} />}
        </div>
        <CustomFieldInputs fields={custom.filter((f) => f.section === "lead")} />
      </Group>

      <Group title="Where it came from">
        <Field label="Source">
          <select name="sourceId" defaultValue={lead?.sourceId ?? ""} className="input">
            <option value="">—</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Source information" hint="e.g. the Zameen ad title, Facebook form or referral name">
          <textarea name="sourceInfo" rows={2} defaultValue={lead?.sourceInfo ?? ""} className="input resize-y" />
        </Field>
        <Field label="Campaign">
          <input name="campaign" defaultValue={lead?.campaign ?? ""} className="input" />
        </Field>
        <CustomFieldInputs fields={custom.filter((f) => f.section === "source")} />
      </Group>

      <Group title="Requirement">
        <Field label="Property" hint="The exact unit or listing this enquiry is about, if any.">
          <UnitPicker name="unitId" options={units} initial={lead?.unitId} />
        </Field>
        <Field label="Project">
          <ProjectPicker projects={projects} projectId={lead?.projectId} projectName={lead?.projectName} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Interest">
            <select name="interest" defaultValue={lead?.interest ?? "buy"} className="input">
              {INTERESTS.map((i) => <option key={i.value} value={i.value}>{i.label}</option>)}
            </select>
          </Field>
          <Field label="Property type">
            <select name="propertyType" defaultValue={lead?.propertyType ?? ""} className="input">
              <option value="">—</option>
              {PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Preferred location">
          <input name="location" defaultValue={lead?.location ?? ""} className="input" placeholder="e.g. DHA Phase 8" />
        </Field>
        {!locked.budget && <div className="grid grid-cols-2 gap-3">
          <Field label="Budget from" hint="e.g. 1.5 cr, 45 lac">
            <input name="budgetMin" defaultValue={lead?.budgetMin ?? ""} className="input" />
          </Field>
          <Field label="Budget to">
            <input name="budgetMax" defaultValue={lead?.budgetMax ?? ""} className="input" />
          </Field>
        </div>}
        <CustomFieldInputs fields={custom.filter((f) => f.section === "requirement")} />
      </Group>

      <Group title="More">
        {owners.length > 1 && (
          <Field label="Responsible">
            <select name="ownerId" defaultValue={lead?.ownerId ?? currentUserId} className="input">
              {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
        )}
        <CustomFieldInputs fields={custom.filter((f) => f.section === "more")} />
        <Field label="Notes">
          <textarea name="notes" rows={3} defaultValue={lead?.notes ?? ""} className="input resize-y" />
        </Field>
      </Group>

      <div className="sticky bottom-0 -mx-5 -mb-5 flex gap-2 rounded-b-xl border-t border-line bg-surface px-5 py-3">
        <SubmitButton>{lead ? "Save" : "Create lead"}</SubmitButton>
        <LinkButton href={cancelHref} variant="ghost">Cancel</LinkButton>
      </div>
    </ActionForm>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-line bg-[color-mix(in_srgb,var(--color-canvas)_45%,var(--color-surface))] p-4">
      <legend className="-ml-1 rounded-md bg-surface px-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink/70">{title}</legend>
      {children}
    </fieldset>
  );
}

/** Saved JSON list, or the older single fields for leads created before lists existed. */
function entries(json: string | null | undefined, fallback: (string | null | undefined)[], type: string) {
  if (json) {
    try {
      const v = JSON.parse(json) as { type: string; value: string }[];
      if (Array.isArray(v) && v.length) return v;
    } catch {}
  }
  return fallback.filter((x): x is string => !!x).map((value) => ({ type, value }));
}

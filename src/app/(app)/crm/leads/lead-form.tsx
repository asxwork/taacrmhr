import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { FormBody, FormSection, LiveSummary, SaveBar } from "@/components/form-kit";
import { ProjectPicker } from "@/components/crm/project-picker";
import { INTERESTS, PROPERTY_TYPES } from "@/lib/crm-shared";
import { EmailList, PhoneList, UnitPicker, type UnitOption } from "@/components/crm/contact-lists";
import { saveLead } from "./actions";
import { DupeWatch } from "@/components/crm/dupe-watch";
import { CustomFieldInputs, type CustomInput } from "@/components/crm/custom-field-inputs";

type LeadValues = {
  id: string; name: string; phone: string | null; phone2: string | null; email: string | null; sourceId: string | null;
  sourceInfo: string | null; projectId: string | null; projectName?: string | null; unitId: string | null; phones: string | null; emails: string | null;
  campaign: string | null; csrAgent?: string | null; developerName?: string | null; sizeWanted?: string | null; interest: string | null; propertyType: string | null; location: string | null;
  budgetMin: number | null; budgetMax: number | null; notes: string | null; ownerId: string | null;
};

type Opt = { id: string; name: string };

/** Lead form in the "Add new" layout: numbered sections, live summary on wide screens, save bar at the bottom. */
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
  developers = [],
  campaigns = [],
  csrAgents = [],
}: {
  /** Campaign names (calling campaigns and campaigns already on leads) and CSR agents, for their fields' lists. */
  campaigns?: string[];
  csrAgents?: string[];
  /** Developer names for the Developer field's list (Inventory → Developers); any other can be typed. */
  developers?: string[];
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
    <ActionForm action={saveLead}>
      {lead && <input type="hidden" name="id" value={lead.id} />}
      {!lead && prefill?.visitId && <input type="hidden" name="visitId" value={prefill.visitId} />}
      {!lead && <DupeWatch />}
      {canConfigure && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-navy-900/25 bg-navy-900/[0.03] px-3 py-2 text-xs">
          <span className="text-muted">Need another field on leads?</span>
          <span className="flex items-center gap-3 font-medium">
            <a href="/settings/crm/lead-fields?edit=new" target="_blank" rel="noreferrer" className="text-navy-900 hover:underline">+ Add field</a>
            <a href="/settings/crm/lead-fields" target="_blank" rel="noreferrer" className="text-muted hover:text-ink hover:underline">Configure fields</a>
          </span>
        </div>
      )}

      <FormBody summary={
        <LiveSummary heading={lead ? "Lead" : "New lead"} main={{ name: "name" }} mainEmpty="Client name not entered" sub={["statusId"]}
          rows={[{ name: "sourceId", label: "Source" }, { name: "interest", label: "Interest" }, { name: "propertyType", label: "Property type" }, { name: "location", label: "Location" },
            ...(!locked.budget ? [{ name: "budgetMin", label: "Budget from", money: true }, { name: "budgetMax", label: "Budget to", money: true }] : []),
            ...(owners.length > 1 ? [{ name: "ownerId", label: "Responsible" }] : [])]}
          note="After saving, plan the next call or visit on the lead so the client is never forgotten." />
      }>
      <FormSection n={1} title="Lead">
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
      </FormSection>

      <FormSection n={2} title="Where it came from">
        <Field label="Source">
          <select name="sourceId" defaultValue={lead?.sourceId ?? ""} className="input">
            <option value="">—</option>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Source information" hint="e.g. the Zameen ad title, Facebook form or referral name">
          <textarea name="sourceInfo" rows={2} defaultValue={lead?.sourceInfo ?? ""} className="input resize-y" />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Campaign">
            <input name="campaign" list="lead-campaigns" defaultValue={lead?.campaign ?? ""} className="input" placeholder="Pick or type" autoComplete="off" />
            <datalist id="lead-campaigns">{campaigns.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="CSR agent" hint="Calling-team leads: who sent it">
            <input name="csrAgent" list="lead-csr-agents" defaultValue={lead?.csrAgent ?? ""} className="input" placeholder="Pick or type" autoComplete="off" />
            <datalist id="lead-csr-agents">{csrAgents.map((c) => <option key={c} value={c} />)}</datalist>
          </Field>
        </div>
        <CustomFieldInputs fields={custom.filter((f) => f.section === "source")} />
      </FormSection>

      <FormSection n={3} title="Requirement">
        <Field label="Property" hint="The exact unit or listing this enquiry is about, if any.">
          <UnitPicker name="unitId" options={units} initial={lead?.unitId} />
        </Field>
        <Field label="Project">
          <ProjectPicker projects={projects} projectId={lead?.projectId} projectName={lead?.projectName} />
        </Field>
        <Field label="Developer" hint="Pick from the list or type a new one. Left empty, it's taken from the project.">
          <input name="developerName" list="lead-developers" defaultValue={lead?.developerName ?? ""} className="input" placeholder="e.g. Emaar, Bahria Town" autoComplete="off" />
          <datalist id="lead-developers">{developers.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Preferred location">
            <input name="location" defaultValue={lead?.location ?? ""} className="input" placeholder="e.g. DHA Phase 8" />
          </Field>
          <Field label="Size">
            <input name="sizeWanted" defaultValue={lead?.sizeWanted ?? ""} className="input" placeholder="e.g. 120 / 240 sq yd, 10 marla" />
          </Field>
        </div>
        {!locked.budget && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Budget from" hint="e.g. 1.5 cr, 45 lac">
            <input name="budgetMin" defaultValue={lead?.budgetMin ?? ""} className="input" />
          </Field>
          <Field label="Budget to">
            <input name="budgetMax" defaultValue={lead?.budgetMax ?? ""} className="input" />
          </Field>
        </div>}
        <CustomFieldInputs fields={custom.filter((f) => f.section === "requirement")} />
      </FormSection>

      <FormSection n={4} title="Team & notes" optional>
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
      </FormSection>

      </FormBody>
      <SaveBar submitLabel={lead ? "Save" : "Create lead"} pendingText={lead ? "Saving…" : "Creating…"} cancelHref={cancelHref} />
    </ActionForm>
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

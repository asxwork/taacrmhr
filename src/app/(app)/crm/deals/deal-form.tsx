import { format } from "date-fns";
import { fmtPhone } from "@/lib/crm-shared";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, LinkButton } from "@/components/ui";
import { saveDeal } from "./actions";
import { withCurrent } from "@/lib/deal-types-shared";
import { CommissionFields } from "@/components/crm/commission-fields";
import type { CommissionValues } from "@/lib/deal-commission";
import { DealStageFields } from "@/components/crm/deal-stage-fields";

type DealValues = {
  id: string; title: string; pipelineId: string; contactId: string | null; value: number | null; commissionPct: number | null;
  expectedClose: Date | null; sourceId: string | null; notes: string | null; ownerId: string | null; dealType?: string | null;
} & CommissionValues;
type Opt = { id: string; name: string };
type PipelineOpt = Opt & { isDefault?: boolean; stages?: { id: string; name: string; kind: string }[] };

export function DealForm({
  deal, pipelines, contacts, sources, owners, currentUserId, cancelHref, defaultPipelineId, defaultContactId, unit, hideValue = false, types = [],
}: {
  /** Deal & inventory types (Settings → CRM). */
  types?: string[];
  /** Field rules hide deal values: no value/commission inputs (the server keeps the stored ones). */
  hideValue?: boolean;
  deal?: DealValues | null;
  pipelines: PipelineOpt[];
  contacts: (Opt & { phone: string | null })[];
  sources: Opt[];
  owners: Opt[];
  currentUserId: string;
  cancelHref: string;
  defaultPipelineId?: string;
  defaultContactId?: string;
  /** New deal for this unit (from the unit page): linked and held when the deal is created. */
  unit?: { id: string; label: string; price: number | null; purpose: string; type?: string } | null;
}) {
  return (
    <ActionForm action={saveDeal} className="space-y-4">
      {deal && <input type="hidden" name="id" value={deal.id} />}
      <Field label="Deal title" hint="e.g. 3-bed apartment — DHA Phase 8">
        <input name="title" required defaultValue={deal?.title ?? (unit ? `${unit.purpose === "rent" ? "Rent" : "Sale"}: ${unit.label}` : undefined)} className="input" autoFocus />
      </Field>
      {unit && (
        <p className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-sm">
          <input type="hidden" name="unitId" value={unit.id} />
          Property: <b className="font-medium">{unit.label}</b>. It&apos;s linked to the deal and held, booked and sold as the deal moves through its stages.
        </p>
      )}
      {!deal && <DealStageFields pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, isDefault: defaultPipelineId ? p.id === defaultPipelineId : !!p.isDefault, stages: p.stages ?? [] }))} />}
      {types.length > 0 && (
        <Field label="Type">
          <select name="dealType" defaultValue={deal?.dealType ?? unit?.type ?? ""} className="input">
            <option value="">—</option>
            {withCurrent(types, deal?.dealType).map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        {!hideValue && <Field label="Value (PKR)" hint="e.g. 2.5 cr, 80 lac">
          <input name="value" defaultValue={deal?.value ?? unit?.price ?? ""} className="input" />
        </Field>}
        <Field label="Expected closing date">
          <input name="expectedClose" type="date" defaultValue={deal?.expectedClose ? format(deal.expectedClose, "yyyy-MM-dd") : ""} className="input" />
        </Field>
      </div>

      <fieldset className="min-w-0 space-y-2 rounded-lg border border-line p-3">
        <legend className="px-1 text-xs font-medium text-ink/80">Client</legend>
        <select name="contactId" defaultValue={deal?.contactId ?? defaultContactId ?? ""} className="input">
          <option value="">— New contact (fill below) —</option>
          {contacts.map((c) => (
            <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${fmtPhone(c.phone)}` : ""}</option>
          ))}
        </select>
        <div className="grid grid-cols-2 gap-2">
          <input name="newContactName" placeholder="New contact name" className="input" />
          <input name="newContactPhone" placeholder="Phone" className="input" />
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Source">
          <select name="sourceId" defaultValue={deal?.sourceId ?? ""} className="input">
            <option value="">—</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </Field>
        {!hideValue && <Field label="Commission %">
          <input name="commissionPct" type="number" step="0.01" min="0" max="100" defaultValue={deal?.commissionPct ?? ""} className="input" />
        </Field>}
      </div>
      {owners.length > 1 && (
        <Field label="Responsible">
          <select name="ownerId" defaultValue={deal?.ownerId ?? currentUserId} className="input">
            {owners.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </Field>
      )}
      <CommissionFields d={deal ?? {}} hideMoney={hideValue} />
      <Field label="Notes">
        <textarea name="notes" rows={3} defaultValue={deal?.notes ?? ""} className="input" />
      </Field>
      <div className="flex gap-2 pt-1">
        <SubmitButton>{deal ? "Save changes" : "Create deal"}</SubmitButton>
        <LinkButton href={cancelHref} variant="ghost" scroll={false}>Cancel</LinkButton>
      </div>
    </ActionForm>
  );
}

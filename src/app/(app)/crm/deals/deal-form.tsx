import { format } from "date-fns";
import { fmtPhone } from "@/lib/crm-shared";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { FormBody, FormSection, LiveSummary, SaveBar } from "@/components/form-kit";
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
  const sec = (title: string, children: React.ReactNode, n?: number) => <FormSection key={title} n={n} title={title} optional>{children}</FormSection>;
  const ownerPick = owners.length > 1;
  return (
    <ActionForm action={saveDeal}>
      {deal && <input type="hidden" name="id" value={deal.id} />}
      <FormBody summary={
        <LiveSummary heading={deal ? "Deal" : "New deal"} main={hideValue ? { name: "title" } : { name: "value", money: true }} mainEmpty={hideValue ? "Untitled deal" : "Value not set"}
          sub={hideValue ? ["dealType"] : ["title"]}
          rows={[
            ...(!deal ? [{ name: "stageId", label: "Stage" }, { name: "tokenAmount", label: "Token", money: true, empty: "Not entered", warn: true }] : []),
            { name: "contactId", label: "Client", empty: "New contact" }, { name: "newContactName", label: "New contact", empty: "—" },
            { name: "expectedClose", label: "Closing date" }, { name: "sourceId", label: "Source" },
            ...(ownerPick ? [{ name: "ownerId", label: "Responsible" }] : []),
          ]}
          note={unit ? <>Property <b className="font-medium text-ink">{unit.label}</b> is held for this deal.</> : "The deal shows on the board in the stage you pick."} />
      }>
        <FormSection n={1} title="Deal" hint="What is being sold or rented.">
          <Field label="Deal title" hint="e.g. 3-bed apartment — DHA Phase 8">
            <input name="title" required defaultValue={deal?.title ?? (unit ? `${unit.purpose === "rent" ? "Rent" : "Sale"}: ${unit.label}` : undefined)} className="input" autoFocus />
          </Field>
          {unit && (
            <p className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-sm">
              <input type="hidden" name="unitId" value={unit.id} />
              Property: <b className="font-medium">{unit.label}</b>. It&apos;s linked to the deal and held, booked and sold as the deal moves through its stages.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {types.length > 0 && (
              <Field label="Type">
                <select name="dealType" defaultValue={deal?.dealType ?? unit?.type ?? ""} className="input">
                  <option value="">—</option>
                  {withCurrent(types, deal?.dealType).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
            )}
            {!hideValue && <Field label="Value (PKR)" hint="e.g. 2.5 cr, 80 lac"><input name="value" defaultValue={deal?.value ?? unit?.price ?? ""} className="input" /></Field>}
            <Field label="Expected closing date">
              <input name="expectedClose" type="date" defaultValue={deal?.expectedClose ? format(deal.expectedClose, "yyyy-MM-dd") : ""} className="input" />
            </Field>
          </div>
        </FormSection>

        {!deal && (
          <FormSection n={2} title="Where the deal is now" hint="Token, down payment or closed.">
            <DealStageFields plain pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, isDefault: defaultPipelineId ? p.id === defaultPipelineId : !!p.isDefault, stages: p.stages ?? [] }))} />
          </FormSection>
        )}

        <FormSection n={deal ? 2 : 3} title="Client" hint="Pick a saved contact, or type a new one.">
          <select name="contactId" defaultValue={deal?.contactId ?? defaultContactId ?? ""} className="input" aria-label="Client">
            <option value="">— New contact (fill below) —</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${fmtPhone(c.phone)}` : ""}</option>
            ))}
          </select>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="New contact name"><input name="newContactName" className="input" /></Field>
            <Field label="Phone"><input name="newContactPhone" inputMode="tel" className="input" /></Field>
          </div>
        </FormSection>

        <FormSection n={deal ? 3 : 4} title="Source & team">
          <div className={`grid grid-cols-1 gap-3 ${ownerPick && !hideValue ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            <Field label="Source">
              <select name="sourceId" defaultValue={deal?.sourceId ?? ""} className="input">
                <option value="">—</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            {!hideValue && <Field label="Commission %"><input name="commissionPct" type="number" step="0.01" min="0" max="100" defaultValue={deal?.commissionPct ?? ""} className="input" /></Field>}
            {ownerPick && (
              <Field label="Responsible">
                <select name="ownerId" defaultValue={deal?.ownerId ?? currentUserId} className="input">
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
          </div>
        </FormSection>

        <CommissionFields d={deal ?? {}} hideMoney={hideValue} section={sec} start={deal ? 4 : 5} />

        <FormSection title="Notes" optional>
          <textarea name="notes" rows={3} defaultValue={deal?.notes ?? ""} className="input" aria-label="Notes" />
        </FormSection>
      </FormBody>
      <SaveBar submitLabel={deal ? "Save changes" : "Create deal"} pendingText={deal ? "Saving…" : "Creating…"} cancelHref={cancelHref} />
    </ActionForm>
  );
}

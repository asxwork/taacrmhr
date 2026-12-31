import { format } from "date-fns";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { FormBody, FormSection, LiveSummary, SaveBar } from "@/components/form-kit";
import { saveDeal } from "./actions";
import { withCurrent } from "@/lib/deal-types-shared";
import type { CommissionValues } from "@/lib/deal-commission";
import { DealStageFields } from "@/components/crm/deal-stage-fields";
import { AutoTitleHint, ClientPicker, CommissionBreakdown, MoneyHint, ProjectAutofill } from "@/components/crm/deal-form-helpers";

type DealValues = {
  id: string; title: string; pipelineId: string; contactId: string | null; value: number | null; commissionPct: number | null;
  expectedClose: Date | null; sourceId: string | null; notes: string | null; ownerId: string | null; dealType?: string | null;
} & CommissionValues;
type Opt = { id: string; name: string };
type PipelineOpt = Opt & { isDefault?: boolean; stages?: { id: string; name: string; kind: string }[] };
export type DealProjectOpt = { name: string; developer: string | null; location: string | null; downPct: number | null; installments: string | null; handoverPct: number | null };

const v = (x: string | number | null | undefined) => (x == null ? "" : String(x));
const lbl = "block text-[13px] font-medium text-ink/85";

/**
 * New / edit deal, in the order people fill it (owner, Dec 2026): where the deal is, the client, the property and
 * price, the commission (worked out as you type), the payment plan, then who's responsible. The title is optional.
 */
export function DealForm({
  deal, pipelines, contacts, sources, owners, currentUserId, cancelHref, defaultPipelineId, defaultContactId, unit, hideValue = false, types = [], projects = [], superAdmin = false,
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
  /** Inventory projects: suggestions for the Project box, and they fill developer, area and payment plan. */
  projects?: DealProjectOpt[];
  /** Only a Super Admin sets a closing date other than today without approval. */
  superAdmin?: boolean;
}) {
  const ownerPick = owners.length > 1;
  let n = 0;
  const next = () => ++n;
  return (
    <ActionForm action={saveDeal}>
      {deal && <input type="hidden" name="id" value={deal.id} />}
      <FormBody summary={
        <LiveSummary heading={deal ? "Deal" : "New deal"} main={hideValue ? { name: "projectName" } : { name: "value", money: true }} mainEmpty={hideValue ? "Deal" : "Value not set"}
          sub={["projectName", "unitNo"]}
          rows={[
            ...(!deal ? [{ name: "stageId", label: "Stage" }, { name: "tokenAmount", label: "Token", money: true, empty: "Not entered", warn: true }] : []),
            { name: "newContactName", label: "New client", empty: "—" },
            ...(!hideValue ? [{ name: "commissionPct", label: "Commission %" }, { name: "commissionAmount", label: "Commission", money: true, empty: "Worked out" }] : []),
            { name: "expectedClose", label: "Expected closing" }, { name: "sourceId", label: "Source" },
            ...(ownerPick ? [{ name: "ownerId", label: "Responsible" }] : []),
          ]}
          note={unit ? <>Property <b className="font-medium text-ink">{unit.label}</b> is held for this deal.</> : "Only the stage and the client are needed; fill the rest now or later."} />
      }>
        {!deal && (
          <FormSection n={next()} title="Where is the deal now?" hint="Token paid, down payment due, or closed.">
            <DealStageFields plain superAdmin={superAdmin} pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, isDefault: defaultPipelineId ? p.id === defaultPipelineId : !!p.isDefault, stages: p.stages ?? [] }))} />
          </FormSection>
        )}

        <FormSection n={next()} title="Client" hint="Search by name or phone, or add a new client.">
          <ClientPicker contacts={contacts} defaultId={deal?.contactId ?? defaultContactId} />
        </FormSection>

        <FormSection n={next()} title="Property & price" hint="Pick the project and the developer, area and payment plan fill in.">
          {unit && (
            <p className="rounded-lg border border-line bg-canvas/60 px-3 py-2 text-sm">
              <input type="hidden" name="unitId" value={unit.id} />
              Property: <b className="font-medium">{unit.label}</b>. It&apos;s linked to the deal and held, booked and sold as the deal moves through its stages.
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={lbl}>Project<input name="projectName" list="deal-projects" autoComplete="off" defaultValue={v(deal?.projectName)} placeholder="Start typing… e.g. Sea View Towers" className="input mt-1" />
              <ProjectAutofill projects={projects} /></label>
            <label className={lbl}>Unit / plot no.<input name="unitNo" defaultValue={v(deal?.unitNo)} placeholder="e.g. A-1203, Plot 45" className="input mt-1" /></label>
            <label className={lbl}>Community / area<input name="community" defaultValue={v(deal?.community)} placeholder="e.g. DHA Phase 8" className="input mt-1" /></label>
            <label className={lbl}>Developer<input name="developer" defaultValue={v(deal?.developer)} placeholder="Developer name" className="input mt-1" /></label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {types.length > 0 && (
              <Field label="Type">
                <select name="dealType" defaultValue={deal?.dealType ?? unit?.type ?? ""} className="input">
                  <option value="">—</option>
                  {withCurrent(types, deal?.dealType).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
            )}
            {!hideValue && (
              <label className={lbl}>Deal value (PKR)<input name="value" defaultValue={v(deal?.value ?? unit?.price)} placeholder="e.g. 2.5 cr" className="input mt-1" /><MoneyHint name="value" /></label>
            )}
            <Field label="Expected closing date">
              <input name="expectedClose" type="date" defaultValue={deal?.expectedClose ? format(deal.expectedClose, "yyyy-MM-dd") : ""} className="input" />
            </Field>
          </div>
          <label className={lbl}>Deal title <span className="font-normal text-muted">· optional</span>
            <input name="title" defaultValue={deal?.title ?? (unit ? `${unit.purpose === "rent" ? "Rent" : "Sale"}: ${unit.label}` : undefined)} placeholder="Leave empty to make it from the project, unit and client" className="input mt-1" />
            <AutoTitleHint /></label>
        </FormSection>

        {!hideValue && (
          <FormSection n={next()} title="Commission" optional hint="Type the % and see the amount and each share.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className={lbl}>Commission %<input name="commissionPct" type="number" step="0.01" min="0" max="100" defaultValue={v(deal?.commissionPct)} placeholder="e.g. 2" className="input mt-1" /></label>
              <label className={lbl}>…or amount<input name="commissionAmount" defaultValue={v(deal?.commissionAmount)} placeholder="Worked out from %" className="input mt-1" /></label>
              <label className={lbl}>Agent share %<input name="agentSharePct" inputMode="decimal" defaultValue={v(deal?.agentSharePct)} placeholder="e.g. 40" className="input mt-1" /></label>
              <label className={lbl}>Company share %<input name="companySharePct" inputMode="decimal" defaultValue={v(deal?.companySharePct)} placeholder="Fills itself" className="input mt-1" /></label>
            </div>
            <CommissionBreakdown />
            <label className={lbl}>Other agents sharing <span className="font-normal text-muted">· optional</span><input name="otherAgents" defaultValue={v(deal?.otherAgents)} placeholder="e.g. Ali 10%, Sara 5%" className="input mt-1" /></label>
          </FormSection>
        )}

        <FormSection n={next()} title="Payment plan" optional hint="Filled from the project when it has one.">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className={lbl}>Down payment %<input name="downPaymentPct" inputMode="decimal" defaultValue={v(deal?.downPaymentPct)} placeholder="e.g. 20" className="input mt-1" /></label>
            <label className={`${lbl} col-span-2`}>Installments<input name="installmentPlan" defaultValue={v(deal?.installmentPlan)} placeholder="e.g. 60 monthly, 4 yearly" className="input mt-1" /></label>
            <label className={lbl}>On handover %<input name="handoverPct" inputMode="decimal" defaultValue={v(deal?.handoverPct)} placeholder="e.g. 20" className="input mt-1" /></label>
          </div>
        </FormSection>

        <FormSection n={next()} title="Team, source & notes" optional>
          <div className={`grid grid-cols-1 gap-3 ${ownerPick ? "sm:grid-cols-2" : ""}`}>
            {ownerPick && (
              <Field label="Responsible">
                <select name="ownerId" defaultValue={deal?.ownerId ?? currentUserId} className="input">
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Source">
              <select name="sourceId" defaultValue={deal?.sourceId ?? ""} className="input">
                <option value="">—</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          </div>
          <textarea name="notes" rows={3} defaultValue={deal?.notes ?? ""} placeholder="Anything else about this deal" className="input" aria-label="Notes" />
        </FormSection>
      </FormBody>
      <SaveBar submitLabel={deal ? "Save changes" : "Create deal"} pendingText={deal ? "Saving…" : "Creating…"} cancelHref={cancelHref} />
    </ActionForm>
  );
}

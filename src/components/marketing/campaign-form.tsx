import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { CAMPAIGN_STATUS, CHANNELS } from "@/lib/marketing";
import { saveCampaign } from "@/app/(app)/marketing/actions";

type Opt = { id: string; name: string };
type C = { id: string; name: string; channel: string; platformId: string | null; projectId: string | null; sourceId: string | null; matchText: string | null; startDate: Date; endDate: Date | null; budget: number | null; status: string; ownerId: string | null; notes: string | null };
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

/** New / edit campaign (inside a Drawer). Leads are counted by dates + source + project + words in the campaign field. */
export function CampaignForm({ c, platforms, projects, sources, people, canDelete }: { c?: C | null; platforms: Opt[]; projects: Opt[]; sources: Opt[]; people: Opt[]; canDelete?: boolean }) {
  return (
    <>
      <ActionForm action={saveCampaign} className="space-y-4" successHref={c ? undefined : "/marketing/campaigns"}>
        {c && <input type="hidden" name="id" value={c.id} />}
        <Field label="Campaign name"><input name="name" required defaultValue={c?.name} placeholder="e.g. Skyline Heights – lead form, Dec" className="input" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Channel"><select name="channel" defaultValue={c?.channel ?? "meta"} className="input">{CHANNELS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Paid from ad account"><select name="platformId" defaultValue={c?.platformId ?? ""} className="input"><option value="">— none —</option>{platforms.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Start"><input type="date" name="startDate" required defaultValue={iso(c?.startDate) || iso(new Date())} className="input" /></Field>
          <Field label="End" hint="Empty = still running"><input type="date" name="endDate" defaultValue={iso(c?.endDate)} className="input" /></Field>
          <Field label="Budget (PKR)"><input name="budget" inputMode="decimal" defaultValue={c?.budget ?? ""} className="input" /></Field>
          <Field label="Status"><select name="status" defaultValue={c?.status ?? "active"} className="input">{CAMPAIGN_STATUS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          {!c && <Field label="Spent so far (PKR)" hint="From the Ads Manager; add more later" className="col-span-2"><input name="spent" inputMode="decimal" className="input" /></Field>}
        </div>
        <div className="rounded-xl border border-line bg-canvas/50 p-3">
          <p className="mb-2 text-[13px] font-medium">Which leads count for this campaign</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Lead source"><select name="sourceId" defaultValue={c?.sourceId ?? ""} className="input"><option value="">Any</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Project"><select name="projectId" defaultValue={c?.projectId ?? ""} className="input"><option value="">Any</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <Field label="Words in the lead's campaign / source info" hint="Comma separated, e.g. the Meta form or ad name. Empty = all leads from the source in these dates" className="col-span-2"><input name="matchText" defaultValue={c?.matchText ?? ""} placeholder="skyline, dec offer" className="input" /></Field>
          </div>
        </div>
        <Field label="Run by"><select name="ownerId" defaultValue={c?.ownerId ?? ""} className="input"><option value="">Me</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Notes"><textarea name="notes" rows={2} defaultValue={c?.notes ?? ""} className="input h-auto py-2" /></Field>
        <SubmitButton className="w-full">{c ? "Save" : "Add campaign"}</SubmitButton>
      </ActionForm>
      {c && canDelete && (
        <ActionForm action={saveCampaign} className="mt-6 border-t border-line pt-4" successHref="/marketing/campaigns">
          <input type="hidden" name="op" value="delete" /><input type="hidden" name="id" value={c.id} />
          <ConfirmButton message={`Delete ${c.name} and its spend log? Leads are not touched.`} className="text-sm text-red-600 hover:underline">Delete campaign</ConfirmButton>
        </ActionForm>
      )}
    </>
  );
}

import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { REPORTS, reportOf } from "@/lib/scheduled-reports";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Drawer, EmptyState, Field, LinkButton, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteSchedule, saveSchedule, sendNow } from "./actions";

export const metadata = { title: "Scheduled reports · Settings" };
const FREQ: Record<string, string> = { daily: "Every morning", weekly: "Every Monday", monthly: "1st of every month" };

/** Settings → Scheduled reports: reports emailed by themselves (plus a notification), to chosen people. */
export default async function ScheduledReportsPage({ searchParams }: { searchParams: Promise<{ new?: string; edit?: string }> }) {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "settings.company", "edit")) redirect("/no-access");
  const sp = await searchParams;
  const [rows, people] = await Promise.all([db.reportSchedule.findMany({ orderBy: { createdAt: "asc" } }), db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
  const pName = new Map(people.map((p) => [p.id, p.name]));
  const ids = (s: string) => { try { return JSON.parse(s) as string[]; } catch { return []; } };
  const editing = sp.edit ? rows.find((r) => r.id === sp.edit) : null;
  return (
    <>
      <PageHeader eyebrow="Settings" title="Scheduled reports" description="Reports emailed by themselves — every morning, every Monday or on the 1st — with a button to open them in AMS. People only get reports their role can see." actions={<LinkButton href="?new=1">Schedule a report</LinkButton>} />
      <Card className="overflow-hidden">
        {!rows.length ? <EmptyState title="Nothing scheduled yet" description="For example: the daily leads report to the sales managers every morning, the monthly finance report to the boss on the 1st." /> : (
          <ul className="divide-y divide-line">{rows.map((s) => { const r = reportOf(s.report); return (
            <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{r?.label ?? s.report} {!s.active && <Badge>Paused</Badge>}</p>
                <p className="text-xs text-muted">{FREQ[s.frequency]} · to {ids(s.recipients).map((i) => pName.get(i) ?? "—").join(", ")}{s.lastSentAt ? ` · last sent ${format(s.lastSentAt, "d MMM, h:mm a")}` : ""}</p>
              </div>
              <ActionForm action={sendNow}><input type="hidden" name="id" value={s.id} /><SubmitButton variant="secondary" className="h-8 px-3 text-xs" pendingText="Sending…">Send now</SubmitButton></ActionForm>
              <LinkButton href={`?edit=${s.id}`} variant="ghost" className="h-8 px-3 text-xs">Edit</LinkButton>
              <form action={deleteSchedule}><input type="hidden" name="id" value={s.id} /><ConfirmButton message="Stop and remove this scheduled report?" title="Remove" className="rounded p-1.5 text-muted hover:text-red-600"><Trash2 className="size-4" /></ConfirmButton></form>
            </li>
          ); })}</ul>
        )}
      </Card>
      {(sp.new || editing) && (
        <Drawer title={editing ? "Edit scheduled report" : "Schedule a report"} closeHref="/settings/scheduled-reports">
          <ActionForm action={saveSchedule} className="space-y-4">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <Field label="Report"><select name="report" defaultValue={editing?.report} className="input">{REPORTS.map((r) => <option key={r.key} value={r.key}>{r.label} — {r.about}</option>)}</select></Field>
            <Field label="How often" hint="Daily reports go every morning, weekly ones on Monday, monthly ones on the 1st."><select name="frequency" defaultValue={editing?.frequency ?? "weekly"} className="input">{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <fieldset className="rounded-lg border border-line p-3"><legend className="px-1 text-xs font-medium">Who gets it</legend>
              <div className="grid max-h-64 grid-cols-2 gap-1 overflow-y-auto">{people.map((p) => <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="recipients" value={p.id} defaultChecked={editing ? ids(editing.recipients).includes(p.id) : p.id === user.id} className="accent-navy-900" /> {p.name}</label>)}</div>
            </fieldset>
            {editing && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={editing.active} className="accent-navy-900" /> Active</label>}
            <SubmitButton className="w-full">Save</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}

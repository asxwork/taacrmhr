import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { APPROVAL_TYPES } from "@/lib/hr-shared";
import { EMPTY_WF, WF_TRIGGERS, wfConfig, type WfTrigger } from "@/lib/workflows";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { deleteWorkflow, saveWorkflow, toggleWorkflow } from "./actions";

export const metadata = { title: "Workflows" };

/** Words each trigger's messages can use. */
const VARS: Record<WfTrigger, string> = {
  "lead.created": "{title} (client), {owner}, {source}, {project}, {amount} (budget)",
  "deal.booked": "{title}, {owner}, {client}, {project}, {stage}, {amount}",
  "deal.won": "{title}, {owner}, {client}, {project}, {amount}, {commission}",
  "deal.lost": "{title}, {owner}, {client}, {amount}, {reason}",
  "expense.added": "{title}, {amount}, {by}, {category}, {account}",
  "request.submitted": "{title}, {employee}, {type}",
  "request.decided": "{title}, {employee}, {type}, {status}",
  "installment.overdue": "{title} (deal), {client}, {owner}, {amount} (still due), {due}, {days}, {instalment}",
  "late.repeat": "{title} / {employee}, {times}, {minutes}",
};
const hasAmount = (t: WfTrigger) => ["lead.created", "deal.booked", "deal.won", "deal.lost", "expense.added", "installment.overdue"].includes(t);
const onRecord = (t: WfTrigger) => ["lead.created", "deal.booked", "deal.won", "deal.lost", "installment.overdue"].includes(t);

/** Settings → Workflows (Super Admin): "when this happens, do that" for deals, instalments, expenses and HR. */
export default async function WorkflowsPage({ searchParams }: { searchParams: Promise<{ new?: string; edit?: string }> }) {
  const me = await requireUser();
  if (!me.isSuperAdmin) redirect("/no-access");
  const sp = await searchParams;
  const off = await disabledFeatures();
  const [list, users, roles, branches, sources, runs] = await Promise.all([
    db.workflow.findMany({ orderBy: { createdAt: "asc" } }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.role.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.branch.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.leadSource.findMany({ where: { active: true }, select: { name: true }, orderBy: { name: "asc" } }).catch(() => [] as { name: string }[]),
    db.workflowRun.findMany({ orderBy: { at: "desc" }, take: 30 }),
  ]);
  const editing = sp.edit ? list.find((w) => w.id === sp.edit) : null;
  const trigger = (editing?.trigger ?? sp.new) as WfTrigger | undefined;
  const valid = trigger && WF_TRIGGERS.some((t) => t.key === trigger) ? trigger : undefined;
  const cfg = editing ? wfConfig(editing.config) : EMPTY_WF;
  const c = cfg.conditions, a = cfg.actions;
  const names = new Map(list.map((w) => [w.id, w.name]));
  const typeOptions = valid === "lead.created" ? sources.map((s) => [s.name, s.name] as const) : valid?.startsWith("request.") ? Object.entries(APPROVAL_TYPES) : [];

  return (
    <>
      <PageHeader title="Workflows" description="When something happens in AMS, tell the right people, add a task or write a note — automatically. For leads there are also CRM → Lead rules (assigning, stages)." />
      {off.has("workflows") && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">Workflows are switched off, so none of these run. Switch them on in <Link href="/settings/features" className="font-medium underline">Apps &amp; features</Link>.</p>}

      {!valid && (
        <Card className="mb-6 p-5">
          <h2 className="mb-3 font-semibold">New workflow: when…</h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {WF_TRIGGERS.map((t) => (
              <Link key={t.key} href={`/settings/workflows?new=${t.key}`} className="rounded-xl border border-line p-3 hover:border-navy-900 hover:bg-canvas/50">
                <p className="font-medium">{t.label}</p><p className="text-xs text-muted">{t.hint}</p>
              </Link>
            ))}
          </div>
        </Card>
      )}

      {valid && (
        <Card className="mb-6 p-5">
          <div className="mb-4 flex items-center gap-3">
            <h2 className="font-semibold">{editing ? "Change workflow" : "New workflow"} · when {WF_TRIGGERS.find((t) => t.key === valid)!.label.toLowerCase()}</h2>
            <Link href="/settings/workflows" className="ml-auto text-sm text-muted hover:text-ink">Cancel</Link>
          </div>
          <ActionForm action={saveWorkflow} review={false} className="space-y-5">
            <input type="hidden" name="trigger" value={valid} />
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
              <Field label="Name"><input name="name" required defaultValue={editing?.name ?? ""} placeholder="e.g. Big deal closed → tell the owner" className="input" /></Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="active" defaultChecked={editing ? editing.active : true} className="size-4 accent-navy-900" /> On</label>
            </div>

            <fieldset className="rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-semibold">Only when</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {hasAmount(valid) && <Field label={valid === "lead.created" ? "Budget at least (PKR)" : valid === "installment.overdue" ? "Still due at least (PKR)" : "Amount at least (PKR)"} hint="Empty = any. 50 lakh, 1 crore…"><input name="minAmount" defaultValue={c.minAmount || ""} className="input" /></Field>}
                <Field label="Branch"><select name="branchId" defaultValue={c.branchId} className="input"><option value="">Any branch</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
                <Field label="Words" hint="Any of these words (comma between). Empty = any."><input name="words" defaultValue={c.words} placeholder="e.g. DHA, Emaar" className="input" /></Field>
                {valid === "installment.overdue" && <Field label="Overdue for at least (days)"><input name="days" type="number" min={0} defaultValue={c.days} className="input w-28" /></Field>}
                {valid === "late.repeat" && <Field label="Late at least (times this month)"><input name="times" type="number" min={1} max={31} defaultValue={c.times} className="input w-28" /></Field>}
                {valid === "request.decided" && <Field label="Decision"><select name="decision" defaultValue={c.decision} className="input"><option value="">Approved or rejected</option><option value="approved">Approved</option><option value="rejected">Rejected</option></select></Field>}
              </div>
              {typeOptions.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1.5 text-sm font-medium">{valid === "lead.created" ? "Sources" : "Request types"} <span className="font-normal text-muted">(none ticked = all)</span></p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">{typeOptions.map(([v, l]) => <label key={v} className="flex items-center gap-1.5"><input type="checkbox" name="types" value={v} defaultChecked={c.types.includes(v)} className="size-4 accent-navy-900" />{l}</label>)}</div>
                </div>
              )}
            </fieldset>

            <fieldset className="rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-semibold">Then</legend>
              <p className="mb-1.5 text-sm font-medium">Tell</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                {([["owner", valid.startsWith("request.") || valid === "late.repeat" ? "The employee" : valid === "expense.added" ? "Who added it" : "The record's owner (agent)"], ["manager", "Their line manager"], ["superadmins", "Super Admins"], ["boss", "The owner (Boss)"]] as const).map(([v, l]) => (
                  <label key={v} className="flex items-center gap-1.5"><input type="checkbox" name="notify" value={v} defaultChecked={a.notify.includes(v)} className="size-4 accent-navy-900" />{l}</label>
                ))}
                <label className="flex items-center gap-1.5"><input type="checkbox" name="email" defaultChecked={a.email} className="size-4 accent-navy-900" />Also by email</label>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Also these people" hint="Ctrl/Cmd-click for several."><select name="userIds" multiple defaultValue={a.userIds} className="input h-28">{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
                <Field label="Everyone with these roles"><select name="roleIds" multiple defaultValue={a.roleIds} className="input h-28">{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
                <Field label="Message title" hint="Empty = the trigger and the record's name."><input name="title" defaultValue={a.title} placeholder="e.g. 🎉 {owner} closed {title}: {amount}" className="input" /></Field>
                <Field label="Message"><textarea name="body" rows={2} defaultValue={a.body} className="input resize-y" /></Field>
                {onRecord(valid) && <>
                  <Field label="Add a task for the owner" hint="Empty = no task."><input name="task" defaultValue={a.task} placeholder="e.g. Call {client} about the overdue {amount}" className="input" /></Field>
                  <Field label="Task due in (hours)"><input name="taskHours" type="number" min={0} defaultValue={a.taskHours} className="input w-28" /></Field>
                  <Field label="Write a note on the record" hint="Empty = no note."><input name="note" defaultValue={a.note} className="input" /></Field>
                </>}
              </div>
              <p className="mt-3 text-xs text-muted">Words you can use: {VARS[valid]}</p>
            </fieldset>
            <SubmitButton>{editing ? "Save workflow" : "Add workflow"}</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-line bg-canvas/60 text-left text-xs text-muted"><tr>{["Workflow", "When", "Runs", "Last run", ""].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line">
            {list.length === 0 && <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">No workflows yet. Pick a &quot;when&quot; above to add one.</td></tr>}
            {list.map((w) => (
              <tr key={w.id} className={cn(!w.active && "opacity-60")}>
                <td className="px-3 py-2"><Link href={`/settings/workflows?edit=${w.id}`} className="font-medium hover:underline">{w.name}</Link> {!w.active && <Badge>Paused</Badge>}</td>
                <td className="px-3 py-2 text-muted">{WF_TRIGGERS.find((t) => t.key === w.trigger)?.label ?? w.trigger}</td>
                <td className="px-3 py-2 tabular-nums">{w.runs}</td>
                <td className="px-3 py-2 text-muted">{w.lastRunAt ? format(w.lastRunAt, "d MMM, h:mm a") : "—"}</td>
                <td className="px-3 py-2 text-right">
                  <form action={toggleWorkflow} className="inline"><input type="hidden" name="id" value={w.id} /><button className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-canvas">{w.active ? "Pause" : "Turn on"}</button></form>{" "}
                  <form action={deleteWorkflow} className="inline"><input type="hidden" name="id" value={w.id} /><button className="rounded-lg px-2.5 py-1 text-xs text-red-700 hover:bg-red-50">Delete</button></form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {runs.length > 0 && (
        <Card className="mt-6 p-0">
          <h2 className="border-b border-line px-4 py-3 font-semibold">Recent runs</h2>
          <ul className="divide-y divide-line text-sm">{runs.map((r) => <li key={r.id} className="flex gap-3 px-4 py-2"><span className="w-32 shrink-0 text-muted">{format(r.at, "d MMM, h:mm a")}</span><span className="font-medium">{names.get(r.workflowId) ?? "Deleted"}</span><span className="text-muted">{r.note}</span></li>)}</ul>
        </Card>
      )}
    </>
  );
}

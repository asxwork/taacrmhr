import { format } from "date-fns";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, PageHeader } from "@/components/ui";
import { leadCovers } from "@/lib/lead-cover";
import { giveBackNow, startLeaveCover } from "./actions";

export const metadata = { title: "Leave cover" };

/** Settings → CRM → Leave cover: an agent's open leads go to a colleague while they're on leave, and back after. */
export default async function LeaveCoverPage() {
  await requirePermission("settings.company", "edit");
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const dayStart = new Date(`${today}T00:00:00+05:00`);
  const [agents, covers, onLeave] = await Promise.all([
    db.user.findMany({ where: { active: true, ownedLeads: { some: {} } }, select: { id: true, name: true, _count: { select: { ownedLeads: { where: { convertedAt: null, status: { kind: "open" } } } } } }, orderBy: { name: "asc" } }),
    leadCovers(),
    db.leaveRequest.findMany({ where: { status: "approved", from: { lte: new Date(+dayStart + 86_400_000) }, to: { gte: dayStart } }, select: { to: true, employee: { select: { userId: true, fullName: true } } } }),
  ]);
  const all = await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const leaveIds = new Map(onLeave.filter((l) => l.employee.userId).map((l) => [l.employee.userId!, l.to]));

  return (
    <>
      <PageHeader title="Leave cover" description="When an agent goes on leave, give their open leads (and the calls planned on them) to a colleague. Tick “give back” and the leads still with the colleague return the day after the leave ends." />
      {leaveIds.size > 0 && (
        <Card className="mb-4 border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <b>On approved leave today:</b> {[...leaveIds.entries()].map(([id, to]) => { const a = agents.find((x) => x.id === id); return a ? `${a.name} (${a._count.ownedLeads} open leads, back after ${format(to, "d MMM")})` : null; }).filter(Boolean).join(" · ") || "no one with leads"}
        </Card>
      )}
      <Card className="mb-6 p-5">
        <ActionForm action={startLeaveCover} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Agent on leave">
            <select name="fromId" required className="input"><option value="">Choose…</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name} · {a._count.ownedLeads} open{leaveIds.has(a.id) ? " · on leave" : ""}</option>)}</select>
          </Field>
          <Field label="Who covers">
            <select name="toId" required className="input"><option value="">Choose…</option>{all.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </Field>
          <Field label="Last day of leave"><input type="date" name="until" required min={today} defaultValue={today} className="input" /></Field>
          <Field label="After the leave"><label className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" name="giveBack" defaultChecked className="size-4 accent-navy-900" /> Give the leads back</label></Field>
          <div className="sm:col-span-2 lg:col-span-4"><SubmitButton pendingText="Moving…">Move open leads</SubmitButton></div>
        </ActionForm>
      </Card>
      <h2 className="mb-2 font-display text-lg font-semibold">Covers</h2>
      <Card className="overflow-x-auto">
        {covers.length === 0 ? <p className="p-6 text-sm text-muted">No leave cover yet.</p> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2.5">Agent on leave</th><th className="px-4 py-2.5">Covered by</th><th className="px-4 py-2.5 text-right">Leads</th><th className="px-4 py-2.5">Until</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5" /></tr></thead>
            <tbody className="divide-y divide-line">
              {covers.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2.5 font-medium">{c.fromName}</td>
                  <td className="px-4 py-2.5">{c.toName}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c.leadIds.length}</td>
                  <td className="px-4 py-2.5 text-xs">{format(new Date(`${c.until}T12:00:00`), "d MMM yyyy")}<span className="block text-muted">by {c.byName}, {format(new Date(c.at), "d MMM")}</span></td>
                  <td className="px-4 py-2.5">{c.returnedAt ? <Badge tone="green">{c.returned ?? 0} given back {format(new Date(c.returnedAt), "d MMM")}</Badge> : c.giveBack ? <Badge tone="amber">Covering</Badge> : <Badge tone="neutral">Kept by {c.toName.split(" ")[0]}</Badge>}</td>
                  <td className="px-4 py-2.5 text-right">{!c.returnedAt && <form action={giveBackNow}><input type="hidden" name="id" value={c.id} /><button className="rounded-lg border border-line px-3 py-1 text-xs hover:bg-canvas">Give back now</button></form>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

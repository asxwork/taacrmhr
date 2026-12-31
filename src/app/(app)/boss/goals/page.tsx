import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { goalPlan } from "@/lib/goal-planner";
import { fmtPKR } from "@/lib/crm-shared";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveGoal } from "./actions";

export const metadata = { title: "Goal planner" };

const n1 = (v: number) => (v >= 10 ? Math.round(v).toString() : v.toFixed(1));

export default async function GoalsPage() {
  const user = await requireUser();
  if (!user.isBoss && !user.isSuperAdmin) redirect("/no-access");
  if ((await disabledFeatures()).has("boss-goals")) redirect("/boss");
  const p = await goalPlan();
  const g = p.goal;
  return (
    <>
      <PageHeader title={`Goal planner · ${p.quarter}`} description={`Set the commission goal for this quarter. AMS works back from the last 6 months to what the team and each agent need every working day. ${p.daysLeft} working days left (ends ${format(p.qEnd, "d MMM")}).`} />
      <Card className="mb-4 p-4">
        <ActionForm action={saveGoal} review={false} className="flex flex-wrap items-end gap-3">
          <label className="block"><span className="mb-1 block text-xs font-medium uppercase tracking-wide text-muted">Commission goal for {p.quarter} (PKR)</span>
            <input name="commission" defaultValue={g?.commission ?? ""} placeholder="e.g. 5 crore or 50000000" className="input w-64" /></label>
          <SubmitButton>Save goal</SubmitButton>
        </ActionForm>
      </Card>

      {g && (
        <Card className="mb-4 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-lg font-semibold">{fmtPKR(p.sofar.commission)} <span className="text-sm font-normal text-muted">of {fmtPKR(g.commission)}</span></p>
            {p.need && <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", p.need.onPace ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800")}>{p.need.onPace ? "On pace" : `Behind: by now it should be ${fmtPKR(p.need.expected)}`}</span>}
          </div>
          <div className="relative mt-3 h-3 overflow-hidden rounded-full bg-canvas">
            <div className="h-full rounded-full bg-emerald-600" style={{ width: `${p.pct}%` }} />
            <div className="absolute top-0 h-full w-0.5 bg-ink/60" style={{ left: `${p.elapsed}%` }} title="Where it should be by today" />
          </div>
          <p className="mt-1 text-xs text-muted">The line shows how much of the quarter has gone.</p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">What one deal takes (last 6 months)</h2>
          {p.hist.deals ? <ul className="space-y-1 text-sm">
            <li className="flex justify-between"><span>Commission per deal</span><b>{fmtPKR(p.perDeal.commission)}</b></li>
            <li className="flex justify-between"><span>Leads per deal</span><b>{n1(p.perDeal.leads)}</b></li>
            <li className="flex justify-between"><span>Site visits per deal</span><b>{n1(p.perDeal.visits)}</b></li>
            <li className="flex justify-between"><span>Calls per deal</span><b>{n1(p.perDeal.calls)}</b></li>
            <li className="pt-1 text-xs text-muted">From {p.hist.deals} closed deals, {p.hist.leads} leads, {p.hist.visits} visits, {p.hist.calls} calls.</li>
          </ul> : <p className="text-sm text-muted">No closed deals with commission in the last 6 months, so there&apos;s nothing to work back from yet.</p>}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">To reach the goal</h2>
          {!g ? <p className="text-sm text-muted">Set a goal above.</p> : !p.need ? <p className="text-sm text-muted">Needs closed deals with commission in the last 6 months to work it out.</p> : p.need.deals === 0 ? <p className="text-sm font-medium text-emerald-700">Goal reached. 🎉</p> : (
            <>
              <p className="text-sm">The team still needs <b>{p.need.deals} deals</b>, about {p.need.visits} site visits, {p.need.calls} calls and {p.need.leads} leads.</p>
              {(p.need.perAgentDay.calls > 250 || p.need.perAgentDay.visits > 6) && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Not reachable at the current rates with {p.daysLeft} working day{p.daysLeft === 1 ? "" : "s"} and {p.agents} agent{p.agents === 1 ? "" : "s"} left: it needs more agents, bigger deals or a smaller goal. Set next quarter&apos;s goal early to plan it.</p>}
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Each agent, every working day ({p.agents} agents)</p>
              <div className="mt-1 grid grid-cols-4 gap-2 text-center">
                {([["Calls", p.need.perAgentDay.calls], ["Visits", p.need.perAgentDay.visits], ["Leads", p.need.perAgentDay.leads], ["Deals", p.need.perAgentDay.deals]] as const).map(([l, v]) => (
                  <div key={l} className="rounded-lg bg-canvas p-2"><p className="text-lg font-semibold">{n1(v)}</p><p className="text-xs text-muted">{l}</p></div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>

      <Card className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-3 py-2">Agent · this quarter</th><th className="px-3 py-2 text-right">Calls</th><th className="px-3 py-2 text-right">Visits</th><th className="px-3 py-2 text-right">Leads</th><th className="px-3 py-2 text-right">Deals</th><th className="px-3 py-2 text-right">Commission</th></tr></thead>
          <tbody>{p.perAgent.sort((a, b) => b.commission - a.commission).map((a) => (
            <tr key={a.id} className="border-t border-line"><td className="px-3 py-2">{a.name}</td><td className="px-3 py-2 text-right">{a.calls}</td><td className="px-3 py-2 text-right">{a.visits}</td><td className="px-3 py-2 text-right">{a.leads}</td><td className="px-3 py-2 text-right">{a.deals}</td><td className="px-3 py-2 text-right font-medium">{fmtPKR(a.commission)}</td></tr>
          ))}</tbody>
        </table>
      </Card>
    </>
  );
}

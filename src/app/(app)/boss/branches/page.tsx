import Link from "@/components/link";
import { redirect } from "next/navigation";
import { addMonths, format, startOfDay, startOfMonth, subDays } from "date-fns";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { branchCompare, type BranchRow } from "@/lib/branch-compare";
import { fmtPKR } from "@/lib/crm-shared";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveBranchTarget } from "./actions";

export const metadata = { title: "Branches" };

const PERIODS = { month: "This month", last: "Last month", "7": "Last 7 days", today: "Today" } as const;
type Period = keyof typeof PERIODS;

function span(p: Period) {
  const now = new Date();
  if (p === "today") return { from: startOfDay(now), to: now };
  if (p === "7") return { from: startOfDay(subDays(now, 6)), to: now };
  if (p === "last") { const from = startOfMonth(addMonths(now, -1)); return { from, to: startOfMonth(now) }; }
  return { from: startOfMonth(now), to: now };
}

function Bar({ value, target, label, money }: { value: number; target?: number; label: string; money?: boolean }) {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  const show = (n: number) => (money ? fmtPKR(n) : n.toLocaleString("en-PK"));
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs"><span className="text-muted">{label}</span><span className="tabular-nums"><b className="text-sm text-ink">{show(value)}</b>{target ? <span className="text-muted"> / {show(target)}</span> : null}</span></div>
      {target ? <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", pct >= 100 ? "bg-emerald-600" : pct >= 60 ? "bg-navy-900" : "bg-amber-500")} style={{ width: `${pct}%` }} /></div> : null}
    </div>
  );
}

/** Boss → Branches: DHA, Bahadurabad (BHD) and any other office side by side, with monthly targets. */
export default async function BranchesPage({ searchParams }: { searchParams: Promise<{ p?: string; edit?: string }> }) {
  const user = await requireUser();
  if (!user.isBoss && !user.isSuperAdmin) redirect("/no-access");
  if ((await disabledFeatures()).has("boss-branches")) redirect("/boss");
  const sp = await searchParams;
  const p: Period = (sp.p && sp.p in PERIODS ? sp.p : "month") as Period;
  const { from, to } = span(p);
  const rows = await branchCompare(from, to);
  // Targets are monthly: shown against this month and last month only.
  const monthly = p === "month" || p === "last";
  const cols: [string, (r: BranchRow) => string | number][] = [
    ["Staff", (r) => r.people], ["In today", (r) => (r.present === null ? "—" : r.present)], ["New leads", (r) => r.leads], ["Contacted", (r) => r.contacted],
    ["Calls", (r) => r.calls], ["Connected", (r) => r.connected], ["Visits", (r) => r.visits], ["Meetings", (r) => r.meetings],
    ["Deals booked", (r) => r.dealsBooked], ["Booked value", (r) => fmtPKR(r.bookedValue)], ["Closed", (r) => r.won], ["Commission", (r) => fmtPKR(r.commission)], ["Branch spending", (r) => fmtPKR(r.spent)],
  ];
  return (
    <>
      <PageHeader title="Branches" description={`Each office side by side, ${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}. Work counts for the office of the person who did it (their branch in Settings → Users); spending is the branch cash holders' approved expenses.`} />
      <div className="mb-4 flex flex-wrap gap-1.5 text-sm">
        {(Object.keys(PERIODS) as Period[]).map((k) => <Link key={k} href={`/boss/branches?p=${k}`} className={cn("rounded-full border px-3 py-1", k === p ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{PERIODS[k]}</Link>)}
      </div>
      {rows.length === 0 && <Card className="p-6 text-sm text-muted">No branches yet. Add them in <Link href="/settings/company" className="underline">Settings → Company &amp; branches</Link> (e.g. Bahadurabad, code BHD) and set each person&apos;s branch in Users.</Card>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {rows.map((r) => (
          <Card key={r.id} className="p-5">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-lg font-semibold">{r.name}</h2><span className="rounded bg-canvas px-1.5 py-0.5 text-xs font-medium text-muted">{r.code}</span>
              <span className="ml-auto text-xs text-muted">{r.people} staff{r.present !== null ? ` · ${r.present} in today` : ""}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-5 gap-y-3">
              <Bar label="New leads" value={r.leads} target={monthly ? r.target?.leads : undefined} />
              <Bar label="Site visits" value={r.visits} target={monthly ? r.target?.visits : undefined} />
              <Bar label="Deals booked" value={r.dealsBooked} target={monthly ? r.target?.deals : undefined} />
              <Bar label="Commission (closed)" value={r.commission} target={monthly ? r.target?.commission : undefined} money />
            </div>
            <p className="mt-3 text-xs text-muted">{r.calls} calls ({r.connected} connected) · {r.meetings} meetings · {r.contacted} of {r.leads} leads contacted{r.spent ? ` · spent ${fmtPKR(r.spent)}` : ""}</p>
            {r.agents.length > 0 && (
              <div className="mt-3 border-t border-line pt-2">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Busiest people</p>
                <ul className="space-y-0.5 text-sm">{r.agents.slice(0, 5).map((a) => <li key={a.id} className="flex justify-between gap-2"><span className="truncate">{a.name}</span><span className="shrink-0 tabular-nums text-muted">{a.calls} calls · {a.visits} visits{a.deals ? ` · ${a.deals} deals` : ""}</span></li>)}</ul>
              </div>
            )}
            <details className="mt-3 border-t border-line pt-2" open={sp.edit === r.id}>
              <summary className="cursor-pointer text-xs font-medium text-navy-900">Monthly targets</summary>
              <ActionForm action={saveBranchTarget} review={false} className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <input type="hidden" name="branchId" value={r.id} />
                <label>New leads<input name="leads" type="number" min={0} defaultValue={r.target?.leads || ""} className="input mt-0.5" /></label>
                <label>Site visits<input name="visits" type="number" min={0} defaultValue={r.target?.visits || ""} className="input mt-0.5" /></label>
                <label>Deals booked<input name="deals" type="number" min={0} defaultValue={r.target?.deals || ""} className="input mt-0.5" /></label>
                <label>Commission (PKR)<input name="commission" defaultValue={r.target?.commission || ""} placeholder="e.g. 50 lakh" className="input mt-0.5" /></label>
                <div className="col-span-2"><SubmitButton>Save {r.code} targets</SubmitButton></div>
              </ActionForm>
            </details>
          </Card>
        ))}
      </div>

      {rows.length > 1 && (
        <Card className="mt-6 overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-line bg-canvas/60 text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">Compare</th>{rows.map((r) => <th key={r.id} className="px-3 py-2 text-right font-medium">{r.name}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {cols.map(([label, get]) => (
                <tr key={label}><td className="px-3 py-1.5 text-muted">{label}</td>{rows.map((r) => <td key={r.id} className="px-3 py-1.5 text-right tabular-nums">{get(r)}</td>)}</tr>
              ))}
              <tr><td className="px-3 py-1.5 text-muted">Calls per person</td>{rows.map((r) => <td key={r.id} className="px-3 py-1.5 text-right tabular-nums">{r.people ? (r.calls / r.people).toFixed(1) : "—"}</td>)}</tr>
              <tr><td className="px-3 py-1.5 text-muted">Lead → deal</td>{rows.map((r) => <td key={r.id} className="px-3 py-1.5 text-right tabular-nums">{r.leads ? `${((r.dealsBooked / r.leads) * 100).toFixed(1)}%` : "—"}</td>)}</tr>
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}

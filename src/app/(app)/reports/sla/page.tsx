import Link from "@/components/link";
import { subDays } from "date-fns";
import { requirePermission } from "@/lib/permissions";
import { disabledFeatures } from "@/lib/features";
import { responseTimes, slaMinutes } from "@/lib/lead-sla";
import { usersInScope } from "@/lib/crm";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";
import { saveSlaMinutes } from "./actions";

export const metadata = { title: "Response time" };
const fmtMin = (m: number | null) => (m == null ? "—" : m < 60 ? `${m} min` : m < 1440 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m / 1440)} days`);

/** Reports → Response time: how fast each agent first contacts new leads, against the SLA minutes. */
export default async function SlaReport({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await requirePermission("reports.crm");
  const days = Math.min(90, Math.max(1, Number((await searchParams).days) || 7));
  const [mins, off, mine] = await Promise.all([slaMinutes(), disabledFeatures(), usersInScope(user, "reports.crm", "view")]);
  const allowed = new Set(mine.map((u) => u.id));
  const rows = (await responseTimes(subDays(new Date(), days), new Date())).filter((r) => user.isSuperAdmin || allowed.has(r.agentId));
  const by = new Map<string, { name: string; n: number; within: number; contacted: number; total: number }>();
  for (const r of rows) {
    const a = by.get(r.agentId) ?? { name: r.agent, n: 0, within: 0, contacted: 0, total: 0 };
    a.n++; if (r.minutes != null) { a.contacted++; a.total += r.minutes; if (r.minutes <= mins) a.within++; }
    by.set(r.agentId, a);
  }
  const late = rows.filter((r) => r.minutes == null || r.minutes > mins).sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 50);
  return (
    <>
      <PageHeader title="Response time" description={`How fast new leads get their first call, message or meeting. Target: within ${mins} minutes.`} />
      {off.has("crm-sla") && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm">The alerts are <b>off</b> (not live yet). Switch on &ldquo;Leads: response time (SLA)&rdquo; in Settings → Company → Apps &amp; features when you want agents and managers told about late leads. This report works either way.</p>}
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {[1, 7, 30].map((d) => <Link key={d} href={`/reports/sla?days=${d}`} className={cn("rounded-full border px-3 py-1", d === days ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{d === 1 ? "Today" : `Last ${d} days`}</Link>)}
        {user.isSuperAdmin && (
          <ActionForm action={saveSlaMinutes} className="ml-auto flex items-center gap-2">
            <label className="text-muted">Target</label><input name="minutes" defaultValue={mins} inputMode="numeric" className="input h-8 w-20 text-center" /><span className="text-muted">min</span>
            <SubmitButton variant="secondary" pendingText="…">Save</SubmitButton>
          </ActionForm>
        )}
      </div>
      {by.size === 0 ? <Card><EmptyState title="No new leads in this period" /></Card> : (
        <>
          <Card className="mb-6 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{["Agent", "New leads", "Contacted", `Within ${mins} min`, "Average first response"].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {[...by.values()].sort((a, b) => b.within / b.n - a.within / a.n).map((a) => {
                  const pct = Math.round((a.within / a.n) * 100);
                  return (
                    <tr key={a.name}>
                      <td className="px-4 py-2.5 font-medium">{a.name}</td>
                      <td className="px-4 py-2.5 tabular-nums">{a.n}</td>
                      <td className="px-4 py-2.5 tabular-nums">{a.contacted}</td>
                      <td className={cn("px-4 py-2.5 font-semibold tabular-nums", pct >= 80 ? "text-emerald-700" : pct >= 50 ? "text-amber-700" : "text-red-600")}>{pct}%</td>
                      <td className="px-4 py-2.5 tabular-nums">{fmtMin(a.contacted ? Math.round(a.total / a.contacted) : null)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <h2 className="mb-2 font-medium">Late or not contacted yet</h2>
          <Card className="divide-y divide-line">
            {late.length === 0 ? <p className="px-4 py-4 text-sm text-muted">None. Every new lead was contacted in time.</p> : late.map((r) => (
              <Link key={r.id} href={`/crm/leads/${r.id}`} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm hover:bg-canvas">
                <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                <span className="text-xs text-muted">{r.agent} · {fmtDate(r.createdAt)}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", r.minutes == null ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800")}>{r.minutes == null ? "Not contacted" : `after ${fmtMin(r.minutes)}`}</span>
              </Link>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

import Link from "@/components/link";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { KIND_LABEL, LIMIT, TYPES, loadHrChangeLog, type SP } from "@/lib/hr-change-log";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";

export const metadata = { title: "HR change log" };

/** Super Admin only: every change anyone made in HR — attendance edits with before / after, salary, payroll and profile changes. */
export default async function HrChangeLogPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/hr");
  const sp = await searchParams;
  const { rows, people, from, to } = await loadHrChangeLog(sp);
  // Who changed the most in this period (by hand).
  const byWho = new Map<string, { name: string; att: number; pay: number; hr: number }>();
  for (const r of rows) {
    if (r.who === "System") continue;
    const w = byWho.get(r.who) ?? { name: r.who, att: 0, pay: 0, hr: 0 };
    if (r.type === "attendance") w.att++; else if (r.type === "payroll") w.pay++; else w.hr++;
    byWho.set(r.who, w);
  }
  const leaders = [...byWho.values()].sort((a, b) => b.att + b.pay + b.hr - (a.att + a.pay + a.hr)).slice(0, 6);
  const qs = new URLSearchParams(Object.entries({ from: format(from, "yyyy-MM-dd"), to: format(to, "yyyy-MM-dd"), by: sp.by, type: sp.type, q: sp.q, all: sp.all }).filter(([, v]) => v) as [string, string][]);

  return (
    <>
      <PageHeader title="HR change log" description="Everything anyone changed in HR: check-in / check-out edits with what it was before, deleted or moved punches, approved corrections, salary, payroll, leave and profile changes. Only Super Admins can see this page."
        actions={<a href={`/api/export/hr-change-log?${qs}`} className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas">Download Excel</a>} />

      <AutoFilterForm className="mb-4 flex flex-wrap items-center gap-2">
        <input type="date" name="from" defaultValue={format(from, "yyyy-MM-dd")} className="input h-9 w-40" aria-label="From" />
        <input type="date" name="to" defaultValue={format(to, "yyyy-MM-dd")} className="input h-9 w-40" aria-label="To" />
        <select name="by" defaultValue={sp.by ?? ""} className="input h-9 w-48" aria-label="Changed by">
          <option value="">Anyone</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select name="type" defaultValue={sp.type ?? ""} className="input h-9 w-56" aria-label="What changed">
          <option value="">Everything</option>
          {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input name="q" defaultValue={sp.q ?? ""} placeholder="Employee or word…" className="input h-9 w-48" />
        <label className="flex items-center gap-1.5 text-sm text-muted"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} /> Also self check-ins & imports</label>
      </AutoFilterForm>

      {leaders.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {leaders.map((w) => {
            const id = rows.find((r) => r.who === w.name)?.whoId;
            return (
              <Link key={w.name} href={`/hr/change-log?${new URLSearchParams({ ...Object.fromEntries(qs), ...(id ? { by: id } : {}) })}`} className="rounded-xl border border-line bg-surface p-3 shadow-xs hover:bg-canvas">
                <p className="truncate text-sm font-medium">{w.name}</p>
                <p className="mt-1 text-xs text-muted">{w.att} attendance · {w.pay} payroll · {w.hr} HR</p>
              </Link>
            );
          })}
        </div>
      )}

      <Card className="overflow-hidden">
        {rows.length === 0 ? <EmptyState title="No changes in this period" /> : (
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const k = KIND_LABEL[r.kind] ?? [r.kind, "neutral" as const];
              return (
                <li key={r.id} className="flex gap-3 px-4 py-3 text-sm">
                  <div className="w-36 shrink-0 text-xs text-muted">
                    <p className="tabular-nums">{format(r.at, "d MMM yyyy, h:mm a")}</p>
                    <p className="mt-1 flex flex-wrap gap-1"><Badge tone={k[1]}>{k[0]}</Badge></p>
                    <p className="mt-1">{TYPES.find(([t]) => t === r.type)![1].split(" (")[0]}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    {r.employee && <p><b className="font-medium">{r.employee}</b>{r.day && <span className="text-muted"> · {format(r.day, "EEE d MMM")}</span>}</p>}
                    <p className="break-words text-ink/85">{r.summary}</p>
                    {(r.before || r.after) && (
                      <div className="mt-1.5 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        {r.before && <pre className="whitespace-pre-wrap rounded-md bg-red-500/5 p-2 font-sans">{`Before\n${r.before}`}</pre>}
                        {r.after && <pre className="whitespace-pre-wrap rounded-md bg-emerald-500/5 p-2 font-sans">{`After\n${r.after}`}</pre>}
                      </div>
                    )}
                    <p className="mt-0.5 text-xs text-muted">By <b className="font-medium text-ink/80">{r.who}</b></p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {rows.length >= LIMIT && <p className="border-t border-line px-4 py-3 text-xs text-muted">Showing the latest {LIMIT}. Narrow the dates or pick a person to see the rest.</p>}
      </Card>
    </>
  );
}

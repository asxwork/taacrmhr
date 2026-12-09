import Link from "next/link";
import type { StrengthData } from "@/lib/attendance-templates-shared";
import { cn } from "@/lib/utils";

const PILL: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  sky: "bg-sky-50 text-sky-700 ring-sky-200",
  slate: "bg-canvas text-muted ring-line",
};

function Pill({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", PILL[tone] ?? PILL.slate)}>{children}</span>;
}

/** Department / Shift Wise Strength: tiles, shift chips, then one card per department. */
export function StrengthView({ data }: { data: StrengthData }) {
  const all = data.groups.flatMap((g) => g.rows);
  const t = data.groups.reduce((a, g) => ({ total: a.total + g.total, present: a.present + g.present, late: a.late + g.late, absent: a.absent + g.absent, leave: a.leave + g.leave, off: a.off + g.off }), { total: 0, present: 0, late: 0, absent: 0, leave: 0, off: 0 });
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  if (!all.length) return <p className="p-8 text-center text-sm text-muted">Nobody matches these filters.</p>;

  return (
    <div className="space-y-5 p-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {([["Strength", t.total, "text-ink"], ["Present", t.present, "text-emerald-600"], ["Late", t.late, "text-amber-600"], ["Absent", t.absent, "text-red-600"], ["On leave", t.leave, "text-blue-600"], ["Day off", t.off, "text-muted"]] as const).map(([k, v, c]) => (
          <div key={k} className="rounded-xl border border-line bg-surface px-3 py-2.5">
            <p className="text-[11px] text-muted">{k}</p>
            <p className={cn("text-2xl font-semibold tabular-nums leading-tight", c)}>{v}</p>
            {k !== "Strength" && <p className="text-[10px] text-muted">{pct(v, t.total)}%</p>}
          </div>
        ))}
      </div>

      {data.shifts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.shifts.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-xs">
              <span className="font-medium">{s.name}</span>
              <span className="tabular-nums text-muted">{s.present}/{s.total} in</span>
              <span className="h-1.5 w-12 overflow-hidden rounded-full bg-canvas"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct(s.present, s.total)}%` }} /></span>
            </span>
          ))}
        </div>
      )}

      {data.groups.map((g) => (
        <section key={g.department} className="overflow-hidden rounded-xl border border-line">
          <header className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-canvas px-4 py-2.5">
            <h3 className="font-semibold">{g.department}</h3>
            <span className="text-xs text-muted">{g.total} people</span>
            <div className="flex h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-surface" title={`Present ${g.present} · Absent ${g.absent} · Leave ${g.leave} · Off ${g.off}`}>
              <span className="bg-emerald-500" style={{ width: `${pct(g.present, g.total)}%` }} />
              <span className="bg-red-400" style={{ width: `${pct(g.absent, g.total)}%` }} />
              <span className="bg-blue-400" style={{ width: `${pct(g.leave, g.total)}%` }} />
              <span className="bg-slate-300" style={{ width: `${pct(g.off, g.total)}%` }} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Pill tone="green">{g.present} present</Pill>
              {g.late > 0 && <Pill tone="amber">{g.late} late</Pill>}
              {g.absent > 0 && <Pill tone="red">{g.absent} absent</Pill>}
              {g.leave > 0 && <Pill tone="blue">{g.leave} leave</Pill>}
            </div>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="text-left text-[11px] uppercase tracking-wide text-muted">
                <tr className="border-b border-line">
                  {["Code", "Name", "Designation", "Shift", "Time in", "In status", "Time out", "Out status", "Worked"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0 hover:bg-canvas/60">
                    <td className="px-3 py-2 tabular-nums text-muted">{r.code}</td>
                    <td className="px-3 py-2"><Link href={`/hr/attendance?view=people&sheet=${r.id}&month=${data.date.slice(0, 7)}`} className="font-medium hover:underline">{r.name}</Link>{r.father && <span className="block text-[11px] text-muted">s/o {r.father}</span>}</td>
                    <td className="px-3 py-2">{r.designation}</td>
                    <td className="px-3 py-2"><span className="block">{r.shift}</span>{r.expIn && <span className="text-[11px] text-muted">{r.expIn} – {r.expOut}</span>}</td>
                    <td className="px-3 py-2 tabular-nums">{r.checkIn}</td>
                    <td className="px-3 py-2"><Pill tone={r.inTone}>{r.inStatus}</Pill></td>
                    <td className="px-3 py-2 tabular-nums">{r.checkOut}</td>
                    <td className="px-3 py-2"><Pill tone={r.outTone}>{r.outStatus}</Pill></td>
                    <td className="px-3 py-2 tabular-nums">{r.worked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

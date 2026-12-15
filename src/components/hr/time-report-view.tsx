import Link from "@/components/link";
import { Clock, Hourglass, TimerReset, UserX, Zap } from "lucide-react";
import { Card, EmptyState } from "@/components/ui";
import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";
import type { timeReportData } from "@/lib/attendance-reports";

type Data = Awaited<ReturnType<typeof timeReportData>>;
const hm = (m: number | null) => (m == null ? "—" : `${String(Math.floor(m / 60) % 12 || 12)}:${String(m % 60).padStart(2, "0")} ${m >= 720 ? "pm" : "am"}`);
const hrs = (m: number) => (m >= 60 ? `${Math.round((m / 60) * 10) / 10}h` : `${m}m`);

/** Attendance → Reports → Time, the modern way: company totals on top, then one row per person with a bar. */
export function TimeReportView({ data, sort, sortHref }: { data: Data; sort: string; sortHref: (s: string) => string }) {
  const t = data.totals;
  const list = [...data.people].sort((a, b) => sort === "late" ? b.lateMin - a.lateMin : sort === "absent" ? b.absent - a.absent : sort === "overtime" ? b.overtimeMin - a.overtimeMin : sort === "hours" ? b.workedMin - a.workedMin : a.name.localeCompare(b.name));
  const tiles: [string, string, typeof Clock, string][] = [
    ["Average check-in", hm(t.avgIn), Clock, "text-navy-900"],
    ["On time", t.onTimePct == null ? "—" : `${t.onTimePct}%`, Zap, (t.onTimePct ?? 100) >= 85 ? "text-emerald-700" : "text-amber-700"],
    ["Minutes late", t.lateMin.toLocaleString(), TimerReset, t.lateMin ? "text-amber-700" : "text-muted"],
    ["Absent days", String(t.absent), UserX, t.absent ? "text-red-600" : "text-muted"],
    ["Overtime", hrs(t.overtimeMin), Hourglass, "text-sky-700"],
  ];
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        {tiles.map(([k, v, Icon, c]) => (
          <Card key={k} className="p-4"><div className="flex items-center gap-2 text-xs text-muted"><Icon className="size-3.5" /> {k}</div><div className={cn("mt-1.5 text-2xl font-semibold tabular-nums", c)}>{v}</div></Card>
        ))}
      </div>
      {list.length === 0 ? <Card><EmptyState title="Nobody in this period" /></Card> : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-2.5 text-xs">
            <span className="mr-1 text-muted">Sort:</span>
            {([["name", "Name"], ["late", "Most late"], ["absent", "Most absent"], ["hours", "Most hours"], ["overtime", "Overtime"]] as const).map(([k, l]) => (
              <Link key={k} href={sortHref(k)} scroll={false} className={cn("rounded-full px-2.5 py-1", sort === k ? "bg-navy-900 text-white" : "text-muted hover:bg-canvas hover:text-ink")}>{l}</Link>
            ))}
            <span className="ml-auto flex items-center gap-3 text-muted">
              <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-emerald-500" /> on time</span>
              <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-amber-400" /> late</span>
              <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-sky-400" /> leave</span>
              <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-red-500" /> absent</span>
            </span>
          </div>
          <ul className="divide-y divide-line">
            {list.map((p) => {
              const total = p.present + p.late + p.leave + p.absent || 1;
              const w = (n: number) => `${(n / total) * 100}%`;
              return (
                <li key={p.id} className="grid grid-cols-1 items-center gap-3 px-4 py-3 text-sm md:grid-cols-[minmax(12rem,1.3fr)_minmax(10rem,1.4fr)_repeat(4,minmax(4.5rem,0.6fr))]">
                  <div className="flex min-w-0 items-center gap-3">
                    <PersonAvatar name={p.name} photo={p.photo} className="size-9 text-xs" />
                    <div className="min-w-0"><Link href={`/hr/employees/${p.id}`} className="block truncate font-medium hover:underline">{p.name}</Link><span className="block truncate text-xs text-muted">{[p.code, p.dept].filter(Boolean).join(" · ")}</span></div>
                  </div>
                  <div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-black/5">
                      <div className="bg-emerald-500" style={{ width: w(p.present) }} /><div className="bg-amber-400" style={{ width: w(p.late) }} /><div className="bg-sky-400" style={{ width: w(p.leave) }} /><div className="bg-red-500" style={{ width: w(p.absent) }} />
                    </div>
                    <p className="mt-1 text-[11px] text-muted">{p.present + p.late} days in · {p.late} late · {p.leave} leave · {p.absent} absent</p>
                  </div>
                  <Stat label="Avg in" value={hm(p.avgIn)} />
                  <Stat label="Late" value={p.lateMin ? `${p.lateMin}m` : "—"} tone={p.lateMin > 60 ? "text-amber-700" : undefined} />
                  <Stat label="Worked" value={hrs(p.workedMin)} />
                  <Stat label="Overtime" value={p.overtimeMin ? hrs(p.overtimeMin) : "—"} tone={p.overtimeMin ? "text-sky-700" : undefined} />
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="md:text-right"><span className="text-[11px] text-muted md:hidden">{label} </span><span className={cn("font-semibold tabular-nums", tone)}>{value}</span><span className="hidden text-[11px] text-muted md:block">{label}</span></div>;
}

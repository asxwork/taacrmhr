import Link from "@/components/link";
import { format, startOfDay, startOfMonth, subDays } from "date-fns";
import { CalendarCheck, Plane, Receipt, Target } from "lucide-react";
import { db } from "@/lib/db";
import { loadAttendance } from "@/lib/attendance";
import { balancesFor } from "@/lib/leave";
import { overallPct, targetProgress } from "@/lib/targets";
import { fmtPKR } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";

/** My Space → "My month": attendance so far, leave left, last payslip and targets, on one card. */
export async function MyMonth({ employeeId, userId }: { employeeId: string; userId: string }) {
  const now = new Date();
  const from = startOfMonth(now);
  const yday = subDays(startOfDay(now), 1);
  const month = format(now, "yyyy-MM");
  const [att, balances, slip, targets] = await Promise.all([
    yday >= from ? loadAttendance([employeeId], from, yday).then((m) => m.get(employeeId) ?? []) : Promise.resolve([]),
    balancesFor(employeeId).catch(() => []),
    db.payslip.findFirst({ where: { employeeId, run: { status: { not: "draft" } } }, orderBy: { run: { month: "desc" } }, select: { id: true, net: true, run: { select: { month: true } } } }),
    targetProgress([userId], month).then((m) => m.get(userId)).catch(() => undefined),
  ]);
  const due = att.filter((d) => !["weekend", "holiday", "leave", "upcoming"].includes(d.status) && !d.exempt);
  const present = due.filter((d) => ["present", "late", "missing"].includes(d.status)).length + due.filter((d) => d.status === "half").length * 0.5;
  const late = due.filter((d) => d.status === "late").length;
  const pct = due.length ? Math.round((present / due.length) * 100) : null;
  const leaves = balances.filter((b) => !b.unlimited && b.entitled > 0).slice(0, 2);
  const tPct = targets ? overallPct(targets) : null;

  const tile = (Icon: typeof Plane, label: string, value: React.ReactNode, sub: React.ReactNode, href: string, tone = "text-ink") => (
    <Link href={href} className="rounded-xl border border-line bg-surface p-3 transition hover:border-navy-900/30 hover:shadow-sm">
      <p className="flex items-center gap-1.5 text-xs text-muted"><Icon className="size-3.5" />{label}</p>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums", tone)}>{value}</p>
      <p className="mt-0.5 truncate text-xs text-muted">{sub}</p>
    </Link>
  );
  return (
    <section className="mb-5">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">My month · {format(now, "MMMM")}</h2>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tile(CalendarCheck, "Attendance", pct == null ? "—" : `${pct}%`, due.length ? `${present} of ${due.length} work days${late ? ` · ${late} late` : ""}` : "No work days yet", "/me/attendance", pct != null && pct < 85 ? "text-red-600" : "text-ink")}
        {tile(Plane, "Leave left", leaves.length ? leaves.map((b) => b.available).join(" · ") : "—", leaves.length ? leaves.map((b) => b.type.name).join(" · ") : "No leave types", "/me/leave")}
        {tile(Receipt, "Last payslip", slip ? fmtPKR(slip.net) : "—", slip ? format(new Date(`${slip.run.month}-01`), "MMMM yyyy") : "None yet", slip ? `/payslips/${slip.id}` : "/me/payslips")}
        {tile(Target, "Targets", tPct == null ? "—" : `${tPct}%`, targets && tPct != null ? `${targets.actual.calls}/${targets.target.calls || "–"} calls · ${targets.actual.deals}/${targets.target.deals || "–"} deals` : "No target set", "/me/performance", tPct != null && tPct >= 100 ? "text-emerald-700" : "text-ink")}
      </div>
    </section>
  );
}

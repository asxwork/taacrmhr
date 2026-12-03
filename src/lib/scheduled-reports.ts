// Scheduled reports: a report emailed by itself every morning, Monday or 1st of the month to chosen people
// (Settings → Scheduled reports). Each email has the report's summary and a button to open it in AMS. A recipient
// only gets reports their role lets them see. Server only.
import { addMonths, endOfMonth, format, startOfMonth } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { APP_URL } from "./notify";
import { loadUserById, type SessionUser } from "./auth";
import { can } from "./permissions";

type Report = { key: string; label: string; about: string; module: string; frequencies: ("daily" | "weekly" | "monthly")[]; build: () => Promise<{ subject: string; text: string; link: string }> };
const pk = (n: number | null | undefined) => `Rs ${Math.round(n ?? 0).toLocaleString("en-PK")}`;

export const REPORTS: Report[] = [
  { key: "crm-daily", label: "Daily leads report", about: "Yesterday's leads, who got them, contacted, still waiting", module: "reports.crm", frequencies: ["daily"],
    build: async () => {
      const { dailyLeadsReport, dailyLeadsText, yesterdayPk } = await import("./daily-leads-report");
      const r = await dailyLeadsReport({}, yesterdayPk());
      const sales = await (await import("./sales-people")).salesPeopleIds();
      r.agents = r.agents.filter((a) => a.id === "none" || sales.has(a.id));
      return { subject: `Daily leads report — ${yesterdayPk()}`, text: dailyLeadsText(r), link: `/reports/daily?date=${yesterdayPk()}` };
    } },
  { key: "crm-weekly", label: "Weekly CRM report", about: "Last week: leads, conversion, sources, agents", module: "reports.crm", frequencies: ["weekly"],
    build: async () => {
      const { periodReport, periodReportText } = await import("./period-report");
      const r = await periodReport({}, "week", 1);
      const sales = await (await import("./sales-people")).salesPeopleIds(); r.agents = r.agents.filter((a) => sales.has(a.id));
      return { subject: "Weekly CRM report", text: periodReportText(r, "week"), link: "/reports/weekly?span=week&back=1" };
    } },
  { key: "crm-monthly", label: "Monthly CRM report", about: "Last month: leads, conversion, sources, agents", module: "reports.crm", frequencies: ["monthly"],
    build: async () => {
      const { periodReport, periodReportText } = await import("./period-report");
      const r = await periodReport({}, "month", 1);
      const sales = await (await import("./sales-people")).salesPeopleIds(); r.agents = r.agents.filter((a) => sales.has(a.id));
      return { subject: "Monthly CRM report", text: periodReportText(r, "month"), link: "/reports/weekly?span=month&back=1" };
    } },
  { key: "deals-monthly", label: "Monthly deals report", about: "Last month: bookings, closings, cancellations, commission per agent", module: "crm.deals", frequencies: ["monthly"],
    build: async () => {
      const from = startOfMonth(addMonths(new Date(), -1)), to = endOfMonth(from);
      const sel = { value: true, commissionAmount: true, owner: { select: { name: true } } } as const;
      const [booked, closed, cancelled] = await Promise.all([
        db.deal.count({ where: { createdAt: { gte: from, lte: to }, stage: { retired: false } } }),
        db.deal.findMany({ where: { closedAt: { gte: from, lte: to }, stage: { kind: "won" } }, select: sel }),
        db.deal.count({ where: { closedAt: { gte: from, lte: to }, stage: { kind: "lost" } } }),
      ]);
      const by = new Map<string, number>(); for (const d of closed) by.set(d.owner?.name ?? "Unassigned", (by.get(d.owner?.name ?? "Unassigned") ?? 0) + 1);
      const text = [`🤝 Deals — ${format(from, "MMMM yyyy")}`, "", `New bookings: ${booked}`, `Closed: ${closed.length} · ${pk(closed.reduce((a, d) => a + (d.value ?? 0), 0))} · commission ${pk(closed.reduce((a, d) => a + (d.commissionAmount ?? 0), 0))}`, `Cancelled: ${cancelled}`, "", ...[...by.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `• ${n}: ${c} closed`)].join("\n");
      return { subject: `Deals report — ${format(from, "MMMM yyyy")}`, text, link: `/crm/deals/report?m=${format(from, "yyyy-MM")}` };
    } },
  { key: "finance-weekly", label: "Weekly spending", about: "Last 7 days: spent, by category, bills missing", module: "finance", frequencies: ["weekly"],
    build: async () => finText(new Date(Date.now() - 7 * 86_400_000), new Date(), "Last 7 days", "/finance/report") },
  { key: "finance-monthly", label: "Monthly finance report", about: "Last month: spent vs the month before, by category, money in, bills missing", module: "finance", frequencies: ["monthly"],
    build: async () => { const from = startOfMonth(addMonths(new Date(), -1)); return finText(from, endOfMonth(from), format(from, "MMMM yyyy"), `/finance/report?month=${format(from, "yyyy-MM")}`); } },
  { key: "hr-accounts", label: "Employee accounts", about: "What employees owe (advances, loans) and the biggest balances", module: "hr.payroll", frequencies: ["monthly", "weekly"],
    build: async () => {
      const { accountBalances } = await import("./employee-accounts");
      const bal = await accountBalances();
      const emps = new Map((await db.employee.findMany({ where: { id: { in: [...bal.keys()] } }, select: { id: true, fullName: true } })).map((e) => [e.id, e.fullName]));
      const rows = [...bal.entries()].filter(([, v]) => Math.abs(v) >= 1).sort((a, b) => b[1] - a[1]);
      const owed = rows.filter(([, v]) => v > 0).reduce((a, [, v]) => a + v, 0);
      return { subject: "Employee accounts", text: [`👥 Employee accounts — ${format(new Date(), "d MMM yyyy")}`, "", `Employees owe the company: ${pk(owed)} (${rows.filter(([, v]) => v > 0).length} people)`, "", ...rows.slice(0, 15).map(([id, v]) => `• ${emps.get(id) ?? "—"}: ${pk(Math.abs(v))} ${v > 0 ? "owed" : "to be paid to them"}`)].join("\n"), link: "/hr/payroll/accounts" };
    } },
];
export const reportOf = (k: string) => REPORTS.find((r) => r.key === k);

async function finText(from: Date, to: Date, label: string, link: string) {
  const { companyExpense } = await import("./finance");
  const w = (extra: Prisma.FinEntryWhereInput) => companyExpense({ date: { gte: from, lte: to }, ...extra });
  const [byCat, total, noBill, income, cats] = await Promise.all([
    db.finEntry.groupBy({ by: ["categoryId"], where: w({}), _sum: { amount: true } }),
    db.finEntry.aggregate({ where: w({}), _sum: { amount: true }, _count: true }),
    db.finEntry.aggregate({ where: w({ receipt: null, proofs: { none: {} } }), _sum: { amount: true }, _count: true }),
    db.finEntry.aggregate({ where: { kind: "in", status: "approved", personal: false, date: { gte: from, lte: to } }, _sum: { amount: true } }),
    db.finCategory.findMany({ select: { id: true, name: true, parentId: true } }),
  ]);
  const top = (id: string | null) => { let c = cats.find((x) => x.id === id); while (c?.parentId) c = cats.find((x) => x.id === c!.parentId); return c?.name ?? "No category"; };
  const m = new Map<string, number>(); for (const r of byCat) m.set(top(r.categoryId), (m.get(top(r.categoryId)) ?? 0) + (r._sum.amount ?? 0));
  const text = [`💰 Finance — ${label}`, "", `Spent: ${pk(total._sum.amount)} (${total._count} expenses)`, `Money in: ${pk(income._sum.amount)}`, noBill._count ? `⚠️ ${noBill._count} expenses (${pk(noBill._sum.amount)}) have no bill` : "✅ Every expense has a bill", "", "By category:", ...[...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, v]) => `• ${n}: ${pk(v)}`)].join("\n");
  return { subject: `Finance report — ${label}`, text, link };
}

const recipientsOf = (s: { recipients: string }) => { try { const v = JSON.parse(s.recipients); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };

/** Sends one schedule now (also "Send now" in Settings). Returns how many people got it. */
export async function sendSchedule(id: string) {
  const s = await db.reportSchedule.findUnique({ where: { id } });
  const r = s && reportOf(s.report);
  if (!s || !r) return 0;
  const { sendMail, smtpConfigured } = await import("./mail");
  const { notify } = await import("./notify");
  const built = await r.build();
  let n = 0;
  for (const uid of recipientsOf(s)) {
    const u: SessionUser | null = await loadUserById(uid).catch(() => null);
    if (!u || !(u.isSuperAdmin || can(u, r.module))) continue;
    const body = `${built.text}\n\nOpen the full report: ${APP_URL()}${built.link}`;
    const email = (await db.user.findUnique({ where: { id: uid }, select: { email: true } }))?.email;
    if (smtpConfigured() && email && !email.endsWith(".local")) await sendMail(email, built.subject, body, { userId: uid }).catch(() => {});
    await notify(uid, built.subject, { body: built.text.split("\n").slice(0, 6).join("\n"), link: built.link, watch: true }).catch(() => {});
    n++;
  }
  await db.reportSchedule.update({ where: { id }, data: { lastSentAt: new Date() } });
  return n;
}

/** Daily job: daily ones every morning, weekly ones on Monday, monthly ones on the 1st (once a day each). */
export async function runScheduledReports(now = new Date()) {
  const due = (f: string) => f === "daily" || (f === "weekly" && now.getDay() === 1) || (f === "monthly" && now.getDate() === 1);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  let sent = 0;
  for (const s of await db.reportSchedule.findMany({ where: { active: true } })) {
    if (!due(s.frequency) || (s.lastSentAt && s.lastSentAt >= today)) continue;
    sent += await sendSchedule(s.id).catch((e) => { console.error("Scheduled report failed:", s.report, e); return 0; });
  }
  return sent;
}

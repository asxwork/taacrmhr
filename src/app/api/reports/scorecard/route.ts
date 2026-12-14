import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { endOfMonth, format, parse, startOfMonth, subMonths } from "date-fns";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { usersInScope } from "@/lib/crm";
import { agentPerformance, agentScore } from "@/lib/agent-reports";

const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;

/**
 * Monthly agent scorecard PDF: /api/reports/scorecard?agent=<id>&month=yyyy-MM (default last month). The agent
 * themselves, or someone whose CRM reports include them. One page: leads, speed, follow-ups, calls, visits, deals,
 * commission, target and call quality.
 */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Not found", { status: 404 });
  const sp = new URL(req.url).searchParams;
  const agentId = sp.get("agent") || user.id;
  if (agentId !== user.id) {
    if (!can(user, "reports.crm")) return new Response("Not found", { status: 404 });
    const mine = await usersInScope(user, "reports.crm", "view");
    if (!user.isSuperAdmin && !mine.some((u) => u.id === agentId)) return new Response("Not found", { status: 404 });
  }
  const m = sp.get("month");
  const month = m && /^\d{4}-\d{2}$/.test(m) ? parse(m, "yyyy-MM", new Date()) : startOfMonth(subMonths(new Date(), 1));
  const from = startOfMonth(month), to = endOfMonth(month), key = format(month, "yyyy-MM");
  const agent = await db.user.findUnique({ where: { id: agentId }, select: { name: true, title: true } });
  if (!agent) return new Response("Not found", { status: 404 });
  const [rows, won, visits, target, reviews, company] = await Promise.all([
    agentPerformance(from, to),
    db.deal.findMany({ where: { ownerId: agentId, closedAt: { gte: from, lte: to }, stage: { kind: "won" } }, select: { value: true, commissionAmount: true, commissionPct: true } }),
    db.activity.count({ where: { ownerId: agentId, type: "visit", doneAt: { gte: from, lte: to } } }),
    db.salesTarget.findUnique({ where: { userId_month: { userId: agentId, month: key } } }),
    db.callReview.aggregate({ where: { agentId, createdAt: { gte: from, lte: to } }, _avg: { score: true }, _count: true }),
    db.setting.findUnique({ where: { key: "company.name" } }).then((s) => s?.value || "The Advisor Associates"),
  ]);
  const r = rows.find((x) => x.id === agentId);
  const value = won.reduce((s, d) => s + (d.value ?? 0), 0);
  const commission = won.reduce((s, d) => s + (d.commissionAmount ?? (d.value && d.commissionPct ? (d.value * d.commissionPct) / 100 : 0)), 0);
  const score = r ? agentScore(r) : null;

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const [font, bold] = await Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  const navy = rgb(0.06, 0.12, 0.25), grey = rgb(0.42, 0.44, 0.48), gold = rgb(0.83, 0.65, 0.17);
  const safe = (t: string) => t.replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
  page.drawRectangle({ x: 0, y: 772, width: 595, height: 70, color: navy });
  page.drawText(safe(company.toUpperCase()), { x: 40, y: 815, size: 10, font: bold, color: gold });
  page.drawText(safe(`${agent.name} - scorecard`), { x: 40, y: 790, size: 20, font: bold, color: rgb(1, 1, 1) });
  page.drawText(safe(format(month, "MMMM yyyy")), { x: 440, y: 792, size: 12, font, color: rgb(1, 1, 1) });
  if (score != null) {
    page.drawCircle({ x: 505, y: 700, size: 42, color: score >= 70 ? rgb(0.06, 0.6, 0.4) : score >= 50 ? rgb(0.9, 0.6, 0.1) : rgb(0.85, 0.2, 0.2) });
    page.drawText(String(score), { x: score >= 100 ? 482 : 490, y: 692, size: 24, font: bold, color: rgb(1, 1, 1) });
    page.drawText("Score", { x: 491, y: 640, size: 9, font, color: grey });
  }
  const tiles: [string, string][] = [
    ["New leads", String(r?.newLeads ?? 0)], ["Contacted", `${r?.contactedNew ?? 0}`], ["First response", r?.avgFirstResponseH == null ? "-" : r.avgFirstResponseH < 1 ? `${Math.round(r.avgFirstResponseH * 60)} min` : `${r.avgFirstResponseH.toFixed(1)} h`],
    ["Calls", String(r?.calls ?? 0)], ["Site visits", String(visits)], ["Deals closed", String(won.length)],
    ["Deal value", pkr(value)], ["Commission", pkr(commission)], ["Call quality", reviews._count ? `${Math.round(reviews._avg.score ?? 0)}/100` : "-"],
  ];
  tiles.forEach(([k, v], i) => {
    const x = 40 + (i % 3) * 140, y = 720 - Math.floor(i / 3) * 62;
    page.drawRectangle({ x, y: y - 14, width: 130, height: 52, color: rgb(0.95, 0.96, 0.98) });
    page.drawText(safe(k), { x: x + 10, y: y + 22, size: 8, font, color: grey });
    page.drawText(safe(v), { x: x + 10, y: y, size: 15, font: bold, color: navy });
  });
  let y = 510;
  const line = (k: string, v: string) => { page.drawText(safe(k), { x: 40, y, size: 10, font, color: grey }); page.drawText(safe(v), { x: 260, y, size: 10, font: bold, color: rgb(0.1, 0.1, 0.12) }); y -= 18; };
  page.drawText("Follow-up discipline", { x: 40, y, size: 12, font: bold, color: navy }); y -= 22;
  line("Follow-ups due in the month", String(r?.followUpsDue ?? 0));
  line("Done on time / late", `${r?.onTime ?? 0} / ${r?.late ?? 0}`);
  line("Overdue right now", String(r?.overdueNow ?? 0));
  line("Open leads with no next step", String(r?.noNextStep ?? 0));
  line("Leads never contacted", String(r?.neverContacted ?? 0));
  line("Open leads", String(r?.open ?? 0));
  if (target) {
    y -= 10; page.drawText("Target", { x: 40, y, size: 12, font: bold, color: navy }); y -= 22;
    const t = (k: string, done: number, goal: number, money = false) => { if (goal > 0) line(k, `${money ? pkr(done) : done} of ${money ? pkr(goal) : goal} (${Math.round((done / goal) * 100)}%)`); };
    t("Calls", r?.calls ?? 0, target.calls); t("Site visits", visits, target.visits); t("Deals", won.length, target.deals); t("Deal value", value, target.wonValue, true);
  }
  page.drawText(safe(`Made in AMS on ${format(new Date(), "d MMM yyyy")}`), { x: 40, y: 30, size: 7, font, color: grey });
  const bytes = await pdf.save();
  return new Response(Buffer.from(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${safe(agent.name).replace(/[^\w\s-]/g, "")} scorecard ${key}.pdf"` } });
}

// CRM → Reports → Daily leads: one Karachi day (yesterday by default) — leads received, who they were assigned to,
// which ones the agent contacted (any call / WhatsApp / note / meeting by them, or moved out of New Request) and
// which are still sitting in New Request untouched. Shown as a dashboard, copied for WhatsApp, or downloaded as Excel.
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { pkDay } from "./call-daily";

export type DailyLead = { id: string; number: number | null; name: string; source: string; owner: string; ownerId: string | null; status: string; contacted: boolean; stillNew: boolean; createdAt: Date };
export type DailyAgentRow = { id: string; name: string; assigned: number; contacted: number; stillNew: number; leads: DailyLead[]; shuffled: number; shuffledContacted: number };

/** "yyyy-MM-dd" for yesterday in Karachi. */
export const yesterdayPk = () => pkDay(new Date(Date.now() - 86_400_000)).date;

export async function dailyLeadsReport(scope: Prisma.LeadWhereInput, date: string) {
  const day = pkDay(new Date(`${date}T12:00:00+05:00`));
  const rows = await db.lead.findMany({
    where: { ...scope, createdAt: { gte: day.start, lte: day.end } },
    select: { id: true, number: true, name: true, ownerId: true, owner: { select: { name: true } }, source: { select: { name: true } }, status: { select: { name: true, systemKey: true, kind: true } }, createdAt: true },
    orderBy: { createdAt: "asc" },
  });
  // Contacted: the assigned agent did something on the lead (any activity by them, any time since it arrived).
  const acts = rows.length ? await db.activity.findMany({ where: { leadId: { in: rows.map((r) => r.id) }, type: { not: "system" } }, select: { leadId: true, ownerId: true, createdById: true } }) : [];
  const touched = new Set(acts.filter((a) => { const l = rows.find((r) => r.id === a.leadId); return l && (a.createdById === l.ownerId || a.ownerId === l.ownerId); }).map((a) => a.leadId!));
  const leads: DailyLead[] = rows.map((r) => {
    const isNew = r.status.systemKey === "new" || /^new request$/i.test(r.status.name);
    const contacted = touched.has(r.id) || !isNew;
    return { id: r.id, number: r.number, name: r.name, source: r.source?.name ?? "No source", owner: r.owner?.name ?? "Unassigned", ownerId: r.ownerId, status: r.status.name, contacted, stillNew: isNew && !touched.has(r.id), createdAt: r.createdAt };
  });
  const byAgent = new Map<string, DailyAgentRow>();
  for (const l of leads) {
    const k = l.ownerId ?? "none";
    const a = byAgent.get(k) ?? { id: k, name: l.owner, assigned: 0, contacted: 0, stillNew: 0, leads: [], shuffled: 0, shuffledContacted: 0 };
    a.assigned++; if (l.contacted) a.contacted++; if (l.stillNew) a.stillNew++; a.leads.push(l);
    byAgent.set(k, a);
  }
  // Shuffled that day: old leads handed to a new agent, counted in their own column (not as new leads).
  const { shuffledReport } = await import("./shuffled-report");
  const shuffled = await shuffledReport(scope, day.start, day.end);
  for (const sa of shuffled.agents) {
    const a = byAgent.get(sa.id) ?? { id: sa.id, name: sa.name, assigned: 0, contacted: 0, stillNew: 0, leads: [], shuffled: 0, shuffledContacted: 0 };
    a.shuffled = sa.got; a.shuffledContacted = sa.contacted; byAgent.set(sa.id, a);
  }
  // That day's history across all leads in scope: reassignments (from → to, by whom) and stage updates per person.
  const dayEvents = await db.leadEvent.findMany({ where: { at: { gte: day.start, lte: day.end }, kind: { in: ["assigned", "stage"] } }, orderBy: { at: "asc" }, take: 5000 });
  const leadName = new Map(dayEvents.length ? (await db.lead.findMany({ where: { ...scope, id: { in: [...new Set(dayEvents.map((e) => e.leadId))] } }, select: { id: true, name: true } })).map((l) => [l.id, l.name] as const) : []);
  const reassigned = dayEvents.filter((e) => e.kind === "assigned" && e.fromId && leadName.has(e.leadId)).map((e) => ({ leadId: e.leadId, lead: leadName.get(e.leadId)!, from: e.fromName ?? "—", to: e.toName ?? "Nobody", by: e.byName ?? "System", at: e.at }));
  const stageBy = new Map<string, number>();
  for (const e of dayEvents) if (e.kind === "stage" && leadName.has(e.leadId)) stageBy.set(e.byName ?? "System", (stageBy.get(e.byName ?? "System") ?? 0) + 1);
  const sources = new Map<string, number>();
  for (const l of leads) sources.set(l.source, (sources.get(l.source) ?? 0) + 1);
  const hours = Array.from({ length: 24 }, () => 0);
  for (const l of leads) hours[new Date(+l.createdAt + 5 * 3_600_000).getUTCHours()]!++;
  return {
    date, total: leads.length, contacted: leads.filter((l) => l.contacted).length, stillNew: leads.filter((l) => l.stillNew).length,
    agents: [...byAgent.values()].sort((a, b) => b.assigned - a.assigned),
    sources: [...sources.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
    hours, leads, reassigned, shuffled,
    stageUpdates: [...stageBy.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
  };
}
export type DailyLeadsReport = Awaited<ReturnType<typeof dailyLeadsReport>>;

const dayLabel = (date: string) => new Date(`${date}T12:00:00+05:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

/** The report as WhatsApp text (*bold*): short and plain — the numbers, each agent on one line, who still waits. */
export function dailyLeadsText(r: DailyLeadsReport) {
  const pct = (a: number, b: number) => (b ? ` (${Math.round((a / b) * 100)}%)` : "");
  const waiting = r.agents.filter((a) => a.stillNew);
  return [
    `*Daily leads report*`,
    `${dayLabel(r.date)}`,
    "",
    `📥 Leads received: *${r.total}*`,
    `✅ Contacted: *${r.contacted}*${pct(r.contacted, r.total)}`,
    `⏳ Not contacted yet: *${r.stillNew}*`,
    ...(r.shuffled.total ? [`🔀 Shuffled leads: *${r.shuffled.total}* (contacted ${r.shuffled.contacted})`] : []),
    "",
    "*By agent* (leads · contacted)",
    ...r.agents.filter((a) => a.assigned).map((a) => `• ${a.name}: ${a.assigned} · ${a.contacted}${a.stillNew ? `  (${a.stillNew} waiting)` : " ✅"}`),
    ...(r.shuffled.total ? ["", "*Shuffled leads by agent* (got · contacted)", ...r.agents.filter((a) => a.shuffled).map((a) => `• ${a.name}: ${a.shuffled} · ${a.shuffledContacted}`)] : []),
    ...(waiting.length ? ["", "*Still waiting for a call*", ...waiting.map((a) => `• ${a.name}: ${a.leads.filter((l) => l.stillNew).map((l) => l.name).slice(0, 6).join(", ")}${a.stillNew > 6 ? ` +${a.stillNew - 6} more` : ""}`)] : []),
    ...(r.sources.length ? ["", `*Sources:* ${r.sources.slice(0, 6).map((s) => `${s.name} ${s.n}`).join(" · ")}`] : []),
  ].join("\n");
}

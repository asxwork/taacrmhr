// Site visits report (Leads → Site visits → Copy, and Reports → Site visits): the visits of a day / week / month —
// done, planned and missed — per agent, as a dashboard and as WhatsApp text. Client NAMES only: phone numbers are never
// put in the text that gets forwarded. Server only.
import type { Prisma } from "@prisma/client";
import { db } from "./db";

export type VisitRow = { id: string; agentId: string | null; agent: string; client: string; project: string | null; place: string | null; at: Date | null; state: "done" | "planned" | "missed"; gps: boolean; note: string | null };

const PK = 5 * 3_600_000;
/** Karachi day bounds for "yyyy-MM-dd". */
export const pkStart = (d: string) => new Date(Date.parse(`${d}T00:00:00+05:00`));
export const pkToday = () => new Date(Date.now() + PK).toISOString().slice(0, 10);

export async function visitsReport(scope: Prisma.ActivityWhereInput, from: Date, to: Date) {
  const rows = await db.activity.findMany({
    where: { AND: [scope, { type: "visit", archivedAt: null }, { OR: [{ doneAt: { gte: from, lt: to } }, { checkInAt: { gte: from, lt: to } }, { doneAt: null, dueAt: { gte: from, lt: to } }] }] },
    select: { id: true, subject: true, dueAt: true, doneAt: true, checkInAt: true, clientName: true, clientNote: true, meetPlace: true, ownerId: true, owner: { select: { name: true } }, lead: { select: { name: true, project: { select: { name: true } } } } },
    orderBy: [{ dueAt: "asc" }, { doneAt: "asc" }], take: 2000,
  });
  const now = new Date();
  const visits: VisitRow[] = rows.map((v) => {
    const at = v.checkInAt ?? v.doneAt ?? v.dueAt;
    const state: VisitRow["state"] = v.doneAt || v.checkInAt ? "done" : v.dueAt && v.dueAt < now ? "missed" : "planned";
    // The place from the subject ("Site visit · Emaar Oceanfront with …") when there's no project.
    const fromSubject = v.subject.replace(/^Site visit( · )?/, "").replace(/ with .*$/, "").trim() || null;
    return { id: v.id, agentId: v.ownerId, agent: v.owner?.name ?? "—", client: v.lead?.name ?? v.clientName ?? "Client", project: v.lead?.project?.name ?? fromSubject, place: v.meetPlace && v.meetPlace !== "Pinned location" ? v.meetPlace : null, at, state, gps: !!v.checkInAt, note: v.clientNote };
  }).sort((a, b) => +(a.at ?? 0) - +(b.at ?? 0));
  const agents = [...visits.reduce((m, v) => { const k = v.agentId ?? "-"; const a = m.get(k) ?? { id: k, name: v.agent, done: 0, planned: 0, missed: 0, gps: 0, visits: [] as VisitRow[] }; a[v.state]++; if (v.gps) a.gps++; a.visits.push(v); m.set(k, a); return m; }, new Map<string, { id: string; name: string; done: number; planned: number; missed: number; gps: number; visits: VisitRow[] }>()).values()]
    .sort((a, b) => b.done - a.done || b.planned - a.planned);
  const count = (s: VisitRow["state"]) => visits.filter((v) => v.state === s).length;
  const projects = [...visits.reduce((m, v) => (v.project ? m.set(v.project, (m.get(v.project) ?? 0) + 1) : m), new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  return { visits, agents, done: count("done"), planned: count("planned"), missed: count("missed"), gps: visits.filter((v) => v.gps).length, projects };
}
export type VisitsReport = Awaited<ReturnType<typeof visitsReport>>;

const t = (d: Date | null) => (d ? new Date(+d + PK).toISOString().slice(11, 16).replace(/^(\d\d):(\d\d)$/, (_, h, m) => `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "am" : "pm"}`) : "");
const day = (d: Date | null) => (d ? new Date(+d + PK).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "");

/** WhatsApp text (*bold*): totals, then each agent's visits — time, client name, project, meeting point, how it went. */
export function visitsText(r: VisitsReport, title: string, multiDay = false) {
  const mark = { done: "✅", planned: "🗓️", missed: "⚠️" } as const;
  return [
    `*Site visits report*`,
    title,
    "",
    `✅ Done: *${r.done}*${r.gps ? ` (${r.gps} with GPS check-in)` : ""}`,
    `🗓️ Planned: *${r.planned}*`,
    ...(r.missed ? [`⚠️ Missed / not updated: *${r.missed}*`] : []),
    ...r.agents.flatMap((a) => ["", `*${a.name}* (${a.done} done${a.planned ? ` · ${a.planned} planned` : ""}${a.missed ? ` · ${a.missed} missed` : ""})`,
      ...a.visits.map((v) => `${mark[v.state]} ${multiDay ? `${day(v.at)} ` : ""}${t(v.at)} — ${v.client}${v.project ? ` · ${v.project}` : ""}${v.place ? ` · ${v.place}` : ""}`)]),
    ...(r.projects.length ? ["", `*Projects:* ${r.projects.slice(0, 6).map(([n, c]) => `${n} ${c}`).join(" · ")}`] : []),
  ].join("\n");
}

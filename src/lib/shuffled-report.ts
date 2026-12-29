// Shuffled leads: old leads given to a new agent by a Reshuffle (they're counted apart from the day's new leads).
// For each agent: how many they got, how many they've contacted since (their own call / WhatsApp / note / meeting, or a
// stage move by them), how many moved forward, converted or were closed, and how many still sit untouched.
import type { Prisma } from "@prisma/client";
import { db } from "./db";

export type ShuffledLead = {
  id: string; number: number | null; name: string; owner: string; ownerId: string | null; from: string | null; status: string; kind: string;
  source: string; location: string | null; shuffledAt: Date; times: number; contacted: boolean; contactedAt: Date | null; moved: boolean;
};
export type ShuffledAgent = { id: string; name: string; got: number; contacted: number; untouched: number; moved: number; converted: number; closed: number; avgHours: number | null; leads: ShuffledLead[] };

export async function shuffledReport(scope: Prisma.LeadWhereInput, from: Date, to: Date) {
  const rows = await db.lead.findMany({
    where: { ...scope, reshuffledAt: { gte: from, lte: to } },
    select: { id: true, number: true, name: true, ownerId: true, owner: { select: { name: true } }, location: true, reshuffledAt: true, reshuffleCount: true, source: { select: { name: true } }, status: { select: { name: true, kind: true } } },
    orderBy: { reshuffledAt: "desc" }, take: 5000,
  });
  const ids = rows.map((r) => r.id);
  const [acts, events] = ids.length ? await Promise.all([
    db.activity.findMany({ where: { leadId: { in: ids }, type: { notIn: ["system"] } }, select: { leadId: true, createdById: true, createdAt: true, doneAt: true } }),
    db.leadEvent.findMany({ where: { leadId: { in: ids }, kind: { in: ["assigned", "stage"] } }, select: { leadId: true, kind: true, fromName: true, toId: true, byId: true, at: true }, orderBy: { at: "asc" } }),
  ]) : [[], []];
  const leads: ShuffledLead[] = rows.map((r) => {
    const at = r.reshuffledAt!;
    const mine = (by: string | null) => !!r.ownerId && by === r.ownerId;
    const touches = [
      ...acts.filter((a) => a.leadId === r.id && mine(a.createdById) && a.createdAt >= at).map((a) => a.createdAt),
      ...events.filter((e) => e.leadId === r.id && e.kind === "stage" && mine(e.byId) && e.at >= at).map((e) => e.at),
    ].sort((a, b) => +a - +b);
    // Who had it before: the hand-over to the current agent at (or just after) the reshuffle.
    const handover = events.filter((e) => e.leadId === r.id && e.kind === "assigned" && e.toId === r.ownerId && Math.abs(+e.at - +at) < 10 * 60_000).pop();
    const moved = events.some((e) => e.leadId === r.id && e.kind === "stage" && e.at >= at && mine(e.byId));
    return {
      id: r.id, number: r.number, name: r.name, owner: r.owner?.name ?? "Unassigned", ownerId: r.ownerId, from: handover?.fromName ?? null,
      status: r.status.name, kind: r.status.kind, source: r.source?.name ?? "No source", location: r.location, shuffledAt: at, times: r.reshuffleCount ?? 1,
      contacted: touches.length > 0, contactedAt: touches[0] ?? null, moved,
    };
  });
  const by = new Map<string, ShuffledAgent>();
  for (const l of leads) {
    const k = l.ownerId ?? "none";
    const a = by.get(k) ?? { id: k, name: l.owner, got: 0, contacted: 0, untouched: 0, moved: 0, converted: 0, closed: 0, avgHours: null, leads: [] };
    a.got++; if (l.contacted) a.contacted++; else a.untouched++; if (l.moved) a.moved++;
    if (l.kind === "converted") a.converted++; if (l.kind === "junk") a.closed++;
    a.leads.push(l); by.set(k, a);
  }
  for (const a of by.values()) {
    const hrs = a.leads.filter((l) => l.contactedAt).map((l) => (+l.contactedAt! - +l.shuffledAt) / 3_600_000);
    a.avgHours = hrs.length ? Math.round((hrs.reduce((s, h) => s + h, 0) / hrs.length) * 10) / 10 : null;
  }
  const stages = new Map<string, number>();
  for (const l of leads) stages.set(l.status, (stages.get(l.status) ?? 0) + 1);
  const sum = (f: (a: ShuffledAgent) => number) => [...by.values()].reduce((s, a) => s + f(a), 0);
  return {
    total: leads.length, contacted: sum((a) => a.contacted), untouched: sum((a) => a.untouched), moved: sum((a) => a.moved), converted: sum((a) => a.converted), closed: sum((a) => a.closed),
    agents: [...by.values()].sort((a, b) => b.got - a.got),
    stages: [...stages.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n })),
    leads,
  };
}
export type ShuffledReport = Awaited<ReturnType<typeof shuffledReport>>;

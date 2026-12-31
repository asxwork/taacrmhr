// Branches side by side (DHA head office, Bahadurabad "BHD", …) for the owner: each office's people, leads, calls,
// visits, deals, commission, spending and attendance today, against that office's monthly targets. Work counts for
// the office of the person who did it (their branch in Users); leads and deals also count by their own branch.
import { startOfDay } from "date-fns";
import { db } from "./db";

export const BRANCH_TARGETS_KEY = "boss.branchTargets";
export type BranchTarget = { leads: number; visits: number; deals: number; commission: number };
export type BranchRow = {
  id: string; name: string; code: string; people: number; present: number | null;
  leads: number; contacted: number; calls: number; connected: number; visits: number; meetings: number;
  dealsBooked: number; bookedValue: number; won: number; commission: number; spent: number;
  target: BranchTarget | null; agents: { id: string; name: string; calls: number; visits: number; deals: number }[];
};

export async function branchTargets(): Promise<Record<string, BranchTarget>> {
  const s = await db.setting.findUnique({ where: { key: BRANCH_TARGETS_KEY } });
  try { return s ? JSON.parse(s.value) : {}; } catch { return {}; }
}

export async function branchCompare(from: Date, to: Date): Promise<BranchRow[]> {
  const span = { gte: from, lt: to };
  const [branches, users, targets] = await Promise.all([
    db.branch.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true, branchId: true, isSuperAdmin: true } }),
    branchTargets(),
  ]);
  const branchOf = new Map(users.map((u) => [u.id, u.branchId]));
  const [leads, calls, acts, deals, spend] = await Promise.all([
    db.lead.findMany({ where: { createdAt: span }, select: { branchId: true, ownerId: true, status: { select: { kind: true, sortOrder: true } } } }),
    db.callLog.findMany({ where: { startedAt: span }, select: { agentId: true, durationSec: true } }),
    db.activity.findMany({ where: { type: { in: ["visit", "meeting"] }, doneAt: span }, select: { ownerId: true, type: true, branchId: true } }),
    db.deal.findMany({ where: { OR: [{ createdAt: span }, { closedAt: span }] }, select: { branchId: true, ownerId: true, createdAt: true, closedAt: true, value: true, commissionAmount: true, stage: { select: { kind: true } } } }),
    db.finEntry.findMany({ where: { status: "approved", kind: "out", date: span, account: { branch: { not: null } } }, select: { amount: true, account: { select: { branch: true } } } }),
  ]);
  const firstOrder = (await db.leadStatus.findFirst({ where: { active: true }, orderBy: { sortOrder: "asc" }, select: { sortOrder: true } }))?.sortOrder ?? 0;
  // Attendance today per office (only when the period includes today).
  const today = startOfDay(new Date());
  const presentBy = new Map<string, number>();
  let attendanceShown = false;
  if (to > today) {
    attendanceShown = true;
    const emps = await db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, branchId: true } }).catch(() => []);
    const { loadAttendance } = await import("./attendance");
    const att = await loadAttendance(emps.map((e) => e.id), today, new Date()).catch(() => new Map());
    for (const e of emps) {
      const d = (att.get(e.id) ?? []) as { checkIn?: Date | null; status?: string }[];
      if (e.branchId && d.some((x) => x.checkIn || x.status === "present" || x.status === "late")) presentBy.set(e.branchId, (presentBy.get(e.branchId) ?? 0) + 1);
    }
  }
  const empCount = new Map<string, number>();
  for (const e of await db.employee.groupBy({ by: ["branchId"], where: { status: { not: "left" } }, _count: true }).catch(() => [] as { branchId: string | null; _count: number }[])) if (e.branchId) empCount.set(e.branchId, e._count);

  return branches.map((b) => {
    const mine = (uid: string | null | undefined) => !!uid && branchOf.get(uid) === b.id;
    const L = leads.filter((l) => l.branchId === b.id || (!l.branchId && mine(l.ownerId)));
    const C = calls.filter((c) => mine(c.agentId));
    const A = acts.filter((a) => a.branchId === b.id || (!a.branchId && mine(a.ownerId)));
    const D = deals.filter((d) => d.branchId === b.id || (!d.branchId && mine(d.ownerId)));
    const booked = D.filter((d) => d.createdAt >= from && d.createdAt < to);
    const won = D.filter((d) => d.stage?.kind === "won" && d.closedAt && d.closedAt >= from && d.closedAt < to);
    const people = users.filter((u) => u.branchId === b.id && !u.isSuperAdmin);
    const agents = people.map((p) => ({
      id: p.id, name: p.name,
      calls: C.filter((c) => c.agentId === p.id).length,
      visits: A.filter((a) => a.ownerId === p.id).length,
      deals: booked.filter((d) => d.ownerId === p.id).length,
    })).filter((a) => a.calls + a.visits + a.deals > 0).sort((x, y) => (y.calls + y.visits * 10 + y.deals * 50) - (x.calls + x.visits * 10 + x.deals * 50));
    return {
      id: b.id, name: b.name, code: b.code, people: empCount.get(b.id) ?? people.length, present: attendanceShown ? presentBy.get(b.id) ?? 0 : null,
      leads: L.length, contacted: L.filter((l) => (l.status?.sortOrder ?? 0) > firstOrder).length,
      calls: C.length, connected: C.filter((c) => (c.durationSec ?? 0) > 0).length,
      visits: A.filter((a) => a.type === "visit").length, meetings: A.filter((a) => a.type === "meeting").length,
      dealsBooked: booked.length, bookedValue: booked.reduce((s, d) => s + (d.value ?? 0), 0),
      won: won.length, commission: won.reduce((s, d) => s + (d.commissionAmount ?? 0), 0),
      spent: spend.filter((e) => e.account.branch && (e.account.branch.toLowerCase() === b.name.toLowerCase() || e.account.branch.toLowerCase() === b.code.toLowerCase())).reduce((s, e) => s + e.amount, 0),
      target: targets[b.id] ?? null, agents: agents.slice(0, 8),
    };
  });
}

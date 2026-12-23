import { addDays, parse, startOfDay, startOfMonth } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ACTIVITY_CATEGORIES } from "@/lib/activity-log";

export const LIMIT = 400;
export const TYPES = [
  ["attendance", "Attendance (check-in / out, punches)"],
  ["payroll", "Salary & payroll"],
  ["hr", "Profiles, leave & HR"],
] as const;
export type T = (typeof TYPES)[number][0];
const ent = (k: T): string[] => [...(ACTIVITY_CATEGORIES.find((c) => c.key === k)?.entities ?? [])];
export type SP = { from?: string; to?: string; by?: string; type?: string; q?: string; all?: string };
export type Row = { id: string; at: Date; type: T; kind: string; who: string; whoId: string | null; employee: string | null; day: Date | null; summary: string; before: string | null; after: string | null };

export const KIND_LABEL: Record<string, [string, "amber" | "gold" | "red" | "navy" | "green" | "neutral"]> = {
  hr_edit: ["HR edit", "amber"], correction: ["Approved correction", "gold"], delete: ["Deleted", "red"], import: ["Import", "navy"], checkin: ["Self check-in", "green"],
  update: ["Changed", "amber"], create: ["Added", "navy"], import_: ["Import", "navy"],
};

const day = (v: string | undefined, fallback: Date) => {
  const d = v ? parse(v, "yyyy-MM-dd", new Date()) : fallback;
  return Number.isNaN(d.getTime()) ? fallback : startOfDay(d);
};

/** HR change log rows (attendance edits with before / after + HR, payroll and profile audit entries). Super Admin only — callers check. */
export async function loadHrChangeLog(sp: SP) {
  const to = day(sp.to, startOfDay(new Date()));
  const from = day(sp.from, startOfMonth(to));
  const range = { gte: from, lt: addDays(to, 1) };
  const type = TYPES.some(([k]) => k === sp.type) ? (sp.type as T) : null;
  const q = sp.q?.trim();
  // By default only changes people made by hand; "all" also shows self check-ins and machine imports.
  const kinds = sp.all ? undefined : ["hr_edit", "correction", "delete"];

  const attWhere: Prisma.AttendanceLogWhereInput = { createdAt: range, ...(kinds && { kind: { in: kinds } }), ...(sp.by && { byId: sp.by }), ...(q && { OR: [{ summary: { contains: q } }, { employee: { fullName: { contains: q } } }] }) };
  const auditEntities = type ? (type === "attendance" ? ent("attendance") : ent(type)) : [...ent("attendance"), ...ent("payroll"), ...ent("hr")];
  const auditWhere: Prisma.AuditLogWhereInput = { createdAt: range, entity: { in: auditEntities }, ...(sp.by && { userId: sp.by }), ...(q && { summary: { contains: q } }),
    // The attendance log already has the detailed entry for day edits; skip the duplicate one-line audit row.
    NOT: { entity: "attendance", action: "update", summary: { startsWith: "Edited attendance for" } } };

  const [atts, audits, people] = await Promise.all([
    !type || type === "attendance" ? db.attendanceLog.findMany({ where: attWhere, include: { employee: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: LIMIT }) : [],
    db.auditLog.findMany({ where: auditWhere, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: LIMIT }),
    db.user.findMany({ where: { OR: [{ auditLogs: { some: { createdAt: range } } }, { id: { in: (await db.attendanceLog.findMany({ where: { createdAt: range, byId: { not: null } }, select: { byId: true }, distinct: ["byId"] })).map((x) => x.byId!) } }] }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const catOf = (e: string): T => (ent("attendance").includes(e) ? "attendance" : ent("payroll").includes(e) ? "payroll" : "hr");
  const rows: Row[] = [
    ...atts.map((l) => ({ id: `a-${l.id}`, at: l.createdAt, type: "attendance" as const, kind: l.kind, who: l.byName ?? "System", whoId: l.byId, employee: l.employee?.fullName ?? null, day: l.employeeId ? l.date : null, summary: l.summary, before: l.before, after: l.after })),
    ...audits.map((l) => ({ id: `u-${l.id}`, at: l.createdAt, type: catOf(l.entity), kind: l.action, who: l.user?.name ?? "System", whoId: l.userId, employee: null, day: null, summary: l.summary, before: null, after: null })),
  ].sort((a, b) => +b.at - +a.at).slice(0, LIMIT);

  return { rows, people, from, to };
}

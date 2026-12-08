// Reports → HR: the filters sidebar every HR report shares (branch, department, designation, status, type, person),
// turned into an Employee where clause that is ANDed with what the viewer's role lets them see. Server only.
import type { Prisma } from "@prisma/client";
import { db } from "./db";

export const FILTER_KEYS = ["branch", "department", "designation", "status", "etype", "gender", "q"] as const;
export type ReportFilters = Partial<Record<(typeof FILTER_KEYS)[number] | "from" | "to", string>>;

export function filterWhere(f: ReportFilters): Prisma.EmployeeWhereInput {
  const and: Prisma.EmployeeWhereInput[] = [];
  if (f.branch) and.push({ branchId: f.branch });
  if (f.department) and.push({ departmentId: f.department });
  if (f.designation) and.push({ designationId: f.designation });
  if (f.status === "current") and.push({ status: { not: "left" } });
  else if (f.status && f.status !== "any") and.push({ status: f.status });
  if (f.etype) and.push({ employmentType: f.etype });
  if (f.gender) and.push({ gender: f.gender });
  const q = f.q?.trim();
  if (q) and.push({ OR: [{ fullName: { contains: q } }, { code: { contains: q } }] });
  return and.length ? { AND: and } : {};
}

/** The role's scope AND the chosen filters — kept apart so a report's own OR/status conditions can't overwrite either. */
export const scoped = (base: Prisma.EmployeeWhereInput, f: ReportFilters): Prisma.EmployeeWhereInput => ({ AND: [base, filterWhere(f)] });

export const activeFilterCount = (f: ReportFilters) => FILTER_KEYS.filter((k) => f[k] && f[k] !== "any").length;

export async function filterOptions(scope: Prisma.EmployeeWhereInput) {
  const [branches, departments, designations] = await Promise.all([
    db.branch.findMany({ where: { active: true, employees: { some: scope } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.department.findMany({ where: { employees: { some: scope } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.designation.findMany({ where: { employees: { some: scope } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { branches, departments, designations };
}
export type FilterOptions = Awaited<ReturnType<typeof filterOptions>>;

/** Only the filter keys (and dates) from a page's search params — used to save a report's filters. */
export function pickFilters(sp: Record<string, string | string[] | undefined>): ReportFilters {
  const out: ReportFilters = {};
  for (const k of [...FILTER_KEYS, "from", "to"] as const) { const v = sp[k]; if (typeof v === "string" && v) out[k] = v; }
  return out;
}

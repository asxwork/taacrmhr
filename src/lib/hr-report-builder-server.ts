// Reports → HR → Build a report: the sheet for the chosen columns. Server only.
import { differenceInMonths, differenceInYears, format } from "date-fns";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { FIELDS } from "./hr-report-builder";

const d = (v: Date | null | undefined) => (v ? format(v, "yyyy-MM-dd") : "");
const cap = (s: string | null | undefined) => (s ? s[0]!.toUpperCase() + s.slice(1) : "");

export async function buildCustomTable(columns: string[], where: Prisma.EmployeeWhereInput) {
  const rows = await db.employee.findMany({
    where,
    include: { department: true, designation: true, branch: true, manager: { select: { fullName: true } }, shift: { select: { name: true } }, salary: { select: { gross: true, paymentMethod: true } } },
    orderBy: { code: "asc" },
  });
  const now = new Date();
  const get = (e: (typeof rows)[number], k: string): string | number => {
    switch (k) {
      case "department": return e.department?.name ?? "";
      case "designation": return e.designation?.name ?? "";
      case "branch": return e.branch?.name ?? "";
      case "manager": return e.manager?.fullName ?? "";
      case "shift": return e.shift?.name ?? "";
      case "status": case "employmentType": case "gender": case "maritalStatus": case "exitType": return cap(e[k]);
      case "service": return Number((differenceInMonths(e.leftAt ?? now, e.joiningDate) / 12).toFixed(1));
      case "age": return e.dob ? differenceInYears(now, e.dob) : "";
      case "gross": return e.salary ? Math.round(e.salary.gross) : "";
      case "paymentMethod": return cap(e.salary?.paymentMethod);
      default: {
        const v = (e as unknown as Record<string, unknown>)[k];
        return v instanceof Date ? d(v) : v == null ? "" : typeof v === "number" ? v : String(v);
      }
    }
  };
  const label = new Map(FIELDS.map((f) => [f.key, f.label]));
  return { head: columns.map((c) => label.get(c) ?? c), rows: rows.map((e) => columns.map((c) => get(e, c))) };
}

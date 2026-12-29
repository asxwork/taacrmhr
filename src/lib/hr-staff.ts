import { startOfDay } from "date-fns";
import { db } from "./db";

/**
 * Who counts as current staff in headcounts and "in office today": not marked Left, last working day not passed,
 * and not the Boss account (the owner's Boss dashboard login, which isn't a member of staff).
 */
export async function currentStaffIds(): Promise<Set<string>> {
  const rows = await db.employee.findMany({
    where: {
      status: { not: "left" },
      OR: [{ lastWorkingDay: null }, { lastWorkingDay: { gte: startOfDay(new Date()) } }],
      NOT: { user: { roles: { some: { role: { key: "boss" } } }, isSuperAdmin: false } },
    },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

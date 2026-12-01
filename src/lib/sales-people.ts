// Who counts as the sales team in reports: active, not a Super Admin, and their role (or a personal exception) lets
// them work leads as their own or their team's (Agent, Sales Manager…). People who left, Super Admins, HR and CSR
// staff are left out unless a report is switched to "Everyone".
import { db } from "./db";
import { memo } from "./memo";

export function salesPeopleIds() {
  return memo("salesPeopleIds", 300_000, async () => {
    const work = { module: "crm.leads", action: "edit", scope: { in: ["own", "team"] } };
    const users = await db.user.findMany({
      where: { active: true, isSuperAdmin: false, OR: [{ roles: { some: { role: { permissions: { some: work } } } } }, { permissionOverrides: { some: work } }] },
      select: { id: true },
    });
    return new Set(users.map((u) => u.id));
  });
}

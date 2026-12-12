import { db } from "./db";

export async function audit(userId: string | null, action: string, entity: string, entityId: string | null, summary: string) {
  // Done by a Super Admin using "Act as": the log says who really did it.
  let by = "";
  try {
    const { getCurrentUser } = await import("./auth");
    const me = await getCurrentUser();
    if (me?.viewAs?.edit && me.id === userId) by = ` (done by ${me.viewAs.realName} acting as ${me.name})`;
  } catch { /* outside a request (cron, jobs) */ }
  await db.auditLog.create({ data: { userId, action, entity, entityId, summary: (summary + by).slice(0, 2000) } });
}

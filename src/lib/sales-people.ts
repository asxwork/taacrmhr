// Who counts as the sales team in reports (Boss dashboard, Daily / Weekly / Monthly, Agent performance, Agent report,
// Targets). AMS suggests: active, not a Super Admin, and their role (or a personal exception) lets them work leads as
// their own or their team's. Settings → CRM → Sales team in reports lets the owner tick people in or out of that
// (e.g. Mubeen, Bushra, Abid). People who left never count. Reports can still be switched to "Everyone".
import { db } from "./db";
import { memo } from "./memo";

const KEY = "reports.salesTeam";
export type SalesTeamConfig = { include: string[]; exclude: string[] };

export async function salesTeamConfig(): Promise<SalesTeamConfig> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  try { const v = JSON.parse(row?.value ?? "{}"); return { include: Array.isArray(v.include) ? v.include : [], exclude: Array.isArray(v.exclude) ? v.exclude : [] }; } catch { return { include: [], exclude: [] }; }
}
export async function saveSalesTeamConfig(c: SalesTeamConfig) {
  await db.setting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(c) }, create: { key: KEY, value: JSON.stringify(c) } });
}

/** AMS's own suggestion (before the owner's ticks). */
export async function autoSalesIds() {
  const work = { module: "crm.leads", action: "edit", scope: { in: ["own", "team"] } };
  const users = await db.user.findMany({
    where: { active: true, isSuperAdmin: false, OR: [{ roles: { some: { role: { permissions: { some: work } } } } }, { permissionOverrides: { some: work } }] },
    select: { id: true },
  });
  return new Set(users.map((u) => u.id));
}

export function salesPeopleIds() {
  // "setting:" prefix: saving the choice (a Setting row) clears this at once.
  return memo("setting:salesPeopleIds", 300_000, async () => {
    const [auto, cfg, active] = await Promise.all([autoSalesIds(), salesTeamConfig(), db.user.findMany({ where: { active: true }, select: { id: true } })]);
    const ok = new Set(active.map((u) => u.id));
    for (const id of cfg.include) if (ok.has(id)) auto.add(id);
    for (const id of cfg.exclude) auto.delete(id);
    return auto;
  });
}

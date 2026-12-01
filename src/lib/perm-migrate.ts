// One-time copies of permissions when a module is split (runs at start-up, once; a Setting row remembers it).
import { db } from "./db";
import { FINANCE_SPLIT, MODULE_MAP } from "./rbac";

/** Each new finance module gets the access its old module gave, per role and per personal exception. */
export async function splitFinancePermissions() {
  const flag = "perms.financeSplit.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  let added = 0;
  const olds = [...new Set([...Object.values(FINANCE_SPLIT), "finance"])];
  // Old "finance" import moved to Bank matching (statements) and Import Excel; view is what opens a page.
  const pick = (mod: string, action: string, rows: { action: string; scope: string }[]) => {
    const r = rows.find((x) => x.action === action) ?? (action === "approve" ? rows.find((x) => x.action === "approve") : undefined);
    if (!r) return null;
    return MODULE_MAP[mod]?.scoped ? r.scope : "all";
  };
  for (const kind of ["role", "user"] as const) {
    const rows = kind === "role"
      ? (await db.permission.findMany({ where: { module: { in: olds } } })).map((r) => ({ owner: r.roleId, module: r.module, action: r.action, scope: r.scope }))
      : (await db.userPermission.findMany({ where: { module: { in: olds } } })).map((r) => ({ owner: r.userId, module: r.module, action: r.action, scope: r.scope }));
    for (const owner of [...new Set(rows.map((r) => r.owner))]) {
      for (const [mod, old] of Object.entries(FINANCE_SPLIT)) {
        // Profit & loss, forecast and marketing were also open to anyone with Finance (no spending limit).
        const from = old === "finance.boss" ? ["finance.boss", "finance"] : [old];
        const mine = rows.filter((r) => r.owner === owner && from.includes(r.module) && (old !== "finance.boss" || r.action === "view"));
        if (!mine.length) continue;
        for (const action of MODULE_MAP[mod]!.actions) {
          const scope = pick(mod, action, mine);
          if (!scope || scope === "none") continue;
          if (kind === "role") {
            if (await db.permission.findUnique({ where: { roleId_module_action: { roleId: owner, module: mod, action } } })) continue;
            await db.permission.create({ data: { roleId: owner, module: mod, action, scope } });
          } else {
            if (await db.userPermission.findUnique({ where: { userId_module_action: { userId: owner, module: mod, action } } })) continue;
            await db.userPermission.create({ data: { userId: owner, module: mod, action, scope } });
          }
          added++;
        }
      }
    }
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return added;
}

// One-time copies of permissions when a module is split (runs at start-up, once; a Setting row remembers it).
import { db } from "./db";
import { FINANCE_SPLIT, FINANCE_SPLIT_2, MODULE_MAP } from "./rbac";

/** Each new finance module gets the access its old module gave, per role and per personal exception. */
export async function splitFinancePermissions() {
  return (await splitFinance("perms.financeSplit.v1", FINANCE_SPLIT, true)) + (await splitFinance("perms.financeSplit.v2", FINANCE_SPLIT_2, false));
}

async function splitFinance(flag: string, SPLIT: Record<string, string>, bossAlsoFromFinance: boolean) {
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  let added = 0;
  const olds = [...new Set([...Object.values(SPLIT), "finance"])];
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
      for (const [mod, old] of Object.entries(SPLIT)) {
        // Profit & loss, forecast and marketing were also open to anyone with Finance (no spending limit).
        const from = old === "finance.boss" && bossAlsoFromFinance ? ["finance.boss", "finance"] : [old];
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

/**
 * Owner's request (Dec 2026): the HR Manager role sees the whole company's expense reports (Finance dashboard, the
 * monthly report, marketing cost per lead) and all entries except Samad's, and can add / edit entries for anyone
 * (Mubeen, Muhammad…). No boss view, P&L, forecast, settings or control areas. Samad's money holder is made private:
 * its entries are hidden from everyone without boss view; totals still count them. Once; Settings → Roles and
 * Finance → Money holders can change it afterwards.
 */
export async function hrManagerFinanceOwn() {
  const flag = "perms.hrManagerFinance.v2";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  const roles = await db.role.findMany({ where: { name: { in: ["HR Manager", "HR manager", "Hr Manager", "HR MANAGER"] } }, select: { id: true } });
  for (const r of roles) {
    await db.permission.deleteMany({ where: { roleId: r.id, OR: [{ module: "finance" }, { module: { startsWith: "finance." } }] } });
    await db.permission.createMany({ data: [
      ...(["view", "create", "edit", "export"] as const).map((action) => ({ roleId: r.id, module: "finance", action, scope: "all" })),
      { roleId: r.id, module: "finance.marketing", action: "view", scope: "all" },
    ] });
  }
  await db.finAccount.updateMany({ where: { name: { contains: "samad" } }, data: { restricted: true } });
  await db.finAccount.updateMany({ where: { name: { contains: "Samad" } }, data: { restricted: true } });
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return roles.length;
}

/**
 * My Space became its own permission (Dec 2026): every existing role, and every user without a role, keeps opening
 * it. Admins then take it away per role in Settings → Access permissions. Waits until roles exist (fresh installs).
 */
export async function grantMySpace() {
  const flag = "perms.myspace.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  const roles = await db.role.findMany({ select: { id: true } });
  if (!roles.length) return 0;
  let added = 0;
  for (const r of roles) {
    if (await db.permission.findUnique({ where: { roleId_module_action: { roleId: r.id, module: "myspace", action: "view" } } })) continue;
    await db.permission.create({ data: { roleId: r.id, module: "myspace", action: "view", scope: "all" } });
    added++;
  }
  const noRole = await db.user.findMany({ where: { roles: { none: {} } }, select: { id: true } });
  for (const u of noRole) {
    if (await db.userPermission.findUnique({ where: { userId_module_action: { userId: u.id, module: "myspace", action: "view" } } })) continue;
    await db.userPermission.create({ data: { userId: u.id, module: "myspace", action: "view", scope: "all" } });
    added++;
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return added;
}

/** The Projects Manager role (Dec 2026): created once from its ready-made preset; admins assign it to people. */
export async function ensureProjectsManagerRole() {
  const flag = "roles.projectsManager.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  if (!(await db.role.count())) return 0;
  const { ROLE_PRESETS, presetRows } = await import("./role-presets");
  const preset = ROLE_PRESETS.find((p) => p.key === "projects")!;
  let made = 0;
  if (!(await db.role.findUnique({ where: { name: preset.name } }))) {
    await db.role.create({ data: { name: preset.name, description: preset.description, permissions: { create: presetRows(preset) } } });
    made = 1;
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return made;
}

/** Once: roles named Projects Manager get Projects → Approve (their project edits go live; they approve others'). */
export async function projectsManagerApprove() {
  const flag = "roles.projectsManager.approve.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  let n = 0;
  for (const r of await db.role.findMany({ where: { name: { in: ["Projects Manager", "Project Manager", "Projects manager"] } }, select: { id: true } })) {
    await db.permission.upsert({ where: { roleId_module_action: { roleId: r.id, module: "inventory.projects", action: "approve" } }, update: { scope: "all" }, create: { roleId: r.id, module: "inventory.projects", action: "approve", scope: "all" } });
    n++;
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return n;
}

/** Once: an "HR Head" role (full HR, not Super Admin) for whoever heads HR. Assign it in Settings → Users. */
export async function ensureHrHeadRole() {
  const flag = "roles.hrHead.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  if (!(await db.role.count())) return 0;
  const { ROLE_PRESETS, presetRows } = await import("./role-presets");
  const preset = ROLE_PRESETS.find((p) => p.key === "hrhead")!;
  let made = 0;
  if (!(await db.role.findUnique({ where: { name: preset.name } }))) {
    await db.role.create({ data: { name: preset.name, description: preset.description, permissions: { create: presetRows(preset) } } });
    made = 1;
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return made;
}

/**
 * Owner (Dec 2026): HR managers see every HR report of every person. Every role named HR (HR team, HR Head,
 * HR Manager…) gets "whole company" on all its HR rights and can view every HR page and HR report. Once.
 */
export async function hrRolesSeeEveryone() {
  const flag = "roles.hrAllScope.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  const { MODULES } = await import("./rbac");
  const hrKeys = [...MODULES.filter((m) => m.group === "HR").map((m) => m.key), "reports.hr"];
  const roles = (await db.role.findMany({ select: { id: true, name: true } })).filter((r) => /\bHR\b/i.test(r.name));
  let n = 0;
  for (const r of roles) {
    n += (await db.permission.updateMany({ where: { roleId: r.id, OR: [{ module: { startsWith: "hr." } }, { module: "hr" }, { module: "reports.hr" }], scope: { not: "all" } }, data: { scope: "all" } })).count;
    for (const k of hrKeys) {
      const had = await db.permission.findUnique({ where: { roleId_module_action: { roleId: r.id, module: k, action: "view" } } });
      if (!had) { await db.permission.create({ data: { roleId: r.id, module: k, action: "view", scope: "all" } }); n++; }
    }
    // Per-person overrides of people with this role that would narrow it again.
    const users = await db.userRole.findMany({ where: { roleId: r.id }, select: { userId: true } });
    n += (await db.userPermission.updateMany({ where: { userId: { in: users.map((u) => u.userId) }, OR: [{ module: { startsWith: "hr." } }, { module: "reports.hr" }], scope: { in: ["own", "team", "branch"] } }, data: { scope: "all" } })).count;
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return n;
}

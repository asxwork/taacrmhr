// Seeds configuration (branches, roles, lists, pipelines, shifts, holidays, leave types) and, unless
// SEED_DEMO=false, demo users and sample data. Safe to re-run on every deploy: it only fills blanks.
// Production: set SEED_DEMO=false plus ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME to create the first admin.
// Demo logins (local/dev only — change or delete before go-live). All use the password below.
//   admin@advisor.local     Super Admin
//   hr@advisor.local        HR Manager
//   manager@advisor.local   Sales Manager (DHA)
//   agent1@advisor.local    Agent (DHA, reports to manager)
//   agent2@advisor.local    Agent (Bahadurabad, reports to manager)
//   staff@advisor.local     Employee (self-service only)
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ADDED_MODULES, DEFAULT_ROLES, MODULES, expandGrants } from "../src/lib/rbac";
import { randomBytes } from "node:crypto";
import { demoLoaded, loadDemo, upgradeDemo } from "../src/lib/demo-data";
import { nextNumber } from "../src/lib/sequence";
import { seedAttendance, seedHr, seedPayroll } from "./seed-hr";

const DEMO_PASSWORD = "Advisor@2026";
const DEMO = process.env.SEED_DEMO?.trim().toLowerCase() !== "false";
const db = new PrismaClient();

async function main() {
  const [dha] = await Promise.all([
    db.branch.upsert({ where: { code: "DHA" }, update: {}, create: { name: "DHA", code: "DHA", address: "DHA, Karachi" } }),
    db.branch.upsert({ where: { code: "BHD" }, update: {}, create: { name: "Bahadurabad", code: "BHD", address: "Bahadurabad, Karachi" } }),
  ]);

  // Modules added after a role was first created: give the built-in role its default grants for them (once per module).
  for (const mod of ["calls", "crm.targets", ...ADDED_MODULES]) {
    const flag = `rbac.added.${mod}`;
    if (await db.setting.findUnique({ where: { key: flag } })) continue;
    for (const tpl of DEFAULT_ROLES) {
      const role = await db.role.findUnique({ where: { name: tpl.name } });
      if (!role) continue;
      for (const row of expandGrants(tpl.grants).filter((r) => r.module === mod)) {
        await db.permission.upsert({ where: { roleId_module_action: { roleId: role.id, module: row.module, action: row.action } }, update: {}, create: { roleId: role.id, ...row } });
      }
    }
    await db.setting.create({ data: { key: flag, value: "done" } });
  }
  // Sales agents can use the dialer for Sales campaigns (their own numbers only), once.
  if (!(await db.setting.findUnique({ where: { key: "fix.sales-dialer" } }))) {
    const agent = await db.role.findUnique({ where: { name: "Agent" }, select: { id: true } });
    if (agent) for (const action of ["view", "edit"]) await db.permission.upsert({ where: { roleId_module_action: { roleId: agent.id, module: "calls", action } }, update: {}, create: { roleId: agent.id, module: "calls", action, scope: "own" } });
    await db.setting.create({ data: { key: "fix.sales-dialer", value: "done" } });
  }
  // Invoices: built-in managers get full access; Super Admins approve. Other roles are switched on in Roles & Permissions.
  if (!(await db.setting.findUnique({ where: { key: "fix.invoices-perms" } }))) {
    for (const role of await db.role.findMany({ where: { name: { in: ["Administrator", "Sales Manager", "Boss"] } }, select: { id: true, name: true } })) {
      for (const action of ["view", "create", "edit", "delete", ...(role.name === "Sales Manager" ? [] : ["approve"])]) {
        await db.permission.upsert({ where: { roleId_module_action: { roleId: role.id, module: "invoices", action } }, update: {}, create: { roleId: role.id, module: "invoices", action, scope: "all" } });
      }
    }
    await db.setting.create({ data: { key: "fix.invoices-perms", value: "done" } });
  }
  // Messenger: everyone can chat and start groups (each role can be switched off in Roles & Permissions).
  if (!(await db.setting.findUnique({ where: { key: "fix.chat-all-roles" } }))) {
    for (const role of await db.role.findMany({ select: { id: true } })) {
      for (const action of ["view", "create"]) await db.permission.upsert({ where: { roleId_module_action: { roleId: role.id, module: "chat", action } }, update: {}, create: { roleId: role.id, module: "chat", action, scope: "all" } });
    }
    await db.setting.create({ data: { key: "fix.chat-all-roles", value: "done" } });
  }
  // Go-live defaults (once, and only where nobody has chosen yet): selfie at check-in optional (camera opens, can be
  // skipped), deal commission paid through payroll when the deal is won (deal % or the agent's own %; default 0%).
  if (!(await db.setting.findUnique({ where: { key: "fix.golive-defaults" } }))) {
    const keep = async (key: string, value: string) => { if (!(await db.setting.findUnique({ where: { key } }))) await db.setting.create({ data: { key, value } }); };
    await keep("attendance.selfie", "optional");
    await keep("payroll.commission", "on");
    await keep("payroll.commissionBasis", "won");
    await db.setting.create({ data: { key: "fix.golive-defaults", value: "done" } });
  }
  // Samad's marketing spending is paid on the TAA company card, so the company never owes him for it.
  if (!(await db.setting.findUnique({ where: { key: "fix.samad-card" } }))) {
    await db.finAccount.updateMany({ where: { name: { contains: "Samad" }, kind: "person" }, data: { kind: "card", notes: "Paid on the TAA company card" } });
    await db.setting.create({ data: { key: "fix.samad-card", value: "done" } });
  }
  // Muhammad's spending is also paid on the TAA company card.
  if (!(await db.setting.findUnique({ where: { key: "fix.muhammad-card" } }))) {
    await db.finAccount.updateMany({ where: { name: "Muhammad", kind: "person" }, data: { kind: "card", notes: "Paid on the TAA company card" } });
    await db.setting.create({ data: { key: "fix.muhammad-card", value: "done" } });
  }
  // Notifications got a category and priority: sort the existing ones once (most recent 20,000).
  if (!(await db.setting.findUnique({ where: { key: "fix.notify-category" } }))) {
    const { categoryOf, priorityOf } = await import("../src/lib/notify");
    for (const n of await db.notification.findMany({ orderBy: { createdAt: "desc" }, take: 20000, select: { id: true, title: true, link: true } })) {
      await db.notification.update({ where: { id: n.id }, data: { category: categoryOf(n.link), priority: priorityOf(n.title) } });
    }
    await db.setting.create({ data: { key: "fix.notify-category", value: "done" } });
  }
  // Onboarding review needs "edit" (it didn't exist before): every role that could send onboarding links can now review them.
  if (!(await db.setting.findUnique({ where: { key: "fix.onboarding-edit" } }))) {
    for (const p of await db.permission.findMany({ where: { module: "hr.onboarding", action: "create", scope: { not: "none" } } })) {
      await db.permission.upsert({ where: { roleId_module_action: { roleId: p.roleId, module: "hr.onboarding", action: "edit" } }, update: {}, create: { roleId: p.roleId, module: "hr.onboarding", action: "edit", scope: p.scope } });
    }
    await db.setting.create({ data: { key: "fix.onboarding-edit", value: "done" } });
  }
  // Phone keys saved before "+92 0300…" was understood (country code plus the leading 0): fix them once.
  if (!(await db.setting.findUnique({ where: { key: "fix.phonekey920" } }))) {
    for (const l of await db.lead.findMany({ where: { phoneKey: { startsWith: "920" } }, select: { id: true, phoneKey: true } })) {
      if (l.phoneKey!.length === 13) await db.lead.update({ where: { id: l.id }, data: { phoneKey: l.phoneKey!.slice(2) } });
    }
    for (const c of await db.contact.findMany({ where: { phoneKey: { startsWith: "920" } }, select: { id: true, phoneKey: true } })) {
      if (c.phoneKey!.length === 13) await db.contact.update({ where: { id: c.id }, data: { phoneKey: c.phoneKey!.slice(2) } });
    }
    await db.setting.create({ data: { key: "fix.phonekey920", value: "done" } });
  }
  // A few starter message templates (Leads → Templates), only on a fresh install.
  if ((await db.messageTemplate.count()) === 0 && !(await db.setting.findUnique({ where: { key: "seed.templates" } }))) {
    await db.messageTemplate.createMany({ data: [
      { name: "First contact", sortOrder: 1, body: "Hi {first_name}, this is {agent} from {company}. Thanks for your enquiry! When is a good time to talk?" },
      { name: "Site visit invite", sortOrder: 2, body: "Hi {first_name}, would you like to visit {project} this week? I can arrange a site visit at a time that suits you. — {agent}, {company}" },
      { name: "Follow-up after visit", sortOrder: 3, body: "Hi {first_name}, thank you for visiting today. Any questions about {project} or the payment plan? Happy to help. — {agent}" },
      { name: "Details by email", channel: "email", subject: "{project} — details from {company}", sortOrder: 4, body: "Dear {name},\n\nThank you for your interest. Please find the details below. Feel free to call me any time.\n\nRegards,\n{agent}\n{agent_phone}\n{company}" },
    ] });
    await db.setting.create({ data: { key: "seed.templates", value: "done" } });
  }
  for (const tpl of DEFAULT_ROLES) {
    await db.role.upsert({
      where: { name: tpl.name },
      update: {},
      create: {
        name: tpl.name,
        description: tpl.description,
        isSystem: true,
        permissions: { create: expandGrants(tpl.grants) },
      },
    });
  }

  // Boss: one person, can read (and export) everything, changes nothing. Found by key so it can be renamed.
  if (!(await db.role.findFirst({ where: { key: "boss" } }))) {
    const grants = Object.fromEntries(MODULES.map((m) => [m.key, Object.fromEntries(m.actions.filter((a) => a === "view" || a === "export").map((a) => [a, "all"]))]));
    await db.role.create({ data: {
      name: (await db.role.findUnique({ where: { name: "Boss" } })) ? "Boss (owner)" : "Boss", key: "boss", maxUsers: 1, isSystem: true,
      description: "The owner's view: every CRM and HR number, read-only. Only one person can have it.",
      permissions: { create: expandGrants(grants) },
    } });
  }

  const sources = ["Facebook", "Instagram", "Website", "Zameen", "Graana", "WhatsApp", "CC", "Direct", "Referral"];
  for (const [i, name] of sources.entries()) {
    await db.leadSource.upsert({ where: { name }, update: {}, create: { name, sortOrder: i } });
  }

  await db.setting.upsert({ where: { key: "company.name" }, update: {}, create: { key: "company.name", value: "The Advisor Associates" } });
  await db.setting.upsert({ where: { key: "company.currency" }, update: {}, create: { key: "company.currency", value: "PKR" } });
  // Employee codes are TAA-131 style: move an old default prefix over once (a Super Admin can change it later).
  await db.setting.updateMany({ where: { key: "hr.codePrefix", value: { in: ["EMP-", "TA-"] } }, data: { value: "TAA-" } });

  // First real admin from env (created once; later deploys never touch the password).
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (adminEmail && process.env.ADMIN_PASSWORD && !(await db.user.findUnique({ where: { email: adminEmail } }))) {
    if (process.env.ADMIN_PASSWORD.length < 10) throw new Error("ADMIN_PASSWORD must be at least 10 characters");
    await db.user.create({ data: { email: adminEmail, name: process.env.ADMIN_NAME || "Administrator", passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 10), isSuperAdmin: true, branchId: dha.id } });
    console.log(`Created admin ${adminEmail}`);
  }

  await seedCrm();
  await numberLeads();
  await seedInventory();
  await seedHr(db);
  await seedAttendance(db);
  await seedPayroll(db);
  await upgradeDemo(db); // sample data from an older version gets the newer sections
  if (!DEMO) {
    // Live: load the sample data once so the app can be tried out. Settings → Company → "Remove sample data"
    // deletes it, and the flag stops later deploys from adding it back.
    if (!(await db.setting.findUnique({ where: { key: "demo.autoloaded" } })) && !(await demoLoaded(db))) {
      const res = await loadDemo(db, { passwordHash: await bcrypt.hash(randomBytes(24).toString("base64url"), 10), domain: "demo.local", withSuperAdmin: false, codePrefix: "DEMO-" });
      await db.setting.create({ data: { key: "demo.autoloaded", value: new Date().toISOString() } });
      console.log("error" in res ? `Sample data skipped: ${res.error}` : "Loaded sample data (remove it in Settings → Company & Branches).");
    }
    console.log("Seed complete (configuration only).");
    return;
  }

  // Demo data once, on a fresh local database.
  if (!(await db.user.findUnique({ where: { email: "admin@advisor.local" } }))) {
    await loadDemo(db, { passwordHash: await bcrypt.hash(DEMO_PASSWORD, 10), domain: "advisor.local", withSuperAdmin: true, codePrefix: "TAA-" });
  }
  console.log("Seed complete.");
}

/** Gives every lead without a number one, oldest first, continuing the counter. */
async function numberLeads() {
  const missing = await db.lead.findMany({ where: { number: null }, select: { id: true }, orderBy: { createdAt: "asc" } });
  for (const l of missing) await db.lead.update({ where: { id: l.id }, data: { number: await nextNumber("lead", db) } });
  if (missing.length) console.log(`Numbered ${missing.length} lead(s).`);
}

/**
 * One-time move to the Bitrix-style lead stages (2026-10). Renames keep every lead on its stage; Qualified leads
 * move to In Progress and Qualified is removed. Guarded by a setting so admins' later edits are never touched.
 */
async function migrateLeadStages() {
  if (await db.setting.findUnique({ where: { key: "crm.leadStages.v2" } })) return;
  const rename = async (from: string, to: string) => {
    const old = await db.leadStatus.findUnique({ where: { name: from } });
    if (old && !(await db.leadStatus.findUnique({ where: { name: to } }))) await db.leadStatus.update({ where: { id: old.id }, data: { name: to } });
  };
  await rename("New", "New Request");
  await rename("Contacted", "In Progress");
  await rename("Converted", "Complete lead");
  await rename("Junk", "Not Valid");
  const qualified = await db.leadStatus.findUnique({ where: { name: "Qualified" } });
  const inProgress = await db.leadStatus.findUnique({ where: { name: "In Progress" } });
  if (qualified && inProgress) {
    const moved = await db.lead.updateMany({ where: { statusId: qualified.id }, data: { statusId: inProgress.id } });
    await db.leadStatus.delete({ where: { id: qualified.id } });
    console.log(`Lead stages: moved ${moved.count} Qualified lead(s) to In Progress.`);
  }
  await db.setting.create({ data: { key: "crm.leadStages.v2", value: new Date().toISOString() } });
}

/**
 * On-hold rules (lib/lead-hold.ts): tags the New Request / On-hold stages, creates the "Demo User" that held
 * leads go to, and once starts every existing lead's clock now, so the first deploy doesn't put old leads on hold.
 */
async function seedHoldRules() {
  for (const [name, key] of [["New Request", "new"], ["On-hold", "onhold"]] as const) {
    if (await db.leadStatus.findFirst({ where: { systemKey: key } })) continue;
    const st = await db.leadStatus.findUnique({ where: { name } });
    if (st) await db.leadStatus.update({ where: { id: st.id }, data: { systemKey: key, kind: "open", active: true } });
  }
  if (!(await db.setting.findUnique({ where: { key: "crm.hold.userId" } }))) {
    const email = "demo.user@hold.local";
    const demo = (await db.user.findUnique({ where: { email } }))
      ?? (await db.user.create({ data: { email, name: "Demo User", title: "Holds unassigned leads", passwordHash: await bcrypt.hash(randomBytes(24).toString("base64url"), 10) } }));
    await db.setting.create({ data: { key: "crm.hold.userId", value: demo.id } });
  }
  if (!(await db.setting.findUnique({ where: { key: "crm.hold.v1" } }))) {
    const now = new Date();
    await db.lead.updateMany({ where: { assignedAt: null }, data: { assignedAt: now } });
    await db.lead.updateMany({ where: { statusChangedAt: null }, data: { statusChangedAt: now } });
    await db.setting.create({ data: { key: "crm.hold.v1", value: now.toISOString() } });
  }
}

async function seedCrm() {
  await migrateLeadStages();
  const statuses = [
    ["New Request", "blue", "open"],
    ["In Progress", "violet", "open"],
    ["Not Answered", "amber", "open"],
    ["Site Visit", "teal", "open"],
    ["On-hold", "slate", "open"],
    ["Finalizing", "gold", "open"],
    ["Complete lead", "green", "converted"],
    ["Not Interested", "red", "junk"],
    ["Not Valid", "slate", "junk"],
  ] as const;
  // Creates missing stages. Order and colour are only set the first time (the migration run), never over admin edits.
  const firstRun = !(await db.setting.findUnique({ where: { key: "crm.leadStages.ordered" } }));
  for (const [i, [name, color, kind]] of statuses.entries()) {
    await db.leadStatus.upsert({ where: { name }, update: firstRun ? { sortOrder: i, color } : {}, create: { name, color, kind, sortOrder: i } });
  }
  if (firstRun) await db.setting.create({ data: { key: "crm.leadStages.ordered", value: new Date().toISOString() } });
  await seedHoldRules();

  // The Reshuffle automation (once; admins can edit or add more in CRM → Automations).
  if (!(await db.automation.count())) {
    const fresh = await db.leadStatus.findUnique({ where: { name: "New Request" } });
    await db.automation.create({ data: {
      name: "Reshuffle: new agent + New Request",
      config: JSON.stringify({ assign: "roundrobin", userIds: [], avoidSameAgent: true, stageId: fresh?.id ?? null, deleteOpen: true, deleteHistory: true, markReshuffled: true, planCall: true }),
    } });
  }

  const pipelines = [
    // Deals are committed deals only (token paid or further); talks in progress stay leads.
    { name: "Sales", isDefault: true, stages: [["Token / Booking", "amber", "open", 50], ["Finalizing", "teal", "open", 70], ["Down payment due", "gold", "open", 85], ["Closed", "green", "won", 100], ["Cancelled", "red", "lost", 0]] },
    { name: "Rentals", isDefault: false, stages: [["Token", "amber", "open", 60], ["Agreement signing", "teal", "open", 85], ["Closed", "green", "won", 100], ["Cancelled", "red", "lost", 0]] },
  ] as const;
  for (const [i, p] of pipelines.entries()) {
    if (await db.pipeline.findUnique({ where: { name: p.name } })) continue;
    await db.pipeline.create({
      data: {
        name: p.name,
        isDefault: p.isDefault,
        sortOrder: i,
        stages: { create: p.stages.map(([name, color, kind, probability], j) => ({ name, color, kind, probability, sortOrder: j })) },
      },
    });
  }

  // New permission switches (import, bulk, reopen, listen, activity delete): every role keeps exactly what it
  // could do before — import follows Add, bulk and reopen follow Edit; activity delete and recordings start off.
  if (!(await db.setting.findUnique({ where: { key: "rbac.powers.v1" } }))) {
    const copies: [string, string, string, string][] = [
      ["crm.leads", "create", "crm.leads", "import"], ["crm.leads", "edit", "crm.leads", "bulk"], ["crm.leads", "edit", "crm.leads", "reopen"],
      ["crm.deals", "edit", "crm.deals", "reopen"], ["hr.employees", "create", "hr.employees", "import"],
    ];
    for (const role of await db.role.findMany({ include: { permissions: true } })) {
      for (const [fromM, fromA, toM, toA] of copies) {
        const src = role.permissions.find((p) => p.module === fromM && p.action === fromA);
        if (src && !role.permissions.some((p) => p.module === toM && p.action === toA)) {
          await db.permission.create({ data: { roleId: role.id, module: toM, action: toA, scope: src.scope } });
        }
      }
    }
    await db.setting.create({ data: { key: "rbac.powers.v1", value: "done" } });
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

async function seedInventory() {
  // Which unit status each deal stage applies (only fills blanks, so admin edits survive re-seeding).
  const mapping: [string, string, string][] = [
    ["Sales", "Token / Booking", "booked"], ["Sales", "Finalizing", "booked"], ["Sales", "Down payment due", "booked"], ["Sales", "Closed", "sold"],
    ["Rentals", "Token", "hold"], ["Rentals", "Agreement signing", "hold"], ["Rentals", "Closed", "rented"],
  ];
  for (const [pipeline, stage, unitStatus] of mapping) {
    await db.stage.updateMany({ where: { name: stage, pipeline: { name: pipeline }, unitStatus: null }, data: { unitStatus } });
  }
}

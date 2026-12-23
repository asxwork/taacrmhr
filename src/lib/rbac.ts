// Permission model: Module × Action × Scope. Pure definitions — safe to import on client and server.

export const SCOPES = ["none", "own", "team", "branch", "all"] as const;
export type Scope = (typeof SCOPES)[number];

// Bitrix wording. "Team" = the user plus everyone under them in the "Reports to" chain.
export const SCOPE_LABELS: Record<Scope, string> = {
  none: "Deny access",
  own: "Only their own items",
  team: "Their team's items",
  branch: "Their branch's items",
  all: "All",
};

export const ACTIONS = ["view", "create", "edit", "delete", "export", "approve", "assign", "import", "bulk", "reopen", "listen"] as const;
export type Action = (typeof ACTIONS)[number];

export const ACTION_LABELS: Record<Action, string> = {
  view: "Read", create: "Add", edit: "Edit", delete: "Delete", export: "Export", approve: "Approve", assign: "Reassign to others",
  import: "Import files", bulk: "Bulk actions", reopen: "Move back / reopen", listen: "Listen to recordings",
};

export type ModuleDef = {
  key: string;
  label: string;
  group: "My Space" | "CRM" | "Inventory" | "Calls" | "HR" | "Finance" | "Reports" | "Settings" | "Messenger" | "Invoices" | "Marketing";
  actions: readonly Action[];
  /** Records in this module have an owner/branch, so own/team/branch scopes apply. */
  scoped: boolean;
};

const CRUD = ["view", "create", "edit", "delete", "export"] as const;

export const MODULES: readonly ModuleDef[] = [
  // Self-service, separate from the HR app: give it to everyone; HR (company-wide) only to HR staff.
  { key: "myspace", label: "My Space (their own attendance, leave, requests and profile; ask HR for documents)", group: "My Space", actions: ["view"], scoped: false },
  { key: "crm.leads", label: "Leads", group: "CRM", actions: [...CRUD, "assign", "import", "bulk", "reopen"], scoped: true },
  { key: "crm.deals", label: "Deals", group: "CRM", actions: [...CRUD, "assign", "reopen"], scoped: true },
  { key: "crm.contacts", label: "Contacts & Companies", group: "CRM", actions: CRUD, scoped: true },
  { key: "crm.targets", label: "Targets & leaderboard", group: "CRM", actions: ["view", "edit"], scoped: true },
  { key: "crm.matches", label: "Property-match alerts", group: "CRM", actions: ["view"], scoped: true },
  { key: "crm.summary", label: "Morning summary", group: "CRM", actions: ["view"], scoped: true },
  { key: "crm.templates", label: "Message templates", group: "CRM", actions: ["view", "create", "edit", "delete"], scoped: false },
  { key: "crm.visits", label: "Site-visit check-ins", group: "CRM", actions: ["view", "create"], scoped: true },
  { key: "crm.merge", label: "Duplicate leads & merge", group: "CRM", actions: ["view", "edit"], scoped: true },
  { key: "crm.activities", label: "Activities & Tasks", group: "CRM", actions: ["view", "create", "edit", "delete", "export"], scoped: true },
  { key: "inventory.projects", label: "Projects & Blocks (everyone can read; this sets who can change; Approve = edits go live without waiting and can approve others' edits)", group: "Inventory", actions: [...CRUD, "approve"], scoped: false },
  { key: "inventory.units", label: "Units / Listings (everyone can read all; this sets who can change)", group: "Inventory", actions: [...CRUD, "assign"], scoped: true },
  { key: "hr.employees", label: "Employees", group: "HR", actions: [...CRUD, "import"], scoped: true },
  { key: "hr.attendance", label: "Attendance", group: "HR", actions: [...CRUD, "approve"], scoped: true },
  { key: "hr.leave", label: "Leave", group: "HR", actions: [...CRUD, "approve"], scoped: true },
  { key: "hr.payroll", label: "Payroll", group: "HR", actions: [...CRUD, "approve"], scoped: true },
  { key: "hr.recruitment", label: "Recruitment", group: "HR", actions: [...CRUD, "approve"], scoped: false },
  { key: "hr.performance", label: "Performance", group: "HR", actions: [...CRUD, "approve"], scoped: true },
  { key: "hr.expenses", label: "Expenses & Loans", group: "HR", actions: [...CRUD, "approve"], scoped: true },
  { key: "hr.assets", label: "Assets", group: "HR", actions: CRUD, scoped: false },
  { key: "hr.onboarding", label: "Onboarding (send links, review & approve)", group: "HR", actions: ["view", "create", "edit"], scoped: false },
  { key: "hr.leaveplanner", label: "Leave planner", group: "HR", actions: ["view"], scoped: true },
  { key: "hr.shiftswap", label: "Shift swaps", group: "HR", actions: ["view", "approve"], scoped: true },
  { key: "hr.payrollchecklist", label: "Payroll checklist", group: "HR", actions: ["view", "edit"], scoped: false },
  { key: "hr.checkins", label: "Monthly check-ins (1:1)", group: "HR", actions: ["view", "create", "edit"], scoped: true },
  { key: "hr.feed", label: "Announcements & kudos", group: "HR", actions: ["create", "delete"], scoped: false },
  { key: "hr.orgchart", label: "Org chart", group: "HR", actions: ["view"], scoped: false },
  { key: "hr.exit", label: "Exit interviews", group: "HR", actions: ["view", "edit"], scoped: true },
  { key: "hr.vault", label: "Password vault (employees' work logins)", group: "HR", actions: ["view", "create", "edit", "delete"], scoped: true },
  { key: "calls", label: "Calls (calling centre)", group: "CRM", actions: [...CRUD, "assign", "listen"], scoped: true },
  { key: "finance", label: "Finance: dashboard, entries & approvals", group: "Finance", actions: [...CRUD, "approve"], scoped: true },
  { key: "finance.transfer", label: "Finance: give / transfer money to another holder", group: "Finance", actions: ["create"], scoped: false },
  { key: "finance.income", label: "Finance: record money received (money in)", group: "Finance", actions: ["create"], scoped: false },
  { key: "finance.closed", label: "Finance: add or change entries in a closed month", group: "Finance", actions: ["edit"], scoped: false },
  { key: "finance.report", label: "Finance: detailed monthly report", group: "Finance", actions: ["view", "export"], scoped: false },
  { key: "finance.balances", label: "Finance: see every holder's balance (cash with everyone)", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.private", label: "Finance: see private holders' entries (e.g. Samad's marketing)", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.holders", label: "Finance: money holders (top-ups, settle)", group: "Finance", actions: ["view", "create", "edit", "delete", "approve"], scoped: false },
  { key: "finance.cards", label: "Finance: company cards", group: "Finance", actions: ["view", "create", "edit"], scoped: false },
  { key: "finance.cashcount", label: "Finance: cash count", group: "Finance", actions: ["view", "create"], scoped: false },
  { key: "finance.claims", label: "Finance: staff claims", group: "Finance", actions: ["view", "create"], scoped: false },
  { key: "finance.advances", label: "Finance: advances & loans", group: "Finance", actions: ["view", "create"], scoped: false },
  { key: "finance.payroll", label: "Finance: payroll link", group: "Finance", actions: ["view", "create"], scoped: false },
  { key: "finance.bills", label: "Finance: monthly bills", group: "Finance", actions: ["view", "create"], scoped: false },
  { key: "finance.vendors", label: "Finance: supplier bills", group: "Finance", actions: ["view", "create", "delete"], scoped: false },
  { key: "finance.payees", label: "Finance: payees", group: "Finance", actions: ["view", "edit"], scoped: false },
  { key: "finance.checks", label: "Finance: checks", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.bank", label: "Finance: bank matching", group: "Finance", actions: ["view", "create", "import"], scoped: false },
  { key: "finance.import", label: "Finance: import Excel", group: "Finance", actions: ["import"], scoped: false },
  { key: "finance.personal", label: "Finance: Sir personal expenses", group: "Finance", actions: [...CRUD], scoped: false },
  { key: "finance.boss", label: "Finance: boss view", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.pnl", label: "Finance: profit & loss", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.forecast", label: "Finance: cash forecast", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.marketing", label: "Finance: marketing cost per lead", group: "Finance", actions: ["view"], scoped: false },
  { key: "finance.budgets", label: "Finance: budgets", group: "Finance", actions: ["view", "edit"], scoped: false },
  { key: "finance.categories", label: "Finance: categories", group: "Finance", actions: ["view", "edit"], scoped: false },
  { key: "finance.settings", label: "Finance: settings (receipts, proof, approvals, alerts, close month)", group: "Finance", actions: ["view", "edit"], scoped: false },
  { key: "reports.crm", label: "CRM Reports", group: "Reports", actions: ["view", "export"], scoped: true },
  { key: "reports.activity", label: "Person activity feed", group: "Reports", actions: ["view"], scoped: true },
  { key: "reports.weekly", label: "Boss weekly email", group: "Reports", actions: ["view"], scoped: false },
  { key: "reports.lost", label: "Lost-reason analysis", group: "Reports", actions: ["view", "export"], scoped: true },
  { key: "reports.hr", label: "HR Reports", group: "Reports", actions: ["view", "export"], scoped: true },
  { key: "settings.users", label: "Users", group: "Settings", actions: ["view", "create", "edit", "delete"], scoped: false },
  { key: "settings.roles", label: "Roles & Permissions", group: "Settings", actions: ["view", "create", "edit", "delete"], scoped: false },
  { key: "settings.company", label: "Company, Branches & Lists", group: "Settings", actions: ["view", "edit"], scoped: false },
  { key: "settings.audit", label: "Audit Log", group: "Settings", actions: ["view"], scoped: false },
  { key: "marketing", label: "Marketing: campaigns, ad spend & ad accounts", group: "Marketing", actions: [...CRUD], scoped: false },
  { key: "marketing.posts", label: "Marketing: post reminders (create & see who engaged)", group: "Marketing", actions: ["view", "create", "delete"], scoped: false },
  { key: "marketing.library", label: "Marketing: creative library uploads (everyone can view & download)", group: "Marketing", actions: ["create", "edit", "delete"], scoped: false },
  { key: "invoices", label: "Invoices (approve = sign and approve invoices)", group: "Invoices", actions: [...CRUD, "approve"], scoped: true },
  { key: "chat", label: "Messenger (chat with colleagues; create = start group chats)", group: "Messenger", actions: ["view", "create"], scoped: false },
] as const;

/** Modules added after go-live: the seed gives built-in roles their default grants for these once (prisma/seed.ts). */
export const ADDED_MODULES = ["crm.matches", "crm.summary", "crm.templates", "crm.visits", "crm.merge", "reports.lost",
  "hr.onboarding", "hr.leaveplanner", "hr.shiftswap", "hr.payrollchecklist", "hr.checkins", "hr.feed", "hr.orgchart", "hr.exit",
  "reports.activity", "reports.weekly"];

export const MODULE_MAP = Object.fromEntries(MODULES.map((m) => [m.key, m])) as Record<string, ModuleDef>;

/** Scopes that make sense for a module (unscoped modules are simply on/off). */
export function scopesFor(module: ModuleDef): readonly Scope[] {
  return module.scoped ? SCOPES : (["none", "all"] as const);
}

export const SCOPE_RANK: Record<Scope, number> = { none: 0, own: 1, team: 2, branch: 3, all: 4 };

export function maxScope(a: Scope, b: Scope): Scope {
  return SCOPE_RANK[a] >= SCOPE_RANK[b] ? a : b;
}

/** "module:action" -> scope */
export type PermissionMap = Record<string, Scope>;

export function permKey(module: string, action: Action) {
  return `${module}:${action}`;
}

export function scopeOf(perms: PermissionMap, module: string, action: Action): Scope {
  return perms[permKey(module, action)] ?? "none";
}

/**
 * Finance was split into one module per area. Each new module started with what its old one gave (FINANCE_SPLIT:
 * new module ← old module), copied once per role and per personal exception (lib/perm-migrate.ts).
 */
export const FINANCE_SPLIT: Record<string, string> = {
  "finance.holders": "finance", "finance.cards": "finance", "finance.cashcount": "finance", "finance.claims": "finance",
  "finance.advances": "finance", "finance.payroll": "finance", "finance.bills": "finance", "finance.vendors": "finance",
  "finance.payees": "finance", "finance.checks": "finance", "finance.bank": "finance", "finance.import": "finance",
  "finance.pnl": "finance.boss", "finance.forecast": "finance.boss", "finance.marketing": "finance.boss",
  "finance.budgets": "finance.settings", "finance.categories": "finance.settings",
};
/** Second split (Dec 2026): finer Finance options, each starting with what the old module gave. */
export const FINANCE_SPLIT_2: Record<string, string> = {
  "finance.transfer": "finance", "finance.income": "finance", "finance.report": "finance", "finance.balances": "finance", "finance.private": "finance.boss",
};

// ─── Default roles (used by seed; admins can edit afterwards) ───────────────

type RoleTemplate = { name: string; description: string; grants: Record<string, Partial<Record<Action, Scope>> | Scope> };

const crmGroup = ["crm.leads", "crm.deals", "crm.contacts", "crm.activities", "crm.targets", "crm.matches", "crm.summary", "crm.visits", "crm.merge", "crm.templates"];
const hrGroup = MODULES.filter((m) => m.group === "HR").map((m) => m.key);

function all(scope: Scope, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, scope]));
}

const allModules = MODULES.map((m) => m.key);
/** Every built-in role opens My Space unless an admin takes it away. */
const withMySpace = (t: RoleTemplate): RoleTemplate => ({ ...t, grants: { myspace: "all", ...t.grants } });
const crmAll = [...crmGroup, "inventory.projects", "inventory.units", "reports.crm", "reports.lost", "reports.activity"];

export const DEFAULT_ROLES: RoleTemplate[] = ([
  // Bitrix-style roles
  {
    name: "Administrator",
    description: "Everything, including users, roles and settings (like a Super Admin, but as a role).",
    grants: all("all", allModules),
  },
  {
    name: "Supervisor",
    description: "All CRM, inventory and CRM reports across the company.",
    grants: all("all", crmAll),
  },
  {
    name: "Deputy supervisor",
    description: "CRM and inventory for their team (themselves and everyone reporting to them).",
    grants: { ...all("team", crmGroup), "inventory.projects": { view: "all" }, "inventory.units": "team", "reports.crm": "team", "reports.lost": "team" },
  },
  {
    name: "Observer",
    description: "Can read their own CRM items but not add, change or delete anything.",
    grants: { "crm.leads": { view: "own" }, "crm.deals": { view: "own" }, "crm.contacts": { view: "own" }, "crm.activities": { view: "own" }, "inventory.projects": { view: "all" }, "inventory.units": { view: "own" } },
  },
  {
    name: "HR Manager",
    description: "Runs HR: employees, attendance, leave, payroll, recruitment.",
    grants: { ...all("all", hrGroup), "reports.hr": "all", finance: { view: "all", create: "all", edit: "all", export: "all" }, "finance.marketing": { view: "all" } },
  },
  {
    name: "Sales Manager",
    description: "Manages a sales team: sees and reassigns the team's leads and deals.",
    grants: {
      ...all("team", crmGroup),
      "inventory.projects": { view: "all" },
      "inventory.units": { view: "all", create: "team", edit: "team", export: "team", assign: "team" },
      "reports.crm": "team",
      "reports.lost": "team",
      "reports.activity": "team",
      "hr.leave": { view: "team", approve: "team" },
      "hr.attendance": { view: "team", approve: "team" },
      "hr.leaveplanner": "team",
      "hr.shiftswap": "team",
      "hr.checkins": "team",
      "hr.orgchart": "all",
    },
  },
  {
    name: "Agent",
    description: "Works only their own leads, deals and listings.",
    grants: {
      "crm.leads": { view: "own", create: "own", edit: "own" },
      calls: { view: "own", edit: "own" },
      "crm.targets": { view: "own" },
      "crm.matches": { view: "own" },
      "crm.summary": { view: "own" },
      "crm.templates": { view: "all" },
      "crm.visits": { view: "own", create: "own" },
      "crm.deals": { view: "own", create: "own", edit: "own" },
      "crm.contacts": { view: "own", create: "own", edit: "own" },
      "crm.activities": { view: "own", create: "own", edit: "own", delete: "own" },
      "inventory.projects": { view: "all" },
      "inventory.units": { view: "own", create: "own", edit: "own" },
      "reports.crm": { view: "own" },
      "hr.orgchart": { view: "all" },
    },
  },
  {
    name: "Employee",
    description: "Self-service only (own profile, attendance, leave, payslips).",
    grants: { "hr.orgchart": { view: "all" } },
  },
  {
    name: "Marketing team",
    description: "Runs campaigns, ad spend and ad accounts, post reminders and the creative library.",
    grants: { marketing: "all", "marketing.posts": "all", "marketing.library": "all", "crm.leads": { view: "all" }, "inventory.projects": { view: "all" }, "hr.orgchart": { view: "all" } },
  },
  {
    name: "CSR Agent",
    description: "Calling team: works their own call batches and turns interested callers into leads.",
    grants: { calls: { view: "own", edit: "own" }, "crm.leads": { create: "own" } },
  },
  {
    name: "CSR Supervisor",
    description: "Runs the calling team: campaigns, number batches, wallboard and call reports.",
    grants: { calls: "all", "crm.leads": { view: "all", create: "all" } },
  },
] as RoleTemplate[]).map(withMySpace);

/** Expand a template into concrete permission rows, clamped to each module's allowed actions/scopes. */
export function expandGrants(grants: RoleTemplate["grants"]) {
  const rows: { module: string; action: Action; scope: Scope }[] = [];
  for (const [moduleKey, grant] of Object.entries(grants)) {
    const mod = MODULE_MAP[moduleKey];
    if (!mod) continue;
    for (const action of mod.actions) {
      const scope = typeof grant === "string" ? grant : grant[action];
      if (!scope || scope === "none") continue;
      rows.push({ module: moduleKey, action, scope: mod.scoped ? scope : "all" });
    }
  }
  return rows;
}

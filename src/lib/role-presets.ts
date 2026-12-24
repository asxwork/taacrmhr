// Ready-made roles for Access permissions: one per job (agent, team head, HR, finance…), each with plain-language
// "can / can't" lines. Picking one creates the role (or fills a role being edited); admins can still adjust it.
// Pure definitions, safe on client and server. Not seeded: they are only created when someone picks them.
import { DEFAULT_ROLES, MODULES, expandGrants, type Action, type Scope } from "./rbac";

type Grants = Record<string, Partial<Record<Action, Scope>> | Scope>;
export type RolePreset = { key: string; name: string; dept: Dept; description: string; can: string[]; cannot: string[]; grants: Grants };
export type Dept = "Sales" | "Calling" | "HR" | "Finance" | "Marketing" | "Management" | "Everyone";
export const DEPTS: { key: Dept; about: string }[] = [
  { key: "Sales", about: "Agents, team heads and sales managers" },
  { key: "Calling", about: "Calling centre (CSR)" },
  { key: "HR", about: "People, attendance, leave and payroll" },
  { key: "Finance", about: "Accounts, payments and approvals" },
  { key: "Marketing", about: "Campaigns, ads and creatives" },
  { key: "Management", about: "Owners and administrators" },
  { key: "Everyone", about: "Self-service only" },
];

const tpl = (name: string) => DEFAULT_ROLES.find((r) => r.name === name)!.grants;
const keysOf = (group: string) => MODULES.filter((m) => m.group === group).map((m) => m.key);
const each = (keys: string[], g: Partial<Record<Action, Scope>> | Scope): Grants => Object.fromEntries(keys.map((k) => [k, g]));
const CHAT: Grants = { myspace: "all", chat: "all", "hr.orgchart": "all" };
const WORK = (s: Scope) => ({ view: s, create: s, edit: s }) as const;
const CRM_CORE = ["crm.leads", "crm.deals", "crm.contacts", "crm.activities"];
const CRM_EXTRA = ["crm.targets", "crm.matches", "crm.summary", "crm.visits", "crm.merge"];
const FIN_DAY = ["finance", "finance.holders", "finance.cards", "finance.cashcount", "finance.claims", "finance.advances", "finance.payroll", "finance.bills", "finance.vendors", "finance.payees", "finance.checks", "finance.bank", "finance.import"];

export const ROLE_PRESETS: RolePreset[] = [
  {
    key: "agent", name: "Sales agent", dept: "Sales",
    description: "Works only their own leads, deals, calls and listings.",
    can: ["Add and work their own leads, deals and contacts", "Call their own numbers", "Add their own listings, see all projects", "See their own reports and targets"],
    cannot: ["See other agents' leads", "Delete or export anything", "Open HR, Finance or Settings"],
    grants: { ...tpl("Agent"), ...CHAT },
  },
  {
    key: "teamhead", name: "Team head", dept: "Sales",
    description: "Leads a sales team: sees and reassigns their team's work and approves the team's leave.",
    can: ["See and work every lead and deal of their team", "Reassign leads within the team", "Team reports, targets and call recordings", "Approve their team's leave and attendance"],
    cannot: ["See other teams", "Delete leads or deals", "Open Finance or Settings"],
    grants: {
      ...each(CRM_CORE, { ...WORK("team"), export: "team", assign: "team", reopen: "team" }),
      ...each(CRM_EXTRA, "team"), "crm.templates": { view: "all" },
      calls: { view: "team", create: "team", edit: "team", assign: "team", listen: "team" },
      "inventory.projects": { view: "all" }, "inventory.units": { view: "all", create: "team", edit: "team", assign: "team" },
      "reports.crm": "team", "reports.lost": "team", "reports.activity": "team",
      "hr.leave": { view: "team", approve: "team" }, "hr.attendance": { view: "team", approve: "team" }, "hr.leaveplanner": "team", "hr.shiftswap": "team", "hr.checkins": "team",
      ...CHAT,
    },
  },
  {
    key: "salesmanager", name: "Sales manager", dept: "Sales",
    description: "Runs all of sales: every lead, deal, listing and sales report in the company.",
    can: ["Everything in CRM, calls and inventory, company-wide", "Reassign, import, bulk-edit and delete", "All sales reports and targets", "Approve leave of people reporting to them"],
    cannot: ["Open Finance, payroll or Settings"],
    grants: {
      ...each([...CRM_CORE, ...CRM_EXTRA, "crm.templates", "calls", "inventory.projects", "inventory.units", "reports.crm", "reports.lost", "reports.activity"], "all"),
      invoices: WORK("all"),
      "hr.leave": { view: "team", approve: "team" }, "hr.attendance": { view: "team", approve: "team" }, "hr.leaveplanner": "team", "hr.checkins": "team",
      ...CHAT,
    },
  },
  {
    key: "csr", name: "Calling agent", dept: "Calling",
    description: "Works their own call batches and turns interested callers into leads.",
    can: ["Call the numbers given to them", "Turn interested callers into leads"],
    cannot: ["See leads after they're handed over", "See other callers' numbers"],
    grants: { ...tpl("CSR Agent"), ...CHAT },
  },
  {
    key: "csrlead", name: "Calling supervisor", dept: "Calling",
    description: "Runs the calling team: campaigns, number batches, wallboard and call reports.",
    can: ["Everything in Calls, incl. recordings", "See all leads the callers created"],
    cannot: ["Change leads, deals or listings", "Open HR or Finance"],
    grants: { ...tpl("CSR Supervisor"), ...CHAT },
  },
  {
    key: "csrteamlead", name: "Calling team lead", dept: "Calling",
    description: "Supervises only the callers who report to them (set 'Reports to' on each caller's profile).",
    can: ["Campaigns, batches, wallboard and targets", "Reports, history, callbacks and recordings of their own callers", "Give numbers to their callers"],
    cannot: ["See other teams' callers", "Change leads, deals or listings", "Open HR or Finance"],
    grants: { calls: "team", "crm.leads": { view: "team", create: "team" }, ...CHAT },
  },
  {
    key: "hr", name: "HR team", dept: "HR",
    description: "Runs HR: employees, attendance, leave, payroll, recruitment and HR reports.",
    can: ["Everything in HR for the whole company", "HR reports", "Send payroll to Finance"],
    cannot: ["See leads, deals or listings", "Open Finance (except the payroll link)", "Open Settings"],
    grants: { ...each(keysOf("HR"), "all"), "reports.hr": "all", "finance.payroll": "all", ...CHAT },
  },
  {
    key: "hrhead", name: "HR Head", dept: "HR",
    description: "Heads HR: full control of everything in HR, without being a Super Admin.",
    can: ["Everything in HR for the whole company: employees, attendance, overtime, leave, payroll, shifts, policies, recruitment", "Approve every HR request (leave, corrections, overtime, expenses, loans, shift swaps…)", "HR settings: fields, terms, notification templates, approvals, employee codes, HR & My Space layouts", "Import HR data and ResourceInn attendance", "Create logins for new staff (Employee role)", "HR reports and daily report formats", "Send payroll to Finance"],
    cannot: ["Delete employees, punches or attendance logs (Super Admin)", "See the HR change log (Super Admin)", "Users & roles, backups, security, company settings", "Leads, deals, listings or Finance"],
    grants: { ...each(keysOf("HR"), "all"), "reports.hr": "all", "finance.payroll": "all", ...CHAT },
  },
  {
    key: "finance", name: "Finance (accounts)", dept: "Finance",
    description: "Day-to-day accounts: entries, bills, cards, cash, claims and bank matching.",
    can: ["Add and edit finance entries, bills and claims", "Cash count, cards and bank matching", "See payroll totals and invoices"],
    cannot: ["Approve or delete entries", "Profit & loss, boss view, personal expenses", "Open CRM or HR"],
    grants: {
      ...each(FIN_DAY, { view: "all", create: "all", edit: "all", export: "all", import: "all" }),
      "finance.categories": { view: "all" }, "hr.payroll": { view: "all" }, "hr.expenses": { view: "all" }, invoices: { view: "all", create: "all", edit: "all" },
      ...CHAT,
    },
  },
  {
    key: "financemanager", name: "Finance manager", dept: "Finance",
    description: "Owns finance: approvals, profit & loss, budgets, forecasts and finance settings.",
    can: ["Everything in Finance (except the owner's personal expenses)", "Approve and delete entries", "Profit & loss, forecast, budgets", "Approve expenses, loans and invoices"],
    cannot: ["Open CRM", "Change HR records"],
    grants: {
      ...each(keysOf("Finance").filter((k) => k !== "finance.personal"), "all"),
      "hr.payroll": { view: "all", approve: "all" }, "hr.expenses": { view: "all", approve: "all" }, invoices: "all",
      ...CHAT,
    },
  },
  {
    key: "marketing", name: "Marketing team", dept: "Marketing",
    description: "Campaigns, ad spend and ad accounts, post reminders and the creative library.",
    can: ["Everything in Marketing", "See leads to judge campaigns", "Cost per lead"],
    cannot: ["Change leads or deals", "Open HR or most of Finance"],
    grants: { ...tpl("Marketing team"), "finance.marketing": "all", ...CHAT },
  },
  {
    key: "projects", name: "Projects Manager", dept: "Sales",
    description: "Runs the projects catalogue: developers, projects, blocks, files (brochures, payment plans) and their summaries.",
    can: ["Full control of the Projects section: developers, areas, projects, blocks and project units", "Upload brochures, payment plans, price lists and floor plans", "Edit the auto-made project summary", "Upload to the creative library"],
    cannot: ["See or change resale / rental listings", "See or work leads and deals", "Open HR, Finance or Settings"],
    grants: { "inventory.projects": "all", "marketing.library": "all", ...CHAT },
  },
  {
    key: "listings", name: "Listings Manager", dept: "Sales",
    description: "Runs the Listings section only: every resale and rental listing, its photos, owners and agents.",
    can: ["Add, edit, delete and export every listing", "Give listings to agents", "Import listings from Excel / Zameen"],
    cannot: ["Add or change projects, developers or areas", "See leads and deals", "Open HR, Finance or Settings"],
    grants: { "inventory.units": "all", ...CHAT },
  },
  {
    key: "boss", name: "Owner (view everything)", dept: "Management",
    description: "Reads and exports everything in every app but changes nothing.",
    can: ["See and export everything, company-wide"],
    cannot: ["Add, change, approve or delete anything"],
    grants: Object.fromEntries(MODULES.map((m) => [m.key, Object.fromEntries(m.actions.filter((a) => a === "view" || a === "export").map((a) => [a, "all"]))])),
  },
  {
    key: "admin", name: "Administrator", dept: "Management",
    description: "Everything in every app, including users, roles and settings.",
    can: ["Everything, everywhere"],
    cannot: [],
    grants: Object.fromEntries(MODULES.map((m) => [m.key, "all"])),
  },
  {
    key: "employee", name: "Employee", dept: "Everyone",
    description: "Self-service only: their own profile, attendance, leave and requests in My Space.",
    can: ["My Space: own attendance, leave and requests; ask HR for documents", "Messenger and org chart"],
    cannot: ["Any app beyond My Space"],
    grants: CHAT,
  },
];

export const presetRows = (p: RolePreset) => expandGrants(p.grants);
/** module:action → scope, for filling the role editor. */
export const presetMap = (p: RolePreset) => Object.fromEntries(presetRows(p).map((r) => [`${r.module}:${r.action}`, r.scope]));

/** Which department a role belongs to, judged from what it can do (an explicit name match wins). */
export function deptOf(name: string, perms: { module: string; action: string; scope: string }[]): Dept {
  const byName = ROLE_PRESETS.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (byName) return byName.dept;
  const has = (prefix: string, scopes?: string[]) => perms.some((p) => (p.module === prefix || p.module.startsWith(prefix + ".")) && (!scopes || scopes.includes(p.scope)));
  if (/boss|owner|admin|director|ceo/i.test(name) || has("settings.users") || has("settings.roles")) return "Management";
  if (/financ|account/i.test(name) || perms.some((p) => p.module === "finance" || (p.module.startsWith("finance.") && p.module !== "finance.payroll" && p.module !== "finance.marketing"))) return "Finance";
  if (/\bhr\b|human/i.test(name) || has("hr.employees", ["all", "branch"]) || has("hr.payroll", ["all", "branch"])) return "HR";
  if (/csr|call/i.test(name) || (has("calls") && !perms.some((p) => p.module === "crm.leads" && p.action === "edit"))) return "Calling";
  if (/market/i.test(name) || has("marketing")) return "Marketing";
  if (has("crm") || has("inventory")) return "Sales";
  return "Everyone";
}

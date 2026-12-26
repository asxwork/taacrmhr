// Finance app: money holders (FinAccount), categories (FinCategory) and entries (FinEntry).
// Company spending = expense entries that aren't personal. Transfers move money between holders and are never
// counted as spending, so "Bushra gave Samad 6k, Samad bought an app" shows as one 6k expense.
import type { Prisma } from "@prisma/client";
import { endOfMonth, parse, startOfMonth } from "date-fns";
import { db } from "./db";
import { scopeFor } from "./permissions";

export const ACCOUNT_KINDS = [
  ["petty", "Petty cash"],
  ["person", "Person paying for the company"],
  ["owner", "Owner"],
  ["bank", "Bank account"],
  ["card", "Company card (e.g. TAA card)"],
] as const;
/** Only cash holders are "owed" when they spend more than they got; a company card or bank going below zero is just spending. */
export const owedWhenNegative = (kind: string) => kind === "petty" || kind === "person";
export const kindLabel = (k: string) => ACCOUNT_KINDS.find(([v]) => v === k)?.[1] ?? k;

export const ENTRY_KINDS = [["expense", "Expense"], ["in", "Money in"], ["transfer", "Transfer"]] as const;

/** The company's categories (from the expense sheet). Created once when the Finance app is first opened. */
export const DEFAULT_CATEGORIES: { name: string; subs: string[]; personal?: boolean }[] = [
  { name: "Entertainment", subs: ["Guest Lunches/Dinners", "Refreshments", "Chai/Coffee/Juices"] },
  { name: "Facilities & Office", subs: ["Maintenance", "Repair & Maintenance", "Rent", "Utilities", "Office Equipment", "Stationery"] },
  { name: "Groceries", subs: [] },
  { name: "Employee & HR", subs: ["Salaries", "Overtime", "Advance/Loan", "Commission", "Conveyance"] },
  { name: "Marketing", subs: ["Social Media Ads", "IT & Software", "Subscriptions", "Web Hosting/Domains"] },
  { name: "Miscellaneous", subs: [] },
  { name: "Owner personal", subs: [], personal: true },
];

let financeReady = false;
export async function ensureFinanceDefaults() {
  // Checked once per server process: after the first page, the categories exist and this costs no database trip.
  if (financeReady) return;
  if (await db.finCategory.count()) { financeReady = true; return; }
  for (const [i, c] of DEFAULT_CATEGORIES.entries()) {
    const parent = await db.finCategory.create({ data: { name: c.name, sortOrder: i, personal: !!c.personal } });
    for (const [j, s] of c.subs.entries()) await db.finCategory.create({ data: { name: s, parentId: parent.id, sortOrder: j, personal: !!c.personal } });
  }
  financeReady = true;
}

/** Balance of every holder (optionally up to a date). */
export async function balances(until?: Date) {
  const date = until ? { lte: until } : undefined;
  const [accounts, out, inn, tin] = await Promise.all([
    db.finAccount.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.finEntry.groupBy({ by: ["accountId"], where: { status: "approved", kind: { in: ["expense", "transfer"] }, ...(date && { date }) }, _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["accountId"], where: { status: "approved", kind: "in", ...(date && { date }) }, _sum: { amount: true } }),
    db.finEntry.groupBy({ by: ["toAccountId"], where: { status: "approved", kind: "transfer", ...(date && { date }) }, _sum: { amount: true } }),
  ]);
  const sum = (rows: { _sum: { amount: number | null } }[]) => rows.reduce((s, r) => s + (r._sum.amount ?? 0), 0);
  return accounts.map((a) => {
    const spent = sum(out.filter((r) => r.accountId === a.id));
    const received = sum(inn.filter((r) => r.accountId === a.id)) + sum(tin.filter((r) => r.toAccountId === a.id));
    return { ...a, received, spent, balance: a.opening + received - spent };
  });
}

/** Category tree: main categories with their subs, in order. */
export async function categoryTree() {
  const all = await db.finCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return all.filter((c) => !c.parentId).map((p) => ({ ...p, subs: all.filter((c) => c.parentId === p.id) }));
}

/** Company spending only (not personal, not transfers). */
export const companyExpense = (extra: Prisma.FinEntryWhereInput = {}): Prisma.FinEntryWhereInput => ({ kind: "expense", personal: false, status: "approved", ...extra });

/** Who approves big expenses and gets finance alerts: Super Admins and roles with Finance → Approve. */
export async function financeApproverIds() {
  const users = await db.user.findMany({
    where: { active: true, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { permissions: { some: { module: "finance", action: "approve", scope: { not: "none" } } } } } } }] },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

export const pkr = (n: number) => `Rs ${Math.round(n).toLocaleString("en-PK")}`;

/** Filters shared by the entries list and its Excel export. */
export function entryWhere(sp: { month?: string; from?: string; to?: string; holder?: string; cat?: string; kind?: string; q?: string; proof?: string; status?: string; party?: string; tag?: string }, personal: boolean, tree: Awaited<ReturnType<typeof categoryTree>>, opts: { /** One holder picked by someone with Sir personal access: show its personal entries too. */ bothWithHolder?: boolean } = {}): Prisma.FinEntryWhereInput {
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? parse(sp.month, "yyyy-MM", new Date()) : null;
  const q = sp.q?.trim();
  const catIds = sp.cat ? [sp.cat, ...(tree.find((c) => c.id === sp.cat)?.subs.map((s) => s.id) ?? [])] : null;
  // A Sir personal category picked (Entries → Category): its entries are personal, so show them.
  const catPersonal = !!sp.cat && !!tree.find((c) => c.id === sp.cat || c.subs.some((x) => x.id === sp.cat))?.personal;
  const both = opts.bothWithHolder && ((!!sp.holder && sp.holder !== "all") || catPersonal);
  return {
    ...(both ? {} : { personal }),
    ...(month && { date: { gte: startOfMonth(month), lte: endOfMonth(month) } }),
    // A period (week / quarter / year reports and their Excel): from–to as yyyy-MM-dd.
    ...(!month && sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) && sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) && { date: { gte: new Date(`${sp.from}T00:00:00`), lte: new Date(`${sp.to}T23:59:59.999`) } }),
    ...(sp.holder && sp.holder !== "all" && { OR: [{ accountId: sp.holder }, { toAccountId: sp.holder }] }),
    ...(catIds && { categoryId: { in: catIds } }),
    ...(sp.kind && { kind: sp.kind }),
    ...(sp.proof && PROOF_WHERE[sp.proof]),
    ...(sp.status && { status: sp.status }),
    // "To" filter: any part of the name (K-Electric, Imtiaz…).
    ...(sp.party?.trim() && { party: { contains: sp.party.trim() } }),
    ...(sp.tag && { tags: { contains: sp.tag } }),
    ...(q && { AND: [{ OR: [{ description: { contains: q } }, { party: { contains: q } }, { notes: { contains: q } }, { billNo: { contains: q } }, { ocrText: { contains: q } }] }] }),
  };
}

/** Proof filters: no bill/receipt yet, proof added but not checked, checked by the boss / accounts. */
export const PROOF_WHERE: Record<string, Prisma.FinEntryWhereInput> = {
  missing: { receipt: null, proofs: { none: {} } },
  unverified: { verifiedAt: null, OR: [{ receipt: { not: null } }, { proofs: { some: {} } }] },
  verified: { verifiedAt: { not: null } },
};

export type FinConfig = {
  /** Entries of this amount or more can't be saved without a bill/receipt (0 = never blocked, only flagged). */
  proofAbove: number;
  /** Expenses of this amount or more wait for the boss's approval before they count (0 = no approval). */
  approvalAbove: number;
  /** Months up to and including this one ("yyyy-MM") are closed: entries can't be added, edited or deleted. */
  closedThrough: string;
  /** The owner gets an instant notification for any single expense of this amount or more (0 = off). */
  alertAbove: number;
};
const FIN_DEFAULTS: FinConfig = { proofAbove: 0, approvalAbove: 0, closedThrough: "", alertAbove: 0 };
export async function financeConfig(): Promise<FinConfig> {
  const row = await db.setting.findUnique({ where: { key: "finance.config" } });
  try { return { ...FIN_DEFAULTS, ...(row ? JSON.parse(row.value) : {}) }; } catch { return FIN_DEFAULTS; }
}
export async function saveFinanceConfig(patch: Partial<FinConfig>) {
  const value = JSON.stringify({ ...(await financeConfig()), ...patch });
  await db.setting.upsert({ where: { key: "finance.config" }, update: { value }, create: { key: "finance.config", value } });
}
/** True when the date falls in a closed month. */
export const isClosed = (date: Date, cfg: FinConfig) => !!cfg.closedThrough && date.toISOString().slice(0, 7) <= cfg.closedThrough;

/** Short Pakistani format for big numbers: Rs 15.3 lac, Rs 1.27 crore; smaller amounts in full. */
export const lakh = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? "−" : "";
  if (a >= 1e7) return `${sign}Rs ${(a / 1e7).toFixed(2).replace(/\.?0+$/, "")} crore`;
  if (a >= 1e5) return `${sign}Rs ${(a / 1e5).toFixed(1).replace(/\.0$/, "")} lac`;
  return `${sign}Rs ${Math.round(a).toLocaleString("en-PK")}`;
};

/** Possible duplicates: same holder, same amount, same day and the same description. */
export function findDuplicates<T extends { id: string; accountId: string; amount: number; date: Date; description: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const k = `${r.accountId}|${r.amount}|${r.date.toISOString().slice(0, 10)}|${r.description.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Spent this month in a main category (with its sub-categories). */
async function spentIn(main: { id: string; children: { id: string }[] }, m: string) {
  const from = new Date(`${m}-01T00:00:00`), to = new Date(from.getFullYear(), from.getMonth() + 1, 0, 23, 59, 59);
  return (await db.finEntry.aggregate({ where: { ...companyExpense(), categoryId: { in: [main.id, ...main.children.map((c) => c.id)] }, date: { gte: from, lte: to } }, _sum: { amount: true } }))._sum.amount ?? 0;
}

/** Month-end projection at the current pace (from day 7, so one big early bill doesn't scare anyone). */
export function budgetPace(spent: number, now = new Date()) {
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return now.getDate() >= 7 ? Math.round((spent / now.getDate()) * days) : null;
}

/** After an expense: warn the approvers once when its main category reaches its warning % (default 80) and 100%. */
export async function checkBudget(categoryId: string | null, date: Date) {
  if (!categoryId) return;
  const cat = await db.finCategory.findUnique({ where: { id: categoryId }, include: { children: { select: { id: true } } } });
  const main = cat?.parentId ? await db.finCategory.findUnique({ where: { id: cat.parentId }, include: { children: { select: { id: true } } } }) : cat;
  if (!main) return;
  const budget = await db.finBudget.findUnique({ where: { categoryId: main.id } });
  if (!budget || budget.amount <= 0) return;
  const m = date.toISOString().slice(0, 7);
  const spent = await spentIn(main, m);
  const pct = (spent / budget.amount) * 100;
  const level = pct >= 100 ? 100 : pct >= budget.alertPct ? budget.alertPct : 0;
  if (!level) return;
  await budgetAlert(budget, main.name, m, level, level === 100 ? `${main.name} is over budget` : `${main.name} has used ${Math.round(pct)}% of its budget`, `${pkr(spent)} of ${pkr(budget.amount)} in ${m}`);
}

/** Sends a budget alert once per level per month (levels: 1 = on pace to go over, the warning %, 100 = over). */
async function budgetAlert(budget: { id: string; alerted: string | null }, name: string, m: string, level: number, title: string, body: string) {
  const done = budget.alerted?.startsWith(m) ? Number(budget.alerted.slice(8)) : 0;
  if (done >= level) return;
  await db.finBudget.update({ where: { id: budget.id }, data: { alerted: `${m}:${level}` } });
  const { notify } = await import("./notify");
  for (const uid of await financeApproverIds()) await notify(uid, title, { body, link: "/finance/budgets", email: level === 100 });
  void name;
}

/** Daily: categories still under their warning % but on pace to go over budget by month end get one early warning. */
export async function checkBudgetPace(now = new Date()) {
  if ((await (await import("./features")).disabledFeatures()).has("fin-budgetpace")) return 0;
  const m = now.toISOString().slice(0, 7);
  let sent = 0;
  for (const b of await db.finBudget.findMany({ where: { amount: { gt: 0 } }, include: { category: { include: { children: { select: { id: true } } } } } })) {
    const spent = await spentIn(b.category, m);
    const proj = budgetPace(spent, now);
    if (proj == null || proj <= b.amount || (spent / b.amount) * 100 >= b.alertPct) continue;
    await budgetAlert(b, b.category.name, m, 1, `${b.category.name} is on pace to go over budget`, `${pkr(spent)} spent so far; at this pace about ${pkr(proj)} by month end (budget ${pkr(b.amount)}).`);
    sent++;
  }
  return sent;
}

/** Monthly bills: due date and whether this month's payment is recorded. */
export async function billsForMonth(month: Date) {
  const m = month.toISOString().slice(0, 7);
  const bills = await db.finRecurring.findMany({ where: { active: true }, include: { category: { include: { parent: true } }, account: true }, orderBy: { dayOfMonth: "asc" } });
  const from = new Date(month.getFullYear(), month.getMonth(), 1), to = new Date(month.getFullYear(), month.getMonth() + 1, 0, 23, 59, 59);
  let paid = await db.finEntry.findMany({ where: { recurringId: { in: bills.map((b) => b.id) }, date: { gte: from, lte: to } }, select: { id: true, recurringId: true, amount: true, date: true } });
  // A K-Electric (etc.) payment entered in Entries without picking the bill still counts: link it.
  const open = bills.filter((b) => !paid.some((x) => x.recurringId === b.id) && b.lastPaid !== m);
  if (open.length) {
    await (await import("./bill-suggest")).autoLinkPayments(open, from, to).catch(() => {});
    paid = await db.finEntry.findMany({ where: { recurringId: { in: bills.map((b) => b.id) }, date: { gte: from, lte: to } }, select: { id: true, recurringId: true, amount: true, date: true } });
  }
  return bills.map((b) => {
    const p = paid.find((x) => x.recurringId === b.id);
    const due = new Date(month.getFullYear(), month.getMonth(), Math.min(b.dayOfMonth, to.getDate()));
    return { ...b, due, paidEntry: p ?? null, paid: !!p || b.lastPaid === m };
  });
}

/** Daily: remind approvers about monthly bills and supplier bills due within 3 days, and again on the day (or overdue). */
export async function sendBillReminders(today = new Date()) {
  const m = today.toISOString().slice(0, 7);
  const soon = new Date(today.getTime() + 3 * 86400000), endToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59);
  const bills = (await billsForMonth(today)).filter((b) => !b.paid);
  // reminded: "yyyy-MM" = 3-day reminder sent, "yyyy-MM:due" = due-day reminder sent too.
  const early = bills.filter((b) => b.due <= soon && b.due > endToday && !b.reminded?.startsWith(m));
  const dueNow = bills.filter((b) => b.due <= endToday && b.reminded !== `${m}:due`);
  const payables = await db.finPayable.findMany({ where: { status: "open", dueDate: { not: null, lte: soon } } });
  const pEarly = payables.filter((p) => p.dueDate! > endToday && !p.reminded);
  const pDue = payables.filter((p) => p.dueDate! <= endToday && p.reminded !== "due");
  const n = early.length + dueNow.length + pEarly.length + pDue.length;
  if (!n) return 0;
  const { notify } = await import("./notify");
  const line = (name: string, amount: number, due: Date, late: boolean) => `${name}: ${pkr(amount)} ${late && due < new Date(today.getFullYear(), today.getMonth(), today.getDate()) ? "overdue since" : late ? "due today," : "due"} ${due.toDateString().slice(4, 10)}`;
  const body = [
    ...dueNow.map((b) => line(b.name, b.amount, b.due, true)), ...pDue.map((p) => line(`${p.party} (supplier)`, p.amount, p.dueDate!, true)),
    ...early.map((b) => line(b.name, b.amount, b.due, false)), ...pEarly.map((p) => line(`${p.party} (supplier)`, p.amount, p.dueDate!, false)),
  ].join("\n");
  const late = dueNow.length + pDue.length;
  for (const uid of await financeApproverIds()) await notify(uid, late ? `${late} bill${late === 1 ? "" : "s"} due today or overdue` : `${n} bill${n === 1 ? "" : "s"} due soon`, { body, link: "/finance/bills?view=calendar" });
  if (early.length) await db.finRecurring.updateMany({ where: { id: { in: early.map((b) => b.id) } }, data: { reminded: m } });
  if (dueNow.length) await db.finRecurring.updateMany({ where: { id: { in: dueNow.map((b) => b.id) } }, data: { reminded: `${m}:due` } });
  if (pEarly.length) await db.finPayable.updateMany({ where: { id: { in: pEarly.map((p) => p.id) } }, data: { reminded: "soon" } });
  if (pDue.length) await db.finPayable.updateMany({ where: { id: { in: pDue.map((p) => p.id) } }, data: { reminded: "due" } });
  return n;
}

/** Tidy tags: comma separated, trimmed, unique, max 6. */
export const cleanTags = (raw: string) => [...new Set(raw.split(",").map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean).map((t) => t.slice(0, 30)))].slice(0, 6).join(", ") || null;
export const tagList = (tags: string | null) => (tags ? tags.split(",").map((t) => t.trim()).filter(Boolean) : []);
/** Same payee written differently: "K-Electric", "k electric", "KElectric " all match. */
export const payeeKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Finance category for an HR expense claim category. */
export async function categoryForClaim(claimCategory: string) {
  const map: Record<string, [string, string?]> = {
    Fuel: ["Employee & HR", "Conveyance"], Travel: ["Employee & HR", "Conveyance"], "Site visit": ["Employee & HR", "Conveyance"],
    "Client meeting": ["Entertainment", "Guest Lunches/Dinners"], "Mobile / internet": ["Facilities & Office", "Utilities"],
    "Office supplies": ["Facilities & Office", "Stationery"], Marketing: ["Marketing"], Other: ["Miscellaneous"],
  };
  const [main, sub] = map[claimCategory] ?? ["Miscellaneous"];
  const m = await db.finCategory.findFirst({ where: { parentId: null, name: main } });
  if (!m) return null;
  return (sub && (await db.finCategory.findFirst({ where: { parentId: m.id, name: sub } }))?.id) || m.id;
}

export type CheckRow = { id: string; date: Date; description: string; amount: number; account: string; why: string };
/** Warnings worth a look for a month (never blocking): unusual amounts, Sundays/holidays, round cash without a bill, the same payee paid twice in a week, late entries, possible double entries. */
export async function financeChecks(from: Date, to: Date) {
  const rows = await db.finEntry.findMany({ where: { status: "approved", kind: "expense", personal: false, date: { gte: from, lte: to } }, include: { account: true, _count: { select: { proofs: true } } }, orderBy: { date: "asc" } });
  const history = await db.finEntry.groupBy({ by: ["party"], where: { status: "approved", kind: "expense", party: { in: [...new Set(rows.map((r) => r.party).filter((p): p is string => !!p))] }, date: { gte: new Date(from.getTime() - 180 * 86400000), lt: from } }, _avg: { amount: true }, _count: true });
  const holidays = await db.holiday.findMany({ where: { date: { gte: from, lte: to } } });
  const day = (d: Date) => d.toISOString().slice(0, 10);
  const holi = new Map(holidays.map((h) => [day(h.date), h.name]));
  const row = (r: (typeof rows)[number], why: string): CheckRow => ({ id: r.id, date: r.date, description: r.description, amount: r.amount, account: r.account.name, why });
  const hasProof = (r: (typeof rows)[number]) => !!r.receipt || r._count.proofs > 0;
  const unusual: CheckRow[] = [], offDay: CheckRow[] = [], roundCash: CheckRow[] = [], repeat: CheckRow[] = [], late: CheckRow[] = [];
  // Salaries, overtime and allowances change every month by design: not "unusual".
  const payLike = (r: (typeof rows)[number]) => /salar|overtime|allowance|commission|advance|loan/i.test(r.description);
  for (const r of rows) {
    const h = r.party && !payLike(r) ? history.find((x) => x.party === r.party) : null;
    if (h && h._count >= 3 && h._avg.amount && r.amount > h._avg.amount * 1.6 && r.amount - h._avg.amount > 2000) unusual.push(row(r, `${Math.round((r.amount / h._avg.amount - 1) * 100)}% more than usual for ${r.party} (avg ${pkr(h._avg.amount)})`));
    if (r.date.getDay() === 0 || holi.has(day(r.date))) offDay.push(row(r, r.date.getDay() === 0 ? "On a Sunday" : `On a holiday (${holi.get(day(r.date))})`));
    if (r.amount >= 5000 && r.amount % 1000 === 0 && !hasProof(r) && !payLike(r)) roundCash.push(row(r, "Round amount with no bill"));
    if (!r.importKey && r.createdAt.getTime() - r.date.getTime() > 7 * 86400000) late.push(row(r, `Entered ${Math.round((r.createdAt.getTime() - r.date.getTime()) / 86400000)} days after the date`));
  }
  const byParty = new Map<string, typeof rows>();
  for (const r of rows) if (r.party && r.amount >= 2000 && !payLike(r)) byParty.set(r.party.toLowerCase(), [...(byParty.get(r.party.toLowerCase()) ?? []), r]);
  for (const list of byParty.values()) for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]!, b = list[i]!;
    if (b.date.getTime() - a.date.getTime() <= 7 * 86400000 && Math.abs(a.amount - b.amount) < 1) repeat.push(row(b, `${b.party} paid ${pkr(b.amount)} again within a week (also ${a.date.toDateString().slice(4, 10)})`));
  }
  const dups = findDuplicates(rows).map((g) => row(g[1]!, `${g.length} entries: same person, amount, day and description`));
  return { unusual, offDay, roundCash, repeat, late, dups, total: unusual.length + offDay.length + roundCash.length + repeat.length + late.length + dups.length };
}

export const HEAD_OFFICE = "Head office (DHA)";
/**
 * What a user may see in Finance (Access permissions → Finance → Read):
 * all = everything · branch = money holders of their own office (user's branch = holder's office) · own/team = entries they entered.
 */
export function financeLimit(user: { id: string; isSuperAdmin: boolean; branchName: string | null; perms: unknown }): Prisma.FinEntryWhereInput | null {
  const s = scopeFor(user as never, "finance");
  if (s === "all" || s === "none") return null;
  if (s === "branch" && user.branchName) return { OR: [{ account: { branch: user.branchName } }, { toAccount: { branch: user.branchName } }] };
  return { createdById: user.id };
}
/**
 * Private money holders (e.g. Samad's) a person may NOT see: private, and they're not on its "who can see" list.
 * (Written without NOT on the nullable list, so an empty list hides it.)
 */
const hiddenHolder = (userId: string): Prisma.FinAccountWhereInput => ({ restricted: true, OR: [{ viewers: null }, { NOT: { viewers: { contains: userId } } }] });
/** Entries of private money holders are hidden from people without boss view who aren't on the holder's list (totals still count them). */
export function privateHidden(user: { id?: string; isSuperAdmin: boolean; perms: unknown }): Prisma.FinEntryWhereInput | null {
  if (user.isSuperAdmin || scopeFor(user as never, "finance.boss") !== "none" || scopeFor(user as never, "finance.private") !== "none") return null;
  const h = hiddenHolder(user.id ?? "-");
  return { NOT: { OR: [{ account: h }, { toAccount: h }] } };
}
/** What a person may see in lists of single entries: their Finance limit plus private holders hidden. */
export function listLimit(user: { id: string; isSuperAdmin: boolean; branchName: string | null; perms: unknown }): Prisma.FinEntryWhereInput | null {
  const parts = [financeLimit(user), privateHidden(user)].filter((x): x is Prisma.FinEntryWhereInput => !!x);
  return parts.length ? { AND: parts } : null;
}
/** Holders a person may pick when adding an entry (private ones only for boss view). */
export function holderPick(user: { id: string; isSuperAdmin: boolean; branchName: string | null; perms: unknown }): Prisma.FinAccountWhereInput {
  return { ...holderLimit(user), ...(privateHidden(user) ? { NOT: hiddenHolder(user.id) } : {}) };
}
export function holderLimit(user: { id: string; isSuperAdmin: boolean; branchName: string | null; perms: unknown }): Prisma.FinAccountWhereInput | null {
  const s = scopeFor(user as never, "finance");
  if (s === "all" || s === "none") return null;
  if (s === "branch" && user.branchName) return { branch: user.branchName };
  return { entries: { some: { createdById: user.id } } };
}
/**
 * Finance → Settings → "Who can use what": per person, the money holders they may pay from and the categories they
 * see when adding entries (e.g. Bushra: Bushra, Muhammad, Mubeen sir, Sir personal cash; Marketing (general) only).
 * Nothing ticked for a person = no limit. Super Admins are never limited.
 */
export const USER_LIMITS_KEY = "finance.userLimits";
/** transferTo: holders they may SEND money to in a transfer (nothing ticked = anyone). The sender must still be one of `holders`. */
export type UserLimit = { holders?: string[]; categories?: string[]; transferTo?: string[] };
export async function financeUserLimits(): Promise<Record<string, UserLimit>> {
  try { return JSON.parse((await db.setting.findUnique({ where: { key: USER_LIMITS_KEY } }))?.value || "{}"); } catch { return {}; }
}
export async function ownHolderWhere(user: { id: string; isSuperAdmin: boolean }): Promise<Prisma.FinAccountWhereInput> {
  if (user.isSuperAdmin) return {};
  const h = (await financeUserLimits())[user.id]?.holders;
  return h?.length ? { id: { in: h } } : {};
}
/** Holders this person may send money TO in a transfer: anyone unless "Can send transfers to" is ticked for them. */
export async function transferToWhere(user: { id: string; isSuperAdmin: boolean }): Promise<Prisma.FinAccountWhereInput> {
  if (user.isSuperAdmin) return {};
  const t = (await financeUserLimits())[user.id]?.transferTo;
  return t?.length ? { id: { in: t } } : {};
}
/** Categories this person may pick (null = all). */
export async function allowedCategories(user: { id: string; isSuperAdmin: boolean }): Promise<Set<string> | null> {
  if (user.isSuperAdmin) return null;
  const c = (await financeUserLimits())[user.id]?.categories;
  return c?.length ? new Set(c) : null;
}
/** Office filter (?office=): a branch name, or "head" for holders without an office. */
export const officeWhere = (office?: string): Prisma.FinEntryWhereInput | null => (!office ? null : office === "head" ? { account: { branch: null } } : { account: { branch: office } });
export async function officeNames() {
  const rows = await db.finAccount.findMany({ where: { branch: { not: null } }, select: { branch: true }, distinct: ["branch"] });
  return rows.map((r) => r.branch!).sort();
}

/** Voucher number: PV-yyyyMM-last 5 of the entry id (the same number every time it is printed). */
export const voucherNo = (e: { id: string; date: Date }) => `PV-${e.date.toISOString().slice(0, 7).replace("-", "")}-${e.id.slice(-5).toUpperCase()}`;

/**
 * One-time clean-up (Dec 2026): sub-categories in the same category whose names differ only by a plural "s", case
 * or spacing ("Refreshment" / "Refreshments") become one. Entries, bills and budgets move to the one with more
 * entries; the other is removed. A Setting row remembers it ran.
 */
export async function mergeDuplicateCategories() {
  const flag = "finance.mergeDupCats.v1";
  if (await db.setting.findUnique({ where: { key: flag } })) return 0;
  const cats = await db.finCategory.findMany({ include: { _count: { select: { entries: true, children: true } } } });
  const key = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(es|s)$/, "");
  const groups = new Map<string, typeof cats>();
  for (const c of cats) { const k = `${c.parentId ?? "-"}|${key(c.name)}`; groups.set(k, [...(groups.get(k) ?? []), c]); }
  let merged = 0;
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const [keep, ...rest] = [...list].sort((a, b) => b._count.entries - a._count.entries || a.name.length - b.name.length);
    for (const c of rest) {
      if (c._count.children) continue;
      await db.finEntry.updateMany({ where: { categoryId: c.id }, data: { categoryId: keep!.id } });
      await db.finRecurring.updateMany({ where: { categoryId: c.id }, data: { categoryId: keep!.id } }).catch(() => {});
      await db.finBudget.deleteMany({ where: { categoryId: c.id } }).catch(() => {});
      await db.finCategory.delete({ where: { id: c.id } }).catch(() => {});
      merged++;
    }
  }
  await db.setting.create({ data: { key: flag, value: new Date().toISOString() } });
  return merged;
}

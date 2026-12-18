// Import the company's expense workbook (TAA expense sheet): BUSHRA / SAMAD / OTHER ENTRIES and Sir Personal Expense.
// Columns are found by their header names, spelling of categories is tidied, and re-importing the same rows is
// skipped (each row gets a fingerprint), so the sheet can be imported again after more rows are added.
import { createHash } from "node:crypto";
import ExcelJS from "exceljs";
import { db } from "./db";
import { ensureFinanceDefaults, payeeKey } from "./finance";

const MAIN: Record<string, string> = {
  entertainment: "Entertainment", "facilities & office": "Facilities & Office", groceries: "Groceries", "employee & hr": "Employee & HR",
  "marketing expense": "Marketing", marketing: "Marketing", miscellenious: "Miscellaneous", miscellaneous: "Miscellaneous", "personal expense": "Owner personal",
};
const SUB: Record<string, string> = {
  conveyence: "Conveyance", conveyance: "Conveyance", salaries: "Salaries", overtime: "Overtime", "advance/loan": "Advance/Loan", commission: "Commission",
  "office equipemnt": "Office Equipment", "office equipment": "Office Equipment", "repair & main": "Repair & Maintenance", "repair & main.": "Repair & Maintenance",
  statinoery: "Stationery", stationery: "Stationery", utilities: "Utilities", maintenance: "Maintenance", rent: "Rent", "chai/coffee/juices": "Chai/Coffee/Juices",
  "guest lunches/dinners": "Guest Lunches/Dinners", refreshments: "Refreshments", "it & software": "IT & Software", "social media ads": "Social Media Ads",
  subscriptions: "Subscriptions", "web hosting/domains": "Web Hosting/Domains", "petty cash to staff": "Petty cash to staff", miscellenious: "Miscellaneous", miscellaneous: "Miscellaneous",
};
const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const cellText = (v: ExcelJS.CellValue): string => {
  if (v == null) return "";
  if (typeof v === "object" && !(v instanceof Date)) {
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("text" in v) return String(v.text);
  }
  return String(v);
};
const cellNum = (v: ExcelJS.CellValue) => { const n = typeof v === "number" ? v : typeof v === "object" && v && "result" in v ? Number(v.result) : Number(cellText(v).replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** A date from a cell: a real Excel date, an Excel day number, or typed text (22/12/2026, 22-12-26, 22-Dec-2026, 22 December 2026, 2026-12-22). */
const cellDate = (v: ExcelJS.CellValue): Date | null => {
  if (v instanceof Date) return v;
  if (typeof v === "object" && v && "result" in v) return cellDate(v.result as ExcelJS.CellValue);
  if (typeof v === "number" && v > 30000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
  const t = cellText(v).trim().toLowerCase();
  if (!t) return null;
  const mk = (y: number, m: number, d: number) => { if (y < 100) y += 2000; const x = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && d >= 1 && d <= 31 && x.getUTCDate() === d ? x : null; };
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return mk(+m[1]!, +m[2]!, +m[3]!);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return mk(+m[3]!, +m[2]!, +m[1]!); // Pakistan: day first
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*([a-z]{3})[a-z]*[\s\-/.,]*(\d{2,4})$/);
  if (m && MONTHS.includes(m[2]!)) return mk(+m[3]!, MONTHS.indexOf(m[2]!) + 1, +m[1]!);
  m = t.match(/^([a-z]{3})[a-z]*[\s\-/.,]*(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*(\d{2,4})$/);
  if (m && MONTHS.includes(m[1]!)) return mk(+m[3]!, MONTHS.indexOf(m[1]!) + 1, +m[2]!);
  return null;
};

export type ImportResult = { notes: string[]; added: number; skipped: number; perSheet: Record<string, number>; holders: string[] };
export const SHEET_TYPES = [["bushra", "BUSHRA entries (petty cash)"], ["samad", "SAMAD entries (marketing)"], ["other", "OTHER entries (paid by others)"], ["personal", "Sir Personal Expense"]] as const;
export type SheetType = (typeof SHEET_TYPES)[number][0];
export type PreviewRow = { sheet: string; date: string; kind: string; amount: number; description: string; party: string | null; category: string | null; holder: string };
export type ImportOpts = {
  replace?: boolean;
  /** Only rows on or after this day (rows before it are ignored even if they're in the file). */
  from?: Date | null;
  /** Only these sheets. */
  sheets?: SheetType[];
  /** Import rows even if the same row was imported before (the "skip rows already in AMS" box unticked). */
  again?: boolean;
  /** Work out what would be added, without saving anything. */
  dryRun?: boolean;
  /** Sheet check: read every row (already imported or not) into `rows`, save nothing. */
  compare?: boolean;
  /** Import only the rows with these keys (picked on the sheet check). */
  onlyKeys?: Set<string>;
};
export type SheetRow = { key: string; sheet: string; row: number; date: string; kind: string; amount: number; description: string; party: string | null; category: string | null; holderId: string; holder: string; toHolderId: string | null; toHolder: string | null; imported: boolean };

/** People who handle the Bahadurabad branch's cash (petty cash Bushra sends them is a transfer to the branch). */
const BRANCH_PEOPLE: [RegExp, string][] = [[/affan/i, "Affan"], [/riaz|riyaz/i, "Riaz"], [/faizan/i, "Faizan"]];
export const BRANCH_NAME = "Bahadurabad";

export async function importExpenseWorkbook(buffer: ArrayBuffer, userId: string, opts: ImportOpts = {}): Promise<ImportResult & { removed: number; preview: PreviewRow[]; rows: SheetRow[]; totals: Record<string, { in: number; out: number; transfers: number; first: string | null; last: string | null }> }> {
  const dry = !!opts.dryRun || !!opts.compare;
  if (!dry) await ensureFinanceDefaults();
  // Replace: remove what earlier imports added (entries typed in by hand stay).
  // Entries someone has worked on since (bill attached, checked, approved, linked to a bank line) are kept; the re-import skips them.
  const removed = opts.replace && !dry ? (await db.finEntry.deleteMany({ where: { importKey: { not: null }, proofs: { none: {} }, receipt: null, verifiedAt: null, approvedAt: null } })).count : 0;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  // Caches for holders and categories (created on first use).
  const accounts = await db.finAccount.findMany({ select: { id: true, name: true } });
  const holders = new Map(accounts.map((a) => [a.name.toLowerCase(), a.id]));
  const holderNames = new Map<string, string>(accounts.map((a) => [a.id, a.name]));
  const created: string[] = [];
  const holder = async (name: string, kind: string, branch?: string) => {
    const key = name.toLowerCase();
    if (!holders.has(key)) {
      // Preview: nothing is created, the new holder is only named.
      const id = dry ? `new:${name}` : (await db.finAccount.create({ data: { name, kind, branch } })).id;
      holders.set(key, id); holderNames.set(id, name); created.push(name);
    }
    return holders.get(key)!;
  };
  const cats = await db.finCategory.findMany();
  const catId = async (rawMain: string, rawSub: string) => {
    const mainKey = clean(rawMain).replace(/\(.*?\)/g, "").trim().toLowerCase();
    const mainName = MAIN[mainKey] ?? title(mainKey || "Miscellaneous");
    let main = cats.find((c) => !c.parentId && c.name.toLowerCase() === mainName.toLowerCase());
    if (!main) { main = dry ? { id: `new:${mainName}`, name: mainName, parentId: null, personal: false } as (typeof cats)[number] : await db.finCategory.create({ data: { name: mainName, sortOrder: 50 } }); cats.push(main); }
    const subKey = clean(rawSub).toLowerCase();
    if (!subKey || subKey === "none" || subKey === mainKey) return { id: main.id, personal: main.personal };
    const subName = SUB[subKey] ?? title(clean(rawSub));
    let sub = cats.find((c) => c.parentId === main!.id && c.name.toLowerCase() === subName.toLowerCase());
    if (!sub) { sub = dry ? { id: `new:${mainName} › ${subName}`, name: subName, parentId: main.id, personal: main.personal } as (typeof cats)[number] : await db.finCategory.create({ data: { name: subName, parentId: main.id, personal: main.personal, sortOrder: 50 } }); cats.push(sub); }
    return { id: sub.id, personal: main.personal };
  };
  const ownerName = (s: string) => { const t = clean(s); if (/mubeen/i.test(t)) return { name: "Mubeen sir", kind: "owner" }; if (/^muhammad$/i.test(t)) return { name: "Muhammad", kind: "card" }; return { name: title(t.toLowerCase()) || "Unknown", kind: "person" }; };

  const seen = new Map<string, number>();
  const fingerprint = (sheet: string, parts: unknown[]) => {
    const base = `${sheet}|${parts.map((p) => (p instanceof Date ? p.toISOString().slice(0, 10) : String(p))).join("|")}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return createHash("sha1").update(`${base}|${n}`).digest("hex");
  };
  let rowNo = 0;
  const res = { notes: [] as string[], added: 0, skipped: 0, perSheet: {} as Record<string, number>, holders: created, removed, preview: [] as PreviewRow[], rows: [] as SheetRow[], totals: {} as Record<string, { in: number; out: number; transfers: number; first: string | null; last: string | null }> };
  const catName = (id: unknown) => { const c = cats.find((x) => x.id === id); if (!c) return null; const parent = c.parentId ? cats.find((x) => x.id === c.parentId) : null; return parent ? `${parent.name} › ${c.name}` : c.name; };
  // One spelling per payee: "qasim", "Qasim " and "QASIM" all become the first one seen.
  const payees = new Map<string, string>();
  const add = async (sheet: string, data: Parameters<typeof db.finEntry.create>[0]["data"], key: string) => {
    if (opts.compare) {
      const exists = !!(await db.finEntry.findUnique({ where: { importKey: key }, select: { id: true } }));
      res.rows.push({ key, sheet, row: rowNo, date: (data.date as Date).toISOString().slice(0, 10), kind: String(data.kind), amount: Number(data.amount), description: String(data.description ?? ""), party: (data.party as string | null) ?? null, category: catName(data.categoryId), holderId: String(data.accountId), holder: holderNames.get(String(data.accountId)) ?? "", toHolderId: data.toAccountId ? String(data.toAccountId) : null, toHolder: data.toAccountId ? holderNames.get(String(data.toAccountId)) ?? null : null, imported: exists });
      return;
    }
    if (opts.onlyKeys && !opts.onlyKeys.has(key)) return;
    if (await db.finEntry.findUnique({ where: { importKey: key } })) {
      if (!opts.again) { res.skipped++; return; }
      key = `${key}~${Date.now().toString(36)}`; // imported again on purpose: a new key so both stay
    }
    const d = (data.date as Date).toISOString().slice(0, 10);
    const t = (res.totals[sheet] ??= { in: 0, out: 0, transfers: 0, first: null, last: null });
    if (data.kind === "in") t.in += Number(data.amount); else if (data.kind === "transfer") t.transfers += Number(data.amount); else t.out += Number(data.amount);
    if (!t.first || d < t.first) t.first = d;
    if (!t.last || d > t.last) t.last = d;
    if (dry) {
      res.preview.push({ sheet, date: d, kind: String(data.kind), amount: Number(data.amount), description: String(data.description ?? ""), party: (data.party as string | null) ?? null, category: catName(data.categoryId), holder: holderNames.get(String(data.accountId)) ?? "" });
      res.added++; res.perSheet[sheet] = (res.perSheet[sheet] ?? 0) + 1;
      return;
    }
    if (typeof data.party === "string" && data.party) {
      const k = payeeKey(data.party);
      if (!payees.has(k)) payees.set(k, data.party.length > 2 && data.party === data.party.toLowerCase() ? title(data.party) : data.party);
      data = { ...data, party: payees.get(k) };
    }
    await db.finEntry.create({ data: { ...data, importKey: key, createdById: userId } });
    res.added++; res.perSheet[sheet] = (res.perSheet[sheet] ?? 0) + 1;
  };

  for (const ws of wb.worksheets) {
    const name = ws.name.toUpperCase();
    const type = name.includes("BUSHRA") ? "bushra" : name.includes("SAMAD") ? "samad" : name.includes("OTHER") ? "other" : name.includes("PERSONAL") ? "personal" : null;
    if (!type || (opts.sheets && !opts.sheets.includes(type))) continue;
    // Header row: the row whose cells include "date" and "amount…".
    let header = 0; const col: Record<string, number> = {};
    ws.eachRow((row, r) => {
      if (header) return;
      const cells = (row.values as ExcelJS.CellValue[]).map((v) => cellText(v).toLowerCase().trim());
      if (cells.includes("date") && cells.some((c) => c.startsWith("amount")) && cells.some((c) => c.startsWith("description"))) {
        header = r;
        cells.forEach((c, i) => {
          if (c === "date") col.date = i; else if (c.startsWith("categ") || c.startsWith("caterg")) col.cat = i; else if (c.startsWith("sub")) col.sub = i;
          else if (c.startsWith("description")) col.desc = i; else if (c.startsWith("amount")) col.amount = i; else if (c.startsWith("received")) col.received = i;
          else if (c.startsWith("paid to")) col.paidTo = i; else if (c.startsWith("paid by")) col.paidBy = i; else if (c.startsWith("notes")) col.notes = i;
        });
      }
    });
    if (!header || !col.date || !col.amount) { res.notes.push(`${ws.name}: couldn't find the header row (needs Date, Amount and Description columns), so nothing was read.`); continue; }
    const why = { rows: 0, badDate: 0, badExample: "", before: 0, lastDate: "", noAmount: 0 };
    const sheetHolder = type === "bushra" ? await holder("Bushra (petty cash)", "petty") : type === "samad" ? await holder("Samad (marketing)", "card") : type === "personal" ? await holder("Sir personal cash", "petty") : null;

    for (let r = header + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      rowNo = r;
      const v = (k: string) => (col[k] ? row.getCell(col[k]).value : null);
      const date = cellDate(v("date"));
      const amount = cellNum(v("amount")), received = cellNum(v("received"));
      if (!date) { if (amount > 0 || received > 0) { why.badDate++; why.badExample ||= `row ${r}: “${cellText(v("date")) || "empty"}”`; } continue; }
      why.rows++;
      const iso = date.toISOString().slice(0, 10);
      if (iso > why.lastDate) why.lastDate = iso;
      if (opts.from && date < opts.from) { why.before++; continue; } // already in AMS (entries before the chosen day)
      if (!(amount > 0) && !(received > 0)) why.noAmount++;
      const cat = clean(cellText(v("cat"))), sub = clean(cellText(v("sub"))), desc = clean(cellText(v("desc"))) || cat || "Expense";
      const paidTo = clean(cellText(v("paidTo"))), notes = clean(cellText(v("notes"))) || null;
      const personal = type === "personal";
      if (received > 0 && sheetHolder) {
        await add(ws.name, { date, kind: "in", amount: received, accountId: sheetHolder, description: personal ? "Money received for Sir personal cash" : "Petty cash received", personal }, fingerprint(ws.name, ["in", date, received, r]));
      }
      if (!(amount > 0)) continue;
      const from = sheetHolder ?? (await holder(ownerName(cellText(v("paidBy"))).name, ownerName(cellText(v("paidBy"))).kind));
      // Internal transfer to someone who keeps their own sheet (Samad, Bushra): money moving between holders, counted
      // once when they spend it. Petty cash handed to staff who don't keep a sheet (Affan, Faizan, …) is spending.
      const isTransfer = /internal transfer/i.test(cat) || /petty ?cash/i.test(desc) || /^petty cash$/i.test(cat);
      if (isTransfer && paidTo && /samad|bushra/i.test(paidTo)) {
        const to = /samad/i.test(paidTo) ? await holder("Samad (marketing)", "card") : await holder("Bushra (petty cash)", "petty");
        if (to !== from) { await add(ws.name, { date, kind: "transfer", amount, accountId: from, toAccountId: to, description: desc, notes }, fingerprint(ws.name, ["r", date, amount, desc, paidTo])); continue; }
      }
      const branchPerson = isTransfer && !sub ? BRANCH_PEOPLE.find(([re]) => re.test(paidTo) || re.test(desc)) : undefined;
      if (branchPerson && !personal) {
        const to = await holder(`${branchPerson[1]} (${BRANCH_NAME})`, "petty", BRANCH_NAME);
        await add(ws.name, { date, kind: "transfer", amount, accountId: from, toAccountId: to, description: desc, notes }, fingerprint(ws.name, ["r", date, amount, desc, paidTo]));
        continue;
      }
      if (isTransfer && !personal) {
        const c = sub ? await catId("Marketing", sub) : /\bapp\b|software|cloud|meta|ad.?s\b/i.test(desc) ? await catId("Marketing", "IT & Software") : await catId("Miscellaneous", "Petty cash to staff");
        await add(ws.name, { date, kind: "expense", amount, accountId: from, categoryId: c.id, description: desc, party: paidTo || null, notes }, fingerprint(ws.name, ["r", date, amount, desc, paidTo]));
        continue;
      }
      // Sir Personal rows go to the existing owner-personal category (no second "Personal Expense").
      const ownPersonal = personal ? cats.find((x) => !x.parentId && x.personal) : undefined;
      const c = personal ? (ownPersonal ? { id: ownPersonal.id, personal: true } : await catId("Personal Expense", "")) : await catId(cat, sub);
      await add(ws.name, { date, kind: "expense", amount, accountId: from, categoryId: c.id, description: desc, party: paidTo || null, notes, personal: personal || c.personal }, fingerprint(ws.name, ["r", date, amount, desc, paidTo]));
    }
    res.notes.push(`${ws.name}: ${why.rows} dated rows, latest date ${why.lastDate || "none"}${opts.from && why.before ? `; ${why.before} before ${opts.from.toISOString().slice(0, 10)} skipped` : ""}${why.badDate ? `; ${why.badDate} row(s) with an amount but a date AMS can't read (${why.badExample})` : ""}.`);
  }
  // A ticked sheet that isn't in the file at all.
  for (const t of opts.sheets ?? []) {
    const label = SHEET_TYPES.find(([k]) => k === t)?.[1] ?? t;
    if (!wb.worksheets.some((ws) => { const n = ws.name.toUpperCase(); return t === "bushra" ? n.includes("BUSHRA") : t === "samad" ? n.includes("SAMAD") : t === "other" ? n.includes("OTHER") : n.includes("PERSONAL"); }))
      res.notes.push(`${label}: no sheet with “${t === "personal" ? "PERSONAL" : t.toUpperCase()}” in its name in this file (sheets: ${wb.worksheets.map((w) => w.name).join(", ")}).`);
  }
  return res;
}

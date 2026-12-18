// Finance → Check against my sheet: every row of the expense workbook matched with what is in AMS, so the owner sees
// what's missing in AMS, what's in AMS but not in the sheet, and where each holder's balance differs.
import { db } from "./db";
import { balances } from "./finance";
import { importExpenseWorkbook, type SheetRow } from "./finance-import";

const DAY = 86_400_000;
export type ReconEntry = { id: string; date: string; kind: string; amount: number; description: string; party: string | null; holder: string; toHolder: string | null; imported: boolean };
export type HolderCheck = { id: string; name: string; sheetIn: number; sheetOut: number; sheetNet: number; amsIn: number; amsOut: number; amsNet: number; amsBalance: number | null; missing: number; extra: number };

/**
 * Matching: a sheet row and an AMS entry are the same when they were imported from that row (same import key), or
 * when they're for the same holder, same kind (spent / received / transfer), same amount (to the rupee) and at most
 * 3 days apart — the nearest date wins. So entries typed by hand are matched too.
 */
export async function reconcileWorkbook(buffer: ArrayBuffer, userId: string, opts: { from?: Date | null; sheets?: ("bushra" | "samad" | "other" | "personal")[] } = {}) {
  const { rows } = await importExpenseWorkbook(buffer, userId, { compare: true, from: opts.from ?? null, sheets: opts.sheets });
  const real = rows.filter((r) => !r.holderId.startsWith("new:"));
  const holderIds = [...new Set(real.flatMap((r) => [r.holderId, ...(r.toHolderId && !r.toHolderId.startsWith("new:") ? [r.toHolderId] : [])]))];
  const dates = rows.map((r) => r.date).sort();
  const from = dates.length ? new Date(+new Date(`${dates[0]}T00:00:00Z`) - 3 * DAY) : new Date();
  const to = dates.length ? new Date(+new Date(`${dates.at(-1)}T00:00:00Z`) + 4 * DAY) : new Date();
  const entries = holderIds.length ? await db.finEntry.findMany({
    where: { date: { gte: from, lt: to }, OR: [{ accountId: { in: holderIds } }, { toAccountId: { in: holderIds } }] },
    select: { id: true, date: true, kind: true, amount: true, description: true, party: true, accountId: true, toAccountId: true, importKey: true, account: { select: { name: true } }, toAccount: { select: { name: true } } },
    orderBy: { date: "asc" },
  }) : [];
  const used = new Set<string>();
  const byKey = new Map(entries.filter((e) => e.importKey).map((e) => [e.importKey!, e]));
  const matched = new Map<string, string>(); // sheet key → entry id
  // 1) imported from this row
  for (const r of rows) { const e = byKey.get(r.key); if (e) { matched.set(r.key, e.id); used.add(e.id); } }
  // 2) same holder, kind, amount, nearest date within 3 days
  for (const r of rows) {
    if (matched.has(r.key)) continue;
    const day = +new Date(`${r.date}T00:00:00Z`);
    let best: (typeof entries)[number] | null = null, bestGap = Infinity;
    for (const e of entries) {
      if (used.has(e.id) || e.kind !== r.kind || Math.abs(e.amount - r.amount) > 0.5 || e.accountId !== r.holderId) continue;
      if (r.kind === "transfer" && r.toHolderId && e.toAccountId !== r.toHolderId) continue;
      const gap = Math.abs(+e.date - day);
      if (gap <= 3 * DAY + 12 * 3_600_000 && gap < bestGap) { best = e; bestGap = gap; }
    }
    if (best) { matched.set(r.key, best.id); used.add(best.id); }
  }
  const missing: SheetRow[] = rows.filter((r) => !matched.has(r.key));
  // In AMS but not in the sheet: entries of these holders, inside the sheet's dates, that no row matched.
  const sheetFrom = dates[0] ?? "", sheetTo = dates.at(-1) ?? "";
  const extra: ReconEntry[] = entries.filter((e) => !used.has(e.id) && e.date.toISOString().slice(0, 10) >= sheetFrom && e.date.toISOString().slice(0, 10) <= sheetTo)
    .map((e) => ({ id: e.id, date: e.date.toISOString().slice(0, 10), kind: e.kind, amount: e.amount, description: e.description, party: e.party, holder: e.account?.name ?? "", toHolder: e.toAccount?.name ?? null, imported: !!e.importKey }));

  // Per holder: what the sheet says went in and out over its dates, what AMS has over the same dates, and AMS's balance now.
  const bal = new Map((await balances()).map((b) => [b.id, b.balance]));
  const names = new Map<string, string>([...rows.map((r) => [r.holderId, r.holder] as const), ...rows.filter((r) => r.toHolderId).map((r) => [r.toHolderId!, r.toHolder ?? ""] as const)]);
  const holders: HolderCheck[] = [...names.entries()].map(([id, name]) => {
    const flow = (inn: (x: { kind: string; from: string; to: string | null }) => boolean, out: (x: { kind: string; from: string; to: string | null }) => boolean, list: { kind: string; from: string; to: string | null; amount: number }[]) =>
      [list.filter(inn).reduce((s, x) => s + x.amount, 0), list.filter(out).reduce((s, x) => s + x.amount, 0)] as const;
    const isIn = (x: { kind: string; from: string; to: string | null }) => (x.kind === "in" && x.from === id) || (x.kind === "transfer" && x.to === id);
    const isOut = (x: { kind: string; from: string; to: string | null }) => (x.kind === "expense" && x.from === id) || (x.kind === "transfer" && x.from === id);
    const [sIn, sOut] = flow(isIn, isOut, rows.map((r) => ({ kind: r.kind, from: r.holderId, to: r.toHolderId, amount: r.amount })));
    const inRange = entries.filter((e) => { const d = e.date.toISOString().slice(0, 10); return d >= sheetFrom && d <= sheetTo; });
    const [aIn, aOut] = flow(isIn, isOut, inRange.map((e) => ({ kind: e.kind, from: e.accountId, to: e.toAccountId, amount: e.amount })));
    return {
      id, name, sheetIn: sIn, sheetOut: sOut, sheetNet: sIn - sOut, amsIn: aIn, amsOut: aOut, amsNet: aIn - aOut, amsBalance: bal.get(id) ?? null,
      missing: missing.filter((m) => m.holderId === id || m.toHolderId === id).length, extra: extra.filter((x) => x.holder === name || x.toHolder === name).length,
    };
  }).filter((h) => h.sheetIn || h.sheetOut || h.amsIn || h.amsOut).sort((a, b) => Math.abs(b.sheetNet - b.amsNet) - Math.abs(a.sheetNet - a.amsNet));
  return { total: rows.length, matched: matched.size, missing, extra, holders, from: sheetFrom, to: sheetTo };
}

// Spending by category for the finance reports: every rupee lands on a line. Money put on a main category itself
// (no sub-category) gets its own "general" line, entries without a known category get "No category", and
// Marketing is also split by who paid it (e.g. Bushra's marketing, then Samad's).

type Row = { categoryId: string | null; accountId: string; _sum: { amount: number | null } };
type Tree = { id: string; name: string; subs: { id: string; name: string }[] }[];

export type BreakLine = { key: string; name: string; now: number; year: number; kind: "sub" | "general" | "holder" | "holderSub" };
export type BreakGroup = { id: string; name: string; now: number; year: number; lines: BreakLine[]; byHolder: boolean };

export const isMarketing = (name: string) => /marketing|advert/i.test(name);

export function categoryBreakdown(month: Row[], year: Row[], tree: Tree, holderName: Map<string, string>, opts: { splitByHolder?: (name: string) => boolean } = {}) {
  const split = opts.splitByHolder ?? isMarketing;
  const sum = (rows: Row[], f: (r: Row) => boolean) => rows.filter(f).reduce((a, r) => a + (r._sum.amount ?? 0), 0);
  const known = new Set(tree.flatMap((c) => [c.id, ...c.subs.map((s) => s.id)]));
  const groups: BreakGroup[] = [];
  for (const c of tree) {
    const ids = new Set([c.id, ...c.subs.map((s) => s.id)]);
    const inC = (r: Row) => !!r.categoryId && ids.has(r.categoryId);
    const now = sum(month, inC), yr = sum(year, inC);
    if (!now && !yr) continue;
    const lines: BreakLine[] = [];
    const subLines = (f: (r: Row) => boolean, kind: "sub" | "holderSub", prefix: string) => {
      const out: BreakLine[] = [];
      for (const s of c.subs) {
        const n = sum(month, (r) => r.categoryId === s.id && f(r)), y = sum(year, (r) => r.categoryId === s.id && f(r));
        if (n || y) out.push({ key: `${prefix}${s.id}`, name: s.name, now: n, year: y, kind });
      }
      const gn = sum(month, (r) => r.categoryId === c.id && f(r)), gy = sum(year, (r) => r.categoryId === c.id && f(r));
      if ((gn || gy) && (c.subs.length || kind === "holderSub")) out.push({ key: `${prefix}${c.id}-general`, name: `${c.name} (general)`, now: gn, year: gy, kind: kind === "sub" ? "general" : "holderSub" });
      return out.sort((a, b) => b.now - a.now || b.year - a.year);
    };
    const byHolder = split(c.name);
    if (byHolder) {
      const holders = [...new Set([...month, ...year].filter(inC).map((r) => r.accountId))];
      const hs = holders.map((h) => ({ h, now: sum(month, (r) => inC(r) && r.accountId === h), year: sum(year, (r) => inC(r) && r.accountId === h) })).sort((a, b) => b.now - a.now || b.year - a.year);
      for (const { h, now: hn, year: hy } of hs) {
        lines.push({ key: `h-${h}`, name: `Paid by ${holderName.get(h) ?? "someone"}`, now: hn, year: hy, kind: "holder" });
        lines.push(...subLines((r) => r.accountId === h, "holderSub", `${h}-`));
      }
    } else lines.push(...subLines(() => true, "sub", ""));
    groups.push({ id: c.id, name: c.name, now, year: yr, lines, byHolder });
  }
  const other = (r: Row) => !r.categoryId || !known.has(r.categoryId);
  const on = sum(month, other), oy = sum(year, other);
  if (on || oy) groups.push({ id: "none", name: "No category", now: on, year: oy, lines: [], byHolder: false });
  return groups.sort((a, b) => b.now - a.now || b.year - a.year);
}

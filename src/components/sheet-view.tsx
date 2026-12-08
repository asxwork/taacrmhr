"use client";

// Spreadsheet-style report viewer: search, sort by any column, choose columns, group by a column with a chart,
// totals, full screen, print / PDF and download of exactly what is on screen (Excel or CSV).
// Rows are plain strings / numbers; a first cell of "Total" marks a server total row (kept at the bottom).
import { useMemo, useState } from "react";
import { BarChart3, Columns3, Download, Maximize2, Minimize2, Printer, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Cell = string | number | null;
const isNum = (v: Cell) => typeof v === "number" && Number.isFinite(v);
const fmt = (v: Cell) => (v == null || v === "" ? "—" : isNum(v) ? (v as number).toLocaleString("en-PK") : String(v));
/** Numbers written as text ("12,500", "PKR 40,000", "8.5") still sort as numbers. */
const asNum = (v: Cell) => (isNum(v) ? (v as number) : typeof v === "string" && /^(PKR|Rs\.?)?\s*-?[\d,]+(\.\d+)?\s*%?$/i.test(v.trim()) ? Number(v.replace(/[^\d.-]/g, "")) : NaN);

export function SheetView({ head, rows, title, empty = "Nothing to show." }: { head: string[]; rows: Cell[][]; title: string; empty?: string }) {
  const body = useMemo(() => rows.filter((r) => r[0] !== "Total"), [rows]);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(new Set());
  const [groupBy, setGroupBy] = useState<number | null>(null);
  const [panel, setPanel] = useState<"cols" | "chart" | null>(null);
  const [full, setFull] = useState(false);

  const numericCols = useMemo(() => head.map((_, i) => body.length > 0 && body.filter((r) => r[i] != null && r[i] !== "").every((r) => !Number.isNaN(asNum(r[i]!))) && body.some((r) => r[i] != null && r[i] !== "")), [head, body]);
  // Columns worth grouping by: text with a handful of repeating values (department, branch, status…).
  const groupable = useMemo(() => head.map((_, i) => { if (numericCols[i]) return false; const n = new Set(body.map((r) => r[i])).size; return n > 1 && n < body.length && n <= Math.max(12, body.length / 3); }), [head, body, numericCols]);
  const firstGroup = () => { const pref = head.findIndex((h, i) => groupable[i] && /department|branch|status|type|designation|reason|leave/i.test(h)); return pref >= 0 ? pref : groupable.findIndex(Boolean); };
  const shown = head.map((_, i) => i).filter((i) => !hidden.has(i));

  const view = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = needle ? body.filter((r) => r.some((c) => c != null && String(c).toLowerCase().includes(needle))) : body;
    if (sort) {
      const { col, dir } = sort;
      out = [...out].sort((a, b) => {
        const x = asNum(a[col]!), y = asNum(b[col]!);
        if (!Number.isNaN(x) && !Number.isNaN(y)) return (x - y) * dir;
        return String(a[col] ?? "").localeCompare(String(b[col] ?? ""), undefined, { numeric: true }) * dir;
      });
    }
    return out;
  }, [body, q, sort]);

  const totals = shown.map((i) => (numericCols[i] && !/year|age|days? left|%|rate|no\.|id$/i.test(head[i]!) ? view.reduce((s, r) => s + (Number.isNaN(asNum(r[i]!)) ? 0 : asNum(r[i]!)), 0) : null));
  const groups = useMemo(() => {
    if (groupBy == null) return [];
    const m = new Map<string, number>();
    for (const r of view) { const k = String(r[groupBy] ?? "—") || "—"; m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [view, groupBy]);

  const download = async (kind: "xlsx" | "csv") => {
    const h = shown.map((i) => head[i]!);
    const data = view.map((r) => shown.map((i) => r[i] ?? ""));
    const name = `${title.replace(/[^\w]+/g, "-").toLowerCase()}-${new Date().toISOString().slice(0, 10)}`;
    let blob: Blob;
    if (kind === "csv") {
      const esc = (v: Cell) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      blob = new Blob(["﻿" + [h, ...data].map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
    } else {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(title.slice(0, 30) || "Report");
      ws.addRow(h).font = { bold: true };
      data.forEach((r) => ws.addRow(r));
      ws.views = [{ state: "frozen", ySplit: 1 }];
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: h.length } };
      ws.columns.forEach((c, i) => { c.width = Math.min(40, Math.max(10, h[i]!.length + 2, ...data.slice(0, 200).map((r) => String(r[i] ?? "").length + 2))); });
      if (groups.length) { const g = wb.addWorksheet(`By ${head[groupBy!]}`.slice(0, 30)); g.addRow([head[groupBy!], "Count"]).font = { bold: true }; groups.forEach(([k, n]) => g.addRow([k, n])); }
      blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${name}.${kind}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas print:hidden";
  const max = Math.max(1, ...groups.map((g) => g[1]));

  return (
    <div className={cn(full && "fixed inset-0 z-50 overflow-auto bg-canvas p-3 sm:p-6")}>
      <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
        <label className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search in this report" className="input h-9 w-full pl-8" aria-label="Search in this report" />
          {q && <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted" aria-label="Clear search"><X className="size-4" /></button>}
        </label>
        <span className="text-xs text-muted tabular-nums">{view.length} of {body.length} row(s)</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={() => setPanel(panel === "cols" ? null : "cols")} className={cn(btn, panel === "cols" && "border-navy-900")}><Columns3 className="size-4" /> Columns{hidden.size ? ` (${head.length - hidden.size})` : ""}</button>
          {groupable.some(Boolean) && <button type="button" onClick={() => { setPanel(panel === "chart" ? null : "chart"); if (groupBy == null) setGroupBy(firstGroup()); }} className={cn(btn, panel === "chart" && "border-navy-900")}><BarChart3 className="size-4" /> Chart</button>}
          <button type="button" onClick={() => download("xlsx")} className={btn}><Download className="size-4" /> Excel</button>
          <button type="button" onClick={() => download("csv")} className={cn(btn, "hidden sm:inline-flex")}>CSV</button>
          <button type="button" onClick={() => window.print()} className={cn(btn, "hidden sm:inline-flex")}><Printer className="size-4" /> Print / PDF</button>
          <button type="button" onClick={() => setFull(!full)} className={btn} aria-label={full ? "Exit full screen" : "Full screen"}>{full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}</button>
        </div>
      </div>

      {panel === "cols" && (
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-2 rounded-xl border border-line bg-surface p-3 print:hidden">
          {head.map((h, i) => (
            <label key={h + i} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={!hidden.has(i)} onChange={() => { const n = new Set(hidden); if (n.has(i)) n.delete(i); else if (shown.length > 1) n.add(i); setHidden(n); }} className="accent-navy-900" /> {h}
            </label>
          ))}
          <button type="button" onClick={() => setHidden(new Set())} className="ml-auto text-xs font-medium underline">Show all</button>
        </div>
      )}

      {panel === "chart" && groupBy != null && (
        <div className="mb-3 rounded-xl border border-line bg-surface p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">Count by</span>
            <select value={groupBy} onChange={(e) => setGroupBy(Number(e.target.value))} className="input h-8 w-auto" aria-label="Group by column">
              {head.map((h, i) => groupable[i] && <option key={i} value={i}>{h}</option>)}
            </select>
            <span className="text-xs text-muted">{groups.length} group(s) · click a bar to filter</span>
          </div>
          <div className="space-y-2">
            {groups.slice(0, 20).map(([k, n]) => (
              <button key={k} type="button" onClick={() => setQ(k === "—" ? "" : k)} className="block w-full text-left">
                <span className="flex justify-between text-sm"><span className="truncate">{k}</span><span className="tabular-nums font-medium">{n} <span className="text-xs text-muted">{Math.round((n / Math.max(1, view.length)) * 100)}%</span></span></span>
                <span className="mt-1 block h-2 rounded-full bg-black/5"><span className="block h-2 rounded-full bg-[var(--chart)]" style={{ width: `${(n / max) * 100}%` }} /></span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-auto rounded-xl border border-line bg-surface print:overflow-visible print:border-0" style={{ maxHeight: full ? "calc(100vh - 8rem)" : "70vh" }}>
        {!view.length ? <p className="px-4 py-10 text-center text-sm text-muted">{body.length ? "No rows match the search." : empty}</p> : (
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="sticky left-0 z-20 w-10 border-b border-r border-line bg-canvas px-2 py-2 text-right text-[11px] font-normal text-muted print:hidden">#</th>
                {shown.map((i) => (
                  <th key={i} className={cn("whitespace-nowrap border-b border-r border-line bg-canvas px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted last:border-r-0", numericCols[i] && "text-right")}>
                    <button type="button" onClick={() => setSort(sort?.col === i ? (sort.dir === 1 ? { col: i, dir: -1 } : null) : { col: i, dir: 1 })} className="inline-flex items-center gap-1 uppercase hover:text-ink">
                      {head[i]}<span className="text-[10px]">{sort?.col === i ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.map((r, n) => (
                <tr key={n} className="hover:bg-navy-900/[0.03]">
                  <td className="sticky left-0 border-b border-r border-line/70 bg-surface px-2 py-1.5 text-right text-[11px] text-muted tabular-nums print:hidden">{n + 1}</td>
                  {shown.map((i) => <td key={i} className={cn("whitespace-nowrap border-b border-r border-line/70 px-3 py-1.5 last:border-r-0", numericCols[i] && "text-right tabular-nums")}>{fmt(r[i] ?? null)}</td>)}
                </tr>
              ))}
              {totals.some((t) => t != null) && (
                <tr className="sticky bottom-0 bg-canvas font-semibold">
                  <td className="sticky left-0 border-t border-line bg-canvas px-2 py-2 print:hidden" />
                  {totals.map((t, k) => <td key={k} className={cn("whitespace-nowrap border-t border-line bg-canvas px-3 py-2", t != null && "text-right tabular-nums")}>{k === 0 && t == null ? "Total" : t != null ? Math.round(t).toLocaleString("en-PK") : ""}</td>)}
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

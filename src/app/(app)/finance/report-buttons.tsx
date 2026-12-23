"use client";

import { useState } from "react";
import { CalendarRange, Download, Printer } from "lucide-react";

/**
 * Finance report: Print / Download PDF for the month shown, plus a period picker for a whole year or any range of
 * months (opens /print/finance/2026 or /print/finance/2026-01_2026-06).
 */
export function ReportButtons({ month }: { month: string }) {
  const cls = "inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:bg-canvas";
  const year = month.slice(0, 4);
  const [kind, setKind] = useState<"month" | "year" | "range">("month");
  const [y, setY] = useState(year);
  const [from, setFrom] = useState(`${year}-01`);
  const [to, setTo] = useState(month);
  const key = kind === "year" ? y : kind === "range" ? (from === to ? from : `${from <= to ? from : to}_${from <= to ? to : from}`) : month;
  const open = (auto: "print" | "pdf") => window.open(`/print/finance/${key}?auto=${auto}`, "_blank", "noopener");
  return (
    <>
      <a href={`/print/finance/${month}?auto=print`} target="_blank" rel="noreferrer" className={cls}><Printer className="size-4" /> Print report</a>
      <a href={`/print/finance/${month}?auto=pdf`} target="_blank" rel="noreferrer" className={cls}><Download className="size-4" /> Download PDF</a>
      <details className="relative">
        <summary className={`${cls} cursor-pointer list-none`}><CalendarRange className="size-4" /> Year / range</summary>
        <div className="absolute right-0 z-30 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-3 shadow-xl max-lg:fixed max-lg:inset-x-3 max-lg:top-auto max-lg:bottom-20 max-lg:w-auto">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Report for</p>
          <div className="mb-3 grid grid-cols-3 gap-1 rounded-lg bg-black/5 p-0.5 text-xs">
            {([["month", "This month"], ["year", "Whole year"], ["range", "Months"]] as const).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-md px-2 py-1.5 ${kind === k ? "bg-surface font-medium shadow-sm" : "text-muted"}`}>{l}</button>
            ))}
          </div>
          {kind === "year" && <label className="mb-3 block text-sm">Year <input type="number" min={2020} max={2100} value={y} onChange={(e) => setY(e.target.value)} className="input mt-1 h-9" /></label>}
          {kind === "range" && (
            <div className="mb-3 grid grid-cols-2 gap-2 text-sm">
              <label>From<input type="month" value={from} onChange={(e) => setFrom(e.target.value)} className="input mt-1 h-9" /></label>
              <label>To<input type="month" value={to} onChange={(e) => setTo(e.target.value)} className="input mt-1 h-9" /></label>
            </div>
          )}
          {kind === "month" && <p className="mb-3 text-xs text-muted">The month on this page ({month}).</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => open("print")} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line text-sm hover:bg-canvas"><Printer className="size-4" /> Print</button>
            <button type="button" onClick={() => open("pdf")} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-navy-900 text-sm font-medium text-white hover:bg-navy-800"><Download className="size-4" /> PDF</button>
          </div>
        </div>
      </details>
    </>
  );
}

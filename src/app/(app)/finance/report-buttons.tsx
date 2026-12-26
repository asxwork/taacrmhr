"use client";

import { useState } from "react";
import { Download, FileSpreadsheet, Printer } from "lucide-react";
import { finPeriod, FIN_PERIODS, type FinPeriod } from "@/lib/finance-period";

/**
 * Finance report: ONE "Export" button. Pick the period first (week, month, quarter, year), then PDF, Print or Excel;
 * every output follows that period. (Before, the Print / PDF buttons always gave the month on the page even after
 * "Whole year" was picked in the side menu.)
 */
export function ReportButtons({ month, period = "month", at, excel = true }: { month: string; period?: FinPeriod; at?: string; excel?: boolean }) {
  const [kind, setKind] = useState<FinPeriod>(period);
  const [day, setDay] = useState(at ?? `${month}-15`);
  const p = finPeriod(kind, new Date(`${day}T12:00:00`));
  const open = (auto: "print" | "pdf") => window.open(`/print/finance/${p.printKey}?auto=${auto}`, "_blank", "noopener");
  const btn = "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-line text-sm hover:bg-canvas";
  return (
    <details className="relative">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas"><Download className="size-4" /> Export</summary>
      <div className="absolute right-0 z-30 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-line bg-surface p-3 shadow-xl max-lg:fixed max-lg:inset-x-3 max-lg:bottom-20 max-lg:top-auto max-lg:w-auto">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">1. Period</p>
        <div className="mb-2 grid grid-cols-4 gap-1 rounded-lg bg-black/5 p-0.5 text-xs">
          {FIN_PERIODS.map((x) => (
            <button key={x.key} type="button" onClick={() => setKind(x.key)} className={`rounded-md px-2 py-1.5 ${kind === x.key ? "bg-surface font-medium shadow-sm" : "text-muted"}`}>{x.label}</button>
          ))}
        </div>
        <label className="mb-1 block text-xs text-muted">Any day in it <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className="input mt-1 h-9" /></label>
        <p className="mb-3 rounded-lg bg-canvas px-2.5 py-1.5 text-sm font-medium">{p.label}</p>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">2. Get it as</p>
        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => open("pdf")} className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-navy-900 text-sm font-medium text-white hover:bg-navy-800"><Download className="size-4" /> PDF</button>
          <button type="button" onClick={() => open("print")} className={btn}><Printer className="size-4" /> Print</button>
          {excel && <a href={`/api/finance/export?from=${p.from_}&to=${p.to_}&kind=expense`} className={btn}><FileSpreadsheet className="size-4" /> Excel</a>}
        </div>
      </div>
    </details>
  );
}

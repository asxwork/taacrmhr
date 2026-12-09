"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, ChevronDown, Copy, FileSpreadsheet, FileText, ImageDown, Loader2, Mail, Printer, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Multi, type Opt } from "@/components/crm/lead-filter-bar";
import { downloadPdf } from "@/components/print-button";
import { snap } from "@/components/reports/copy-report";
import { emailReport } from "@/app/(app)/reports/_shared/actions";
import { cn } from "@/lib/utils";

const item = "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm hover:bg-canvas disabled:opacity-60";
const head = "px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted";

/**
 * The Actions menu on every report: Print, Download PDF, Export (Excel / CSV), Copy as picture, Save picture and Send
 * email. `target` is the id of the element that is the report (what gets printed / pictured).
 */
export function ReportActions({ target, title, exports = [], users = [] }: {
  target: string; title: string; exports?: { label: string; href: string }[]; users?: Opt[];
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [mail, setMail] = useState(false);
  const [to, setTo] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname(), qs = useSearchParams().toString();
  const file = title.replace(/[^\w\- ]+/g, "").trim() || "report";
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); setDone(key); setTimeout(() => setDone(null), 2200); } catch { /* ignore */ } finally { setBusy(null); setOpen(false); }
  };
  const save = (blob: Blob) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${file}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const copyPicture = () => run("copy", async () => {
    const png = snap(target);
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); }
    catch { save(await png); } // no picture clipboard here: save it instead
  });

  return (
    <div ref={ref} className="relative print:hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800">
        {busy ? <Loader2 className="size-4 animate-spin" /> : done ? <Check className="size-4" /> : null}
        {done === "copy" ? "Picture copied" : busy === "pdf" ? "Making PDF…" : busy === "copy" ? "Making picture…" : "Actions"} <ChevronDown className="size-4" />
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-60 rounded-xl border border-line bg-surface p-1 shadow-xl">
          <p className={head}>Print</p>
          <button type="button" className={item} onClick={() => { setOpen(false); setTimeout(() => window.print(), 50); }}><Printer className="size-4 text-muted" /> Print</button>
          <button type="button" className={item} onClick={() => run("pdf", () => downloadPdf(file, `#${target}`))}><FileText className="size-4 text-muted" /> Download PDF</button>
          {exports.length > 0 && <p className={head}>Export</p>}
          {exports.map((x) => <a key={x.href} href={x.href} className={item} onClick={() => setOpen(false)}><FileSpreadsheet className="size-4 text-muted" /> {x.label}</a>)}
          <p className={head}>Picture</p>
          <button type="button" className={item} onClick={copyPicture}><Copy className="size-4 text-muted" /> Copy as picture</button>
          <button type="button" className={item} onClick={() => run("png", async () => save(await snap(target)))}><ImageDown className="size-4 text-muted" /> Save as picture</button>
          {users.length > 0 && <>
            <p className={head}>Email</p>
            <button type="button" className={item} onClick={() => { setOpen(false); setMail(true); }}><Mail className="size-4 text-muted" /> Send email</button>
          </>}
        </div>
      )}
      {mail && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && setMail(false)}>
          <div role="dialog" aria-modal="true" aria-label="Send report by email" className="w-full max-w-md rounded-2xl bg-surface p-5 shadow-2xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div><h2 className="font-semibold">Send email</h2><p className="text-sm text-muted">{title}, with the filters you have on now.</p></div>
              <button type="button" onClick={() => setMail(false)} className="rounded-md p-1 text-muted hover:bg-canvas" aria-label="Close"><X className="size-4" /></button>
            </div>
            <ActionForm action={emailReport} className="space-y-3">
              <input type="hidden" name="title" value={title} />
              <input type="hidden" name="link" value={`${path}${qs ? `?${qs}` : ""}`} />
              <input type="hidden" name="recipients" value={to} />
              <div><p className="mb-1 text-xs font-medium text-muted">Send to</p><Multi options={users} value={to} onChange={setTo} /></div>
              <label className="block text-xs font-medium text-muted">Note (optional)<textarea name="note" rows={3} className="input mt-1" placeholder="e.g. Please check the late arrivals" /></label>
              <div className={cn("flex justify-end gap-2")}>
                <button type="button" onClick={() => setMail(false)} className="h-10 rounded-lg border border-line px-4 text-sm hover:bg-canvas">Cancel</button>
                <SubmitButton pendingText="Sending…">Send</SubmitButton>
              </div>
            </ActionForm>
          </div>
        </div>
      )}
    </div>
  );
}

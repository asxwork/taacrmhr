"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, ChevronUp, Loader2, Trash2, X } from "lucide-react";
import { bulkDealAction } from "@/app/(app)/crm/deals/actions";
import { flash } from "@/components/after-save";
import { color } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";

type Stage = { id: string; name: string; color: string; kind: string };
type Opt = { id: string; name: string };

/**
 * Deals list: tick deals (or the header box for the whole page) and a bar appears at the bottom, like on Leads —
 * change stage, change the responsible person, or delete. Rows carry <input data-deal-sel value=id>.
 */
export function DealBulk({ children, stages, assignees, canEdit, canAssign, canDelete }: { children: React.ReactNode; stages: Stage[]; assignees: Opt[]; canEdit: boolean; canAssign: boolean; canDelete: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<"root" | "stage" | "assign">("root");
  const [busy, start] = useTransition();
  const router = useRouter();

  const boxes = () => [...(box.current?.querySelectorAll<HTMLInputElement>("input[data-deal-sel]") ?? [])];
  const sync = () => {
    const all = boxes(), on = all.filter((b) => b.checked);
    const next = on.map((b) => b.value);
    setIds((prev) => (prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    const head = box.current?.querySelector<HTMLInputElement>("input[data-deal-all]");
    if (head) { head.checked = on.length > 0 && on.length === all.length; head.indeterminate = on.length > 0 && on.length < all.length; }
  };
  const onChange = (e: React.FormEvent) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.dealAll !== undefined) boxes().forEach((b) => (b.checked = t.checked));
    if (t.dataset.dealAll !== undefined || t.dataset.dealSel !== undefined) sync();
  };
  const clear = () => { boxes().forEach((b) => (b.checked = false)); sync(); };
  // A new page of results (filters, paging): forget the old ticks.
  useEffect(() => { sync(); }); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (op: string, extra: Record<string, string> = {}) => {
    setOpen(false);
    const fd = new FormData();
    fd.set("op", op);
    ids.forEach((id) => fd.append("ids", id));
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    start(async () => {
      const r = await bulkDealAction(undefined, fd);
      if (r?.error) alert(r.error);
      else { if (r?.message) flash(r.message); clear(); router.refresh(); }
    });
  };
  const pickStage = (s: Stage) => {
    if (s.kind === "lost") { const reason = prompt(`Why were these ${ids.length} deal(s) cancelled?`); if (!reason?.trim()) return; run("stage", { stageId: s.id, reason: reason.trim() }); }
    else run("stage", { stageId: s.id });
  };
  const item = (label: string, onClick: () => void, sub?: boolean) => (
    <button type="button" onClick={onClick} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-canvas">{label}{sub && <ChevronRight className="size-4 text-muted" />}</button>
  );

  return (
    <div ref={box} onChange={onChange}>
      {children}
      {ids.length > 0 && (
        <div className="anim-fade pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-3 lg:bottom-5 lg:left-[var(--sb-w,0px)]">
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl bg-navy-950 px-3 py-2 text-white shadow-[0_18px_40px_-12px_rgba(10,20,40,0.55)] ring-1 ring-white/10">
            <span className="mr-1 flex items-center gap-2 border-r border-white/15 pr-3 text-sm font-medium"><span className="flex size-6 items-center justify-center rounded-md bg-white text-xs font-bold tabular-nums text-navy-950">{ids.length}</span> selected</span>
            {canDelete && (
              <button type="button" disabled={busy} onClick={() => confirm(`Delete ${ids.length} deal(s)? Their properties become available again. A Super Admin can restore them from Settings → Recycle bin for 90 days.`) && run("delete")} className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-red-300 hover:bg-red-500/20 hover:text-red-200">
                <Trash2 className="size-4" /> Delete
              </button>
            )}
            {(canEdit || canAssign) && (
              <div className="relative">
                <button type="button" disabled={busy} onClick={() => { setOpen((o) => !o); setLevel("root"); }} className="flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium text-navy-950 hover:bg-white/90">
                  {busy && <Loader2 className="size-4 animate-spin" />} Select action <ChevronUp className={cn("size-4 transition-transform", !open && "rotate-180")} />
                </button>
                {open && (
                  <div className="anim-fade absolute bottom-11 left-0 max-h-80 w-72 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 text-ink shadow-2xl">
                    {level !== "root" && <button type="button" onClick={() => setLevel("root")} className="mb-1 flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted hover:bg-canvas"><ChevronLeft className="size-3.5" /> Back</button>}
                    {level === "root" && <>{canEdit && item("Change stage", () => setLevel("stage"), true)}{canAssign && item("Change responsible person", () => setLevel("assign"), true)}</>}
                    {level === "stage" && stages.map((s) => (
                      <button key={s.id} type="button" onClick={() => pickStage(s)} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-canvas"><span className={cn("size-2.5 rounded-full", color(s.color).dot)} />{s.name}</button>
                    ))}
                    {level === "assign" && assignees.map((u) => item(u.name, () => run("assign", { ownerId: u.id })))}
                  </div>
                )}
              </div>
            )}
            <button type="button" onClick={clear} className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Clear selection"><X className="size-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}

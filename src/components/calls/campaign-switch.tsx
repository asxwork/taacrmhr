"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type PickBatch = { id: string; name: string; left: number; total: number; second: boolean };
export type PickCampaign = { id: string; name: string; tags: string | null; group: string | null; color: string | null; left: number; total: number; batches: PickBatch[] };

const pct = (left: number, total: number) => (total ? Math.round(((total - left) / total) * 100) : 0);

/** Dialer → Campaign box: pick all my numbers, one campaign, or one of its batches (saved at once; the next number comes from it). */
export function CampaignSwitch({ action, value, campaigns }: { action: (fd: FormData) => Promise<void>; value: string; campaigns: PickCampaign[] }) {
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState(value);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const choose = (v: string) => { setPick(v); setOpen(false); setTimeout(() => form.current?.requestSubmit(), 0); };
  const all = campaigns.reduce((a, c) => a + c.left, 0);
  const cur = campaigns.find((c) => c.id === pick) ?? null;
  const curB = pick.startsWith("b:") ? campaigns.flatMap((c) => c.batches.map((b) => ({ c, b }))).find((x) => x.b.id === pick) : null;
  const label = curB ? <>{curB.c.name}<span className="font-normal text-muted"> › {curB.b.name}</span></> : cur ? cur.name : "All my numbers";
  const leftNow = curB ? curB.b.left : cur ? cur.left : all;
  const ql = q.trim().toLowerCase().replace(/^#/, "");
  const shown = campaigns.map((c) => {
    const hit = !ql || `${c.name} ${c.group ?? ""} ${c.tags ?? ""}`.toLowerCase().includes(ql);
    return { ...c, batches: hit ? c.batches : c.batches.filter((b) => b.name.toLowerCase().includes(ql)), hit };
  }).filter((c) => c.hit || c.batches.length);
  let lastGroup: string | null | undefined;
  const row = (v: string, body: ReactNode, sub: boolean) => (
    <button key={v || "all"} type="button" onClick={() => choose(v)} className={cn("flex w-full items-center gap-2 rounded-lg px-2.5 text-left hover:bg-canvas", sub ? "py-1.5 pl-7 text-[13px]" : "py-2 text-sm", pick === v && "bg-navy-900/[0.06]")}>
      {body}{pick === v ? <Check className="size-4 shrink-0 text-navy-900" /> : <span className="size-4 shrink-0" />}
    </button>
  );
  const bar = (left: number, total: number) => (
    <span className="flex w-24 shrink-0 items-center gap-1.5"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-canvas"><span className={cn("block h-full rounded-full", left === 0 ? "bg-emerald-500" : "bg-sky-500")} style={{ width: `${pct(left, total)}%` }} /></span><span className="w-7 text-right text-[11px] tabular-nums text-muted">{pct(left, total)}%</span></span>
  );
  return (
    <div ref={box} className="relative mt-0.5 w-full max-w-md">
      <form ref={form} action={action}><input type="hidden" name="campaignId" value={pick} /></form>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Campaign to call from"
        className="flex w-full items-center gap-2 rounded-lg border border-line bg-surface py-1.5 pl-3 pr-2.5 text-left hover:border-navy-900/40 focus:outline-none focus:ring-2 focus:ring-navy-900/20">
        <span className="min-w-0 flex-1 truncate text-base font-semibold">{label}</span>
        <span className="shrink-0 rounded-full bg-black/5 px-2 text-xs tabular-nums text-muted">{leftNow} to call</span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-[min(30rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          {(campaigns.length > 4 || campaigns.some((c) => c.tags)) && (
            <label className="mb-1 flex items-center gap-2 rounded-lg border border-line px-2.5"><Search className="size-4 text-muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a campaign, batch or #tag" className="h-9 flex-1 bg-transparent text-sm outline-none" /></label>
          )}
          <div className="max-h-[60vh] overflow-y-auto">
            {!ql && row("", <><span className="flex-1 font-medium">All my numbers</span><span className="text-xs tabular-nums text-muted">{all} to call</span></>, false)}
            {shown.map((c) => {
              const head = c.group !== lastGroup && campaigns.some((x) => x.group) ? (lastGroup = c.group, <p key={`g-${c.group}`} className="mt-1.5 flex items-center gap-1.5 px-2.5 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted"><span className="size-2 rounded-full" style={{ background: c.color ?? "#CBD2DC" }} />{c.group ?? "Other campaigns"}</p>) : null;
              return (
                <div key={c.id} className="border-t border-line/60 pt-0.5 first:border-t-0">
                  {head}
                  {row(c.id, <><span className="min-w-0 flex-1 truncate font-semibold">{c.name}{c.tags && <span className="ml-1.5 text-[11px] font-normal text-gold-700">{c.tags.split(",").map((t) => `#${t.trim()}`).join(" ")}</span>}</span>{bar(c.left, c.total)}<span className="w-16 text-right text-xs tabular-nums text-muted">{c.left} left</span></>, false)}
                  {c.batches.map((b) => row(b.id, <><span className="min-w-0 flex-1 truncate">{b.second && <span className="mr-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">2nd</span>}{b.name}</span>{bar(b.left, b.total)}<span className="w-16 text-right text-[11px] tabular-nums text-muted">{b.left} left</span></>, true))}
                </div>
              );
            })}
            {!shown.length && <p className="px-3 py-4 text-center text-sm text-muted">Nothing matches.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

type BatchItem = { key: string; campaign: string; done: boolean; node: ReactNode };

/** Dialer → My batches: ongoing first, with tabs so finished batches don't make the list long. */
export function MyBatchesList({ items }: { items: BatchItem[] }) {
  const ongoing = items.filter((i) => !i.done).length;
  const [tab, setTab] = useState<"ongoing" | "completed" | "all">(ongoing ? "ongoing" : "all");
  const [more, setMore] = useState(false);
  const list = items.filter((i) => tab === "all" || (tab === "completed" ? i.done : !i.done));
  const cut = more ? list : list.slice(0, 8);
  return (
    <>
      <div className="mb-3 flex gap-1 rounded-lg bg-canvas p-0.5 text-xs">
        {([["ongoing", "Ongoing", ongoing], ["completed", "Completed", items.length - ongoing], ["all", "All", items.length]] as const).map(([k, l, n]) => (
          <button key={k} type="button" onClick={() => { setTab(k); setMore(false); }} className={cn("flex-1 rounded-md px-2 py-1.5", tab === k ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted hover:text-ink")}>{l} <span className="tabular-nums opacity-70">{n}</span></button>
        ))}
      </div>
      {list.length === 0 ? <p className="py-3 text-center text-sm text-muted">{tab === "ongoing" ? "All your batches are finished ✓" : "None yet."}</p> : (
        <ul className="space-y-3">
          {cut.map((c, i) => (
            <li key={c.key}>
              {(i === 0 || cut[i - 1]!.campaign !== c.campaign) && <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{c.campaign}</p>}
              {c.node}
            </li>
          ))}
        </ul>
      )}
      {list.length > 8 && <button type="button" onClick={() => setMore(!more)} className="mt-3 w-full rounded-lg border border-line py-1.5 text-xs text-muted hover:bg-canvas">{more ? "Show fewer" : `Show all ${list.length}`}</button>}
    </>
  );
}

import { callAgentScope, isCallSupervisor } from "@/lib/calls";
import { redirect } from "next/navigation";
import { differenceInMinutes, format, startOfDay } from "date-fns";
import { requirePermission } from "@/lib/permissions";
import { db } from "@/lib/db";
import { agentStats } from "@/lib/call-reports";
import { callAgents } from "@/lib/calls";
import { SpyButtons } from "@/components/calls/spy-buttons";
import { cn } from "@/lib/utils";
import { Card, PageHeader } from "@/components/ui";
import { DrillTiles } from "@/components/drill-tiles";
import { AutoRefresh } from "@/components/auto-refresh";
import { Flame, Medal, Target, Trophy } from "lucide-react";
import { dailyCounts, goalsFor, lastDays } from "@/lib/call-goals";
import { disabledFeatures } from "@/lib/features";

export const metadata = { title: "Wallboard" };

/** Calls → Wallboard: today's team at a glance, refreshing every 20 seconds. */
export default async function Wallboard() {
  // Supervisors only: CSR agents work their own queue and never manage campaigns, batches or the team.
  const viewer = await requirePermission("calls");
  if (!isCallSupervisor(viewer)) redirect("/no-access");
  const team = await callAgentScope(viewer);
  const today = startOfDay(new Date());
  const [stats, agents, queue, dueCallbacks, sip] = await Promise.all([
    agentStats(today, new Date(today.getTime() + 86_400_000), team),
    callAgents(false).then((a) => (team ? a.filter((x) => team.includes(x.id)) : a)),
    db.callTarget.count({ where: { status: { in: ["new", "retry"] }, assigneeId: { not: null }, campaign: { status: "active" } } }),
    db.callTarget.count({ where: { status: "callback", callbackAt: { lte: new Date() } } }),
    db.sipAccount.findMany({ where: { enabled: true } }),
  ]);
  // Work given to each agent in active campaigns: batches, and numbers still to call.
  const [batchCounts, leftCounts] = await Promise.all([
    db.callBatch.groupBy({ by: ["assigneeId"], where: { assigneeId: { not: null }, campaign: { status: "active" } }, _count: true }),
    db.callTarget.groupBy({ by: ["assigneeId"], where: { assigneeId: { not: null }, status: { in: ["new", "retry", "callback"] }, campaign: { status: "active" } }, _count: true }),
  ]);
  const batchesOf = (id: string) => batchCounts.find((b) => b.assigneeId === id)?._count ?? 0;
  const leftOf = (id: string) => leftCounts.find((b) => b.assigneeId === id)?._count ?? 0;
  // Live softphone state (heartbeat every minute); older than 2.5 minutes means the phone is closed.
  const live = new Map(sip.map((x) => [x.userId, x]));
  const phoneState = (id: string) => {
    const x = live.get(id);
    if (!x || !x.presence || x.presence === "offline" || !x.presenceAt || Date.now() - x.presenceAt.getTime() > 150_000) return null;
    return x;
  };
  // The calling team, plus anyone else (e.g. a Super Admin) who made calls today.
  const rows = [
    ...agents.map((a) => stats.find((s) => s.id === a.id) ?? { id: a.id, name: a.name, calls: 0, whatsapp: 0, reached: 0, interested: 0, callbacks: 0, talkMin: 0, last: null, reachRate: 0 }),
    ...stats.filter((s) => !agents.some((a) => a.id === s.id)),
  ];
  // Leaderboard and streaks: today's leaders, and how many working days in a row each agent hit their calls target.
  const board = (await disabledFeatures()).has("calls-leaderboard") ? null : await (async () => {
    const ids = rows.map((r) => r.id);
    const days = lastDays(31).filter((d) => new Date(`${d}T12:00:00+05:00`).getUTCDay() !== 0); // Sundays off
    const [counts, goals] = await Promise.all([dailyCounts(ids, days), goalsFor(ids)]);
    const streak = (id: string) => {
      const min = goals.get(id)?.calls?.min ?? 50;
      let n = 0;
      // Today counts once the target is met; otherwise the streak runs up to yesterday.
      for (const [i, d] of days.entries()) { const c = counts.get(`${id}|${d}`)?.calls ?? 0; if (c >= min) n++; else if (i === 0) continue; else break; }
      return { n, min };
    };
    const top = <K extends "calls" | "interested" | "reached">(k: K) => [...rows].filter((r) => r[k] > 0).sort((a, b) => b[k] - a[k])[0];
    const rate = [...rows].filter((r) => r.calls >= 10).sort((a, b) => b.reached / b.calls - a.reached / a.calls)[0];
    const streaks = rows.map((r) => ({ id: r.id, name: r.name, ...streak(r.id) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 5);
    return { calls: top("calls"), interested: top("interested"), rate, streaks };
  })();
  const total = (k: "calls" | "reached" | "interested" | "talkMin") => rows.reduce((s, r) => s + r[k], 0);
  const state = (last: Date | null) => !last ? { label: "Not started", tone: "bg-slate-400" } : differenceInMinutes(new Date(), last) <= 5 ? { label: "On calls", tone: "bg-emerald-500" } : differenceInMinutes(new Date(), last) <= 20 ? { label: "Idle", tone: "bg-amber-500" } : { label: "Away", tone: "bg-red-500" };

  return (
    <>
      <AutoRefresh seconds={20} />
      <PageHeader title="Wallboard" description={`Today · updated ${format(new Date(), "h:mm:ss a")} · refreshes every 20 seconds`} />
      <DrillTiles className="mb-6 lg:grid-cols-5 xl:grid-cols-5" tiles={[
        { key: "c", label: "Calls today", tone: "navy", value: total("calls") },
        { key: "r", label: "Reached", tone: "green", value: total("reached"), sub: total("calls") ? `${Math.round((total("reached") / total("calls")) * 100)}%` : undefined },
        { key: "i", label: "Interested", tone: "gold", value: total("interested") },
        { key: "q", label: "Numbers waiting", tone: "sky", value: queue },
        { key: "cb", label: "Callbacks due", tone: "amber", value: dueCallbacks, href: "/calls/callbacks" },
      ]} />
      {board && (
        <div className="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-4">
          {([
            [Trophy, "Top caller today", board.calls ? `${board.calls.name}` : "—", board.calls ? `${board.calls.calls} calls` : "No calls yet", "from-amber-400/20"],
            [Medal, "Most interested", board.interested ? board.interested.name : "—", board.interested ? `${board.interested.interested} interested` : "None yet", "from-emerald-400/20"],
            [Target, "Best reach rate", board.rate ? board.rate.name : "—", board.rate ? `${Math.round((board.rate.reached / board.rate.calls) * 100)}% of ${board.rate.calls} calls` : "Needs 10+ calls", "from-sky-400/20"],
          ] as const).map(([Icon, label, who, sub, tone]) => (
            <Card key={label} className={cn("bg-gradient-to-br to-transparent p-4", tone)}>
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted"><Icon className="size-4" /> {label}</p>
              <p className="mt-1 truncate text-lg font-semibold">{who}</p>
              <p className="text-xs text-muted">{sub}</p>
            </Card>
          ))}
          <Card className="p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted"><Flame className="size-4 text-orange-500" /> Target streaks <span className="font-normal">(working days in a row)</span></p>
            {board.streaks.length ? <ol className="mt-1.5 space-y-0.5 text-sm">{board.streaks.map((x, i) => <li key={x.id} className="flex justify-between gap-2"><span className="truncate">{i === 0 ? "🔥 " : ""}{x.name}</span><span className="shrink-0 tabular-nums text-muted" title={`${x.min}+ calls a day`}>{x.n} day{x.n === 1 ? "" : "s"}</span></li>)}</ol>
              : <p className="mt-1 text-sm text-muted">No one on a streak yet.</p>}
          </Card>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => {
          const p = phoneState(r.id);
          const s = p?.presence === "talking" ? { label: `On a call${p.presencePeer ? ` · ${p.presencePeer}` : ""}`, tone: "bg-red-500 animate-pulse" }
            : p?.presence === "ringing" ? { label: `Ringing${p.presencePeer ? ` · ${p.presencePeer}` : ""}`, tone: "bg-amber-500 animate-pulse" }
            : p ? { label: "Ready", tone: "bg-emerald-500" } : state(r.last);
          return (
            <Card key={r.id} className="p-5">
              <div className="mb-3 flex items-center gap-2"><span className={cn("size-2.5 rounded-full", s.tone)} /><p className="flex-1 font-semibold">{r.name}{live.get(r.id) && <span className="ml-1.5 text-xs font-normal text-muted">ext {live.get(r.id)!.extension}</span>}</p><span className="text-xs text-muted">{s.label}{!p && r.last ? ` · ${format(r.last, "h:mm a")}` : ""}</span></div>
              <div className="grid grid-cols-4 gap-2 text-center">
                {([["Calls", r.calls], ["Reached", r.reached], ["Interested", r.interested], ["Talk min", r.talkMin]] as const).map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-canvas/60 py-2"><p className="text-xl font-semibold tabular-nums">{v}</p><p className="text-[11px] text-muted">{k}</p></div>
                ))}
              </div>
              <p className="mt-3 flex items-center justify-between rounded-lg border border-line px-3 py-1.5 text-xs text-muted">
                <span><b className="text-sm tabular-nums text-ink">{batchesOf(r.id)}</b> batch{batchesOf(r.id) === 1 ? "" : "es"}</span>
                <span><b className="text-sm tabular-nums text-ink">{leftOf(r.id)}</b> numbers left to call</span>
              </p>
              {p?.presence === "talking" && <SpyButtons extension={p.extension} />}
            </Card>
          );
        })}
      </div>
    </>
  );
}

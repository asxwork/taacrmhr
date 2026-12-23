import { redirect } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { getCurrentUser } from "@/lib/auth";
import { bossTvData, tvKeyValid } from "@/lib/boss-tv";
import { color, fmtPKR } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { FullscreenButton, TvRefresher } from "./refresher";

export const metadata = { title: "Boss TV" };
export const dynamic = "force-dynamic";

/**
 * Boss TV (/tv): the whole business on one dark screen for a TV, refreshed every minute. Signed in as the boss or a
 * Super Admin, or opened with the private TV link (/tv?key=…, from the Boss dashboard) on a TV that isn't signed in.
 */
export default async function BossTv({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key } = await searchParams;
  const user = await getCurrentUser().catch(() => null);
  const allowed = (user && (user.isBoss || user.isSuperAdmin)) || (await tvKeyValid(key));
  if (!allowed) redirect(user ? "/no-access" : "/login");
  const off = await (await import("@/lib/features")).disabledFeatures();
  if (off.has("boss-tv") || off.has("app-boss")) return <main className="grid min-h-dvh place-items-center bg-navy-950 p-8 text-center text-white/70">Boss TV is switched off in Settings → Company → Apps &amp; features.</main>;
  const d = await bossTvData();
  const maxStage = Math.max(1, ...d.pipeline.map((p) => p.n));
  const maxSrc = Math.max(1, ...d.sourcesToday.map((s) => s.n));
  const answeredPct = d.today.calls ? Math.round((d.today.answered / d.today.calls) * 100) : 0;

  const tiles: [string, string | number, string][] = [
    ["Leads today", d.today.leads, `${d.month.leads.toLocaleString()} this month`],
    ["Calls today", d.today.calls, d.today.calls ? `${answeredPct}% reached the client` : "no calls yet"],
    ["Site visits today", d.today.visits, `${d.month.visits} this month`],
    ["Deals this month", d.month.deals, fmtPKR(d.month.dealValue)],
    ...(d.office ? [["In office", `${d.office.present + d.office.late}/${d.office.total}`, `${d.office.late} late · ${d.office.absent} absent · ${d.office.leave} on leave`] as [string, string, string]] : []),
    ...(d.ads ? [["Ads today", fmtPKR(d.ads.spend), `${d.ads.leads} leads${d.ads.leads ? ` · ${fmtPKR(d.ads.spend / d.ads.leads)} each` : ""} · ${d.ads.running} running`] as [string, string, string]] : []),
    ...(d.money ? [["Money this month", fmtPKR(d.money.income - d.money.spent), `in ${fmtPKR(d.money.income)} · spent ${fmtPKR(d.money.spent)}`] as [string, string, string]] : []),
  ];

  return (
    <main className="min-h-dvh overflow-x-hidden bg-navy-950 p-4 text-white sm:p-6 xl:p-8">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.2em] text-gold-400"><span className="size-2.5 animate-pulse rounded-full bg-emerald-400" /> Live</p>
          <h1 className="mt-1 font-display text-2xl font-semibold sm:text-4xl">The Advisor Associates</h1>
        </div>
        <div className="flex items-start gap-4"><FullscreenButton /><TvRefresher /></div>
      </header>

      <section className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        {tiles.map(([k, v, sub]) => (
          <div key={k} className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
            <p className="text-sm font-medium uppercase tracking-wide text-white/55">{k}</p>
            <p className={cn("mt-2 font-semibold tabular-nums", String(v).length > 9 ? "text-3xl xl:text-4xl" : "text-4xl xl:text-5xl")}>{v}</p>
            <p className="mt-1.5 text-sm text-white/55">{sub}</p>
          </div>
        ))}
      </section>

      <section className="mb-6 grid grid-cols-1 gap-4 xl:grid-cols-[3fr_2fr]">
        <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <h2 className="mb-3 text-lg font-semibold">Agents this month</h2>
          <table className="w-full text-base">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-white/45"><th className="pb-2 font-medium">#</th><th className="pb-2 font-medium">Agent</th><th className="pb-2 text-right font-medium">Score</th><th className="pb-2 text-right font-medium">Calls today</th><th className="pb-2 text-right font-medium">Calls</th><th className="pb-2 text-right font-medium">Open leads</th><th className="pb-2 text-right font-medium">Overdue</th><th className="pb-2 text-right font-medium">Won</th></tr></thead>
            <tbody className="divide-y divide-white/10">
              {d.board.map((a, i) => (
                <tr key={a.id}>
                  <td className="py-2 pr-2 text-white/45 tabular-nums">{i + 1}</td>
                  <td className="py-2 font-medium">{i === 0 && a.converted > 0 ? "🏆 " : ""}{a.name}</td>
                  <td className="py-2 text-right"><span className={cn("rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums", a.score >= 80 ? "bg-emerald-400/15 text-emerald-300" : a.score >= 60 ? "bg-amber-400/15 text-amber-300" : "bg-red-400/15 text-red-300")}>{a.score}</span></td>
                  <td className="py-2 text-right tabular-nums">{a.callsToday}</td>
                  <td className="py-2 text-right tabular-nums text-white/70">{a.calls}</td>
                  <td className="py-2 text-right tabular-nums text-white/70">{a.open}</td>
                  <td className={cn("py-2 text-right tabular-nums", a.overdue ? "text-red-300" : "text-white/40")}>{a.overdue}</td>
                  <td className="py-2 text-right text-lg font-semibold tabular-nums text-gold-400">{a.converted}</td>
                </tr>
              ))}
              {!d.board.length && <tr><td colSpan={8} className="py-6 text-center text-white/45">No sales agents yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <h2 className="mb-3 text-lg font-semibold">Open leads by stage</h2>
          <ul className="space-y-2.5">
            {d.pipeline.map((p) => (
              <li key={p.id}>
                <div className="flex justify-between text-sm"><span className="text-white/80">{p.name}</span><span className="font-semibold tabular-nums">{p.n.toLocaleString()}</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className={cn("h-full rounded-full", color(p.color).bar)} style={{ width: `${Math.max(p.n ? 2 : 0, (p.n / maxStage) * 100)}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <h2 className="mb-3 text-lg font-semibold">New leads today</h2>
          <ul className="divide-y divide-white/10">
            {d.newestLeads.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0"><span className="block truncate font-medium">{l.name}</span><span className="block truncate text-sm text-white/50">{[l.source, l.project, l.owner && `→ ${l.owner}`].filter(Boolean).join(" · ")}</span></span>
                <span className="shrink-0 text-sm text-white/45">{formatDistanceToNowStrict(l.at, { addSuffix: true })}</span>
              </li>
            ))}
            {!d.newestLeads.length && <li className="py-6 text-center text-white/45">No new leads yet today.</li>}
          </ul>
        </div>
        <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <h2 className="mb-3 text-lg font-semibold">Where today&apos;s leads came from</h2>
          <ul className="space-y-2.5">
            {d.sourcesToday.map((s) => (
              <li key={s.name}>
                <div className="flex justify-between text-sm"><span className="text-white/80">{s.name}</span><span className="font-semibold tabular-nums">{s.n}</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gold-400" style={{ width: `${(s.n / maxSrc) * 100}%` }} /></div>
              </li>
            ))}
            {!d.sourcesToday.length && <li className="py-6 text-center text-white/45">Nothing yet today.</li>}
          </ul>
        </div>
        <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
          <h2 className="mb-3 text-lg font-semibold">Latest deals</h2>
          <ul className="divide-y divide-white/10">
            {d.latestWins.map((w) => (
              <li key={w.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0"><span className="block truncate font-medium">{w.title}</span><span className="block truncate text-sm text-white/50">{w.owner ?? "—"} · {formatDistanceToNowStrict(w.at, { addSuffix: true })}</span></span>
                <span className="shrink-0 font-semibold tabular-nums text-gold-400">{fmtPKR(w.value)}</span>
              </li>
            ))}
            {!d.latestWins.length && <li className="py-6 text-center text-white/45">No deals closed yet.</li>}
          </ul>
        </div>
      </section>
      <p className="mt-4 text-right text-xs text-white/35">Updates every minute</p>
    </main>
  );
}

import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Globe, MapPin, Tag, Target, Users } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { dialerPeople, isCallSupervisor } from "@/lib/calls";
import { ALL_KEY, GOAL_METRICS, campaignKey, prefixFor, prefixGoals, dailyCounts, effectiveGoals, goalLabel, goalState, lastDays, savedGoals, type Goal, type Goals } from "@/lib/call-goals";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveCallGoals } from "../actions";

export const metadata = { title: "Call targets" };

const TONE = { below: "bg-amber-50 text-amber-800 border-amber-200", met: "bg-emerald-50 text-emerald-800 border-emerald-200", over: "bg-sky-50 text-sky-800 border-sky-200" } as const;
const DOT = { below: "bg-amber-400", met: "bg-emerald-500", over: "bg-sky-500" } as const;
const BAR = { below: "bg-amber-400", met: "bg-emerald-500", over: "bg-sky-500" } as const;
const FROM_TONE = { own: "bg-navy-900/5 text-navy-900", campaign: "bg-violet-50 text-violet-700", prefix: "bg-teal-50 text-teal-700", all: "bg-slate-100 text-slate-600" } as const;

/** One "from – to" pair of boxes for a metric of a target key (an agent, a campaign or everyone). */
function Range({ k, m, g, label, hint }: { k: string; m: string; g?: Goal; label: string; hint?: Goal }) {
  const v = (n: number | null | undefined) => (n == null ? "" : String(n));
  return (
    <div className="flex items-center gap-1">
      <input name={`${m}_min_${k}`} defaultValue={v(g?.min)} inputMode="numeric" placeholder={hint ? String(hint.min) : "—"} className="input h-8 w-[4.5rem] text-center tabular-nums placeholder:text-muted/50" aria-label={`${label} ${m} from`} />
      <span className="text-muted">–</span>
      <input name={`${m}_max_${k}`} defaultValue={v(g?.max)} inputMode="numeric" placeholder={hint?.max != null ? String(hint.max) : "—"} className="input h-8 w-[4.5rem] text-center tabular-nums placeholder:text-muted/50" aria-label={`${label} ${m} to`} />
    </div>
  );
}

/**
 * Calls → Targets (supervisors). Three levels, the most specific wins: an agent's own target, else the target of the
 * campaign they're calling (e.g. local numbers 250–300 a day, international 550–600), else everyone's default.
 * Today's progress for the team and each agent, and the last 7 days.
 */
export default async function CallTargetsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const viewer = await requirePermission("calls");
  if (!isCallSupervisor(viewer)) redirect("/no-access");
  const kindParam = (await searchParams).kind;
  const kind = kindParam === "sales" ? "sales" : kindParam === "all" ? "all" : "csr";
  const people = (await dialerPeople()).filter((p) => p.canLog && (kind === "all" || p.kind === kind));
  const ids = people.map((p) => p.id);
  const days = lastDays(7);
  const today = days[0]!;
  const campaigns = await db.callCampaign.findMany({ where: { status: "active", roundOf: null }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, kind: true, dialPrefix: true } });
  const [eff, own, levels, counts, ends, prefixes] = await Promise.all([
    effectiveGoals(ids), savedGoals(ids), savedGoals([ALL_KEY, ...campaigns.map((c) => campaignKey(c.id))]),
    dailyCounts(ids, days), db.callDayNote.findMany({ where: { agentId: { in: ids }, date: today, endedAt: { not: null } } }),
    prefixGoals(),
  ]);
  const endBy = new Map(ends.map((e) => [e.agentId, e]));
  const all: Goals = levels.get(ALL_KEY) ?? {};

  // Team today.
  const todayOf = (id: string) => counts.get(`${id}|${today}`) ?? { calls: 0, connected: 0, interested: 0 };
  const team = ids.reduce((t, id) => { const c = todayOf(id); return { calls: t.calls + c.calls, connected: t.connected + c.connected, interested: t.interested + c.interested }; }, { calls: 0, connected: 0, interested: 0 });
  const teamTarget = ids.reduce((n, id) => n + (eff.get(id)?.goals.calls?.min ?? 0), 0);
  const states = ids.map((id) => { const g = eff.get(id)?.goals.calls; const n = todayOf(id).calls; return !g ? "none" : n === 0 ? "idle" : goalState(n, g); });
  const n = (s: string) => states.filter((x) => x === s).length;
  const pct = (a: number, b: number) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);

  return (
    <>
      <PageHeader title="Call targets" description="Set targets for everyone, by campaign name prefix (e.g. every campaign starting “UK”), per campaign (e.g. local numbers 250–300 calls a day, international 550–600) or for one agent. The most specific one counts: agent → campaign → prefix → everyone. Agents see their progress on the dialer." />

      {/* Team today */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="col-span-2 p-4">
          <div className="flex items-baseline justify-between"><span className="text-sm text-muted">Team calls today</span><span className="text-xs text-muted">{teamTarget ? `target ${teamTarget.toLocaleString()}` : "no targets"}</span></div>
          <div className="mt-1 text-3xl font-semibold tabular-nums">{team.calls.toLocaleString()}{teamTarget ? <span className="text-base font-normal text-muted"> / {teamTarget.toLocaleString()}</span> : null}</div>
          {teamTarget > 0 && <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/5"><div className={cn("h-full rounded-full", team.calls >= teamTarget ? "bg-emerald-500" : "bg-amber-400")} style={{ width: `${pct(team.calls, teamTarget)}%` }} /></div>}
          <p className="mt-2 text-xs text-muted">{team.connected.toLocaleString()} connected · {team.interested} interested</p>
        </Card>
        {([["On target", n("met") + n("over"), "text-emerald-700"], ["Below target", n("below"), "text-amber-700"], ["No calls yet", n("idle"), "text-red-600"]] as const).map(([l, v, c]) => (
          <Card key={l} className="p-4"><div className="text-sm text-muted">{l}</div><div className={cn("mt-1 text-3xl font-semibold tabular-nums", c)}>{v}</div><div className="text-xs text-muted">of {ids.length} agents</div></Card>
        ))}
      </div>

      <div className="mb-4 flex w-fit rounded-lg bg-black/5 p-0.5 text-sm">
        {([["csr", "CSR agents"], ["sales", "Sales agents"], ["all", "Everyone"]] as const).map(([k, l]) => (
          <Link key={k} href={k === "csr" ? "/calls/targets" : `/calls/targets?kind=${k}`} className={cn("rounded-md px-3 py-1.5", kind === k ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink")}>{l}</Link>
        ))}
      </div>

      <ActionForm action={saveCallGoals} className="space-y-6">
        {/* Everyone + campaigns */}
        <Card className="overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <h2 className="flex items-center gap-2 font-medium"><Target className="size-4 text-muted" /> Default and campaign targets</h2>
            <span className="text-xs text-muted">Per agent, per day. Quick fill: <b>Local</b> 250–300 · <b>International</b> 550–600 calls.</span>
          </div>
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Applies to</th>
                {GOAL_METRICS.map(([, l]) => <th key={l} className="px-3 py-2.5 font-medium">{l} <span className="font-normal normal-case">(from – to)</span></th>)}
                <th className="px-3 py-2.5 font-medium">Quick fill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              <tr className="bg-canvas/30">
                <td className="px-4 py-2.5"><input type="hidden" name="agent" value={ALL_KEY} /><span className="flex items-center gap-2 font-medium"><Users className="size-4 text-muted" /> Everyone</span><span className="block text-xs text-muted">when no campaign or own target is set</span></td>
                {GOAL_METRICS.map(([m]) => <td key={m} className="px-3 py-2.5"><Range k={ALL_KEY} m={m} g={all[m]} label="Everyone" /></td>)}
                <td className="px-3 py-2.5"><Presets k={ALL_KEY} /></td>
              </tr>
              {/* Prefixes: every campaign whose name starts with the text gets these targets. */}
              <tr className="bg-teal-50/40"><td colSpan={GOAL_METRICS.length + 2} className="px-4 py-1.5 text-xs font-medium uppercase tracking-wide text-teal-800">By campaign name prefix <span className="font-normal normal-case text-muted">· campaigns whose name starts with the text (capitals don&apos;t matter; the longest match wins). Empty all boxes to remove one.</span></td></tr>
              {prefixes.map((p) => {
                const n = campaigns.filter((c) => prefixFor(c.name, prefixes)?.key === p.key);
                return (
                  <tr key={p.key}>
                    <td className="px-4 py-2.5"><input type="hidden" name="agent" value={p.key} /><span className="flex items-center gap-2 font-medium"><Tag className="size-4 text-teal-600" /> Starts with “{p.prefix}”</span><span className="block max-w-xs truncate text-xs text-muted" title={n.map((c) => c.name).join(", ")}>{n.length ? `${n.length} active campaign(s): ${n.map((c) => c.name).join(", ")}` : "No active campaign matches yet"}</span></td>
                    {GOAL_METRICS.map(([m]) => <td key={m} className="px-3 py-2.5"><Range k={p.key} m={m} g={p.goals[m]} label={`Prefix ${p.prefix}`} hint={all[m]} /></td>)}
                    <td className="px-3 py-2.5"><Presets k={p.key} /></td>
                  </tr>
                );
              })}
              {[1, 2].map((i) => (
                <tr key={`new${i}`}>
                  <td className="px-4 py-2.5"><input type="hidden" name="agent" value={`@new${i}`} /><input name={`prefix_@new${i}`} placeholder="New prefix, e.g. UK" maxLength={40} className="input h-8 w-48" aria-label="New campaign name prefix" /></td>
                  {GOAL_METRICS.map(([m]) => <td key={m} className="px-3 py-2.5"><Range k={`@new${i}`} m={m} label="New prefix" /></td>)}
                  <td className="px-3 py-2.5" />
                </tr>
              ))}
              <tr className="bg-violet-50/40"><td colSpan={GOAL_METRICS.length + 2} className="px-4 py-1.5 text-xs font-medium uppercase tracking-wide text-violet-800">Single campaigns <span className="font-normal normal-case text-muted">· these beat a prefix target</span></td></tr>
              {campaigns.map((c) => {
                const k = campaignKey(c.id), g = levels.get(k) ?? {};
                const pre = prefixFor(c.name, prefixes);
                const working = [...eff.values()].filter((e) => e.campaign?.id === c.id).length;
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-2.5"><input type="hidden" name="agent" value={k} /><span className="font-medium">{c.name}</span><span className="block text-xs text-muted">{c.kind === "sales" ? "Sales campaign" : "CSR campaign"}{working ? ` · ${working} agent(s) on it today` : ""}{pre ? ` · prefix “${pre.prefix}”` : ""}</span></td>
                    {GOAL_METRICS.map(([m]) => <td key={m} className="px-3 py-2.5"><Range k={k} m={m} g={g[m]} label={c.name} hint={pre?.goals[m] ?? all[m]} /></td>)}
                    <td className="px-3 py-2.5"><Presets k={k} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        {/* Agents */}
        {people.length === 0 ? <Card><EmptyState title="No agents here" description="People with the dialer (Calls → Edit) show up here." /></Card> : (
          <Card className="overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <h2 className="font-medium">Agents</h2>
              <span className="text-xs text-muted">Leave an agent&apos;s boxes empty to use their campaign&apos;s or everyone&apos;s target (shown faint).</span>
            </div>
            <table className="w-full min-w-[1150px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Agent</th>
                  <th className="px-3 py-2.5 font-medium">Today</th>
                  {GOAL_METRICS.map(([, l]) => <th key={l} className="px-3 py-2.5 font-medium">Own: {l.toLowerCase()}</th>)}
                  <th className="px-4 py-2.5 font-medium">Last 7 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {people.map((p) => {
                  const e = eff.get(p.id)!;
                  const g = e.goals, c = todayOf(p.id), main = g.calls;
                  const st = main ? goalState(c.calls, main) : null;
                  const met = main ? days.filter((d) => (counts.get(`${p.id}|${d}`)?.calls ?? 0) >= main.min).length : 0;
                  const end = endBy.get(p.id);
                  return (
                    <tr key={p.id} className="align-middle">
                      <td className="px-4 py-2.5">
                        <input type="hidden" name="agent" value={p.id} />
                        <span className="font-medium">{p.name}</span>
                        <span className="block text-xs text-muted">{e.campaign ? e.campaign.name : p.kind === "csr" ? "CSR agent" : p.roles || "Sales"}</span>
                        {end && <span className="block text-xs text-emerald-700">Ended {format(end.endedAt!, "h:mm a")}{end.endReason && <span className="text-red-700"> · {end.endReason}</span>}</span>}
                      </td>
                      <td className="w-64 px-3 py-2.5">
                        <div className="flex items-baseline justify-between gap-2 text-xs">
                          <span className="text-sm font-semibold tabular-nums">{c.calls}{main ? <span className="font-normal text-muted"> / {goalLabel(main)}</span> : null}</span>
                          {e.from.calls && <span className={cn("truncate rounded px-1.5 py-0.5 text-[10px]", FROM_TONE[e.from.calls.kind])} title={e.from.calls.label}>{e.from.calls.kind === "own" ? "own" : e.from.calls.kind === "campaign" ? "campaign" : e.from.calls.kind === "prefix" ? "prefix" : "everyone"}</span>}
                        </div>
                        {main && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/5"><div className={cn("h-full rounded-full", BAR[st!])} style={{ width: `${pct(c.calls, main.max ?? main.min)}%` }} /></div>}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {GOAL_METRICS.filter(([m]) => m !== "calls").map(([m, l]) => {
                            const goal = g[m];
                            const s = goal ? goalState(c[m], goal) : null;
                            return <span key={m} className={cn("rounded border px-1.5 py-0.5 text-[11px] tabular-nums", s ? TONE[s] : "border-line text-muted")}>{l.split(" ")[0]} {c[m]}{goal ? ` / ${goalLabel(goal)}` : ""}</span>;
                          })}
                        </div>
                      </td>
                      {GOAL_METRICS.map(([m]) => <td key={m} className="px-3 py-2.5"><Range k={p.id} m={m} g={own.get(p.id)?.[m]} label={p.name} hint={e.from[m]?.kind !== "own" ? g[m] : undefined} /></td>)}
                      <td className="px-4 py-2.5">
                        {main ? (
                          <div>
                            <div className="flex gap-1">
                              {days.slice().reverse().map((d) => {
                                const k = counts.get(`${p.id}|${d}`)?.calls ?? 0;
                                return <span key={d} title={`${format(new Date(`${d}T12:00:00`), "EEE d MMM")}: ${k} calls (target ${goalLabel(main)})`} className={cn("flex size-6 items-center justify-center rounded text-[10px] font-medium text-white", k === 0 ? "bg-slate-200 text-slate-500" : DOT[goalState(k, main)])}>{k}</span>;
                              })}
                            </div>
                            <span className="mt-1 block text-[11px] text-muted">Met {met} of 7 days</span>
                          </div>
                        ) : <span className="text-xs text-muted">No calls target</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-4 rounded-xl border border-line bg-surface p-3 shadow-lg">
          <SubmitButton>Save targets</SubmitButton>
          <span className="flex flex-wrap gap-3 text-xs text-muted">
            <span className="flex items-center gap-1"><span className={`size-2.5 rounded ${DOT.below}`} /> below</span>
            <span className="flex items-center gap-1"><span className={`size-2.5 rounded ${DOT.met}`} /> met</span>
            <span className="flex items-center gap-1"><span className={`size-2.5 rounded ${DOT.over}`} /> above the range</span>
            <span>From only = an exact number. Calls made don&apos;t count WhatsApp messages.</span>
          </span>
        </div>
      </ActionForm>
    </>
  );
}

/** Quick fill buttons: they save the form with this row set to the local / international calls range. */
function Presets({ k }: { k: string }) {
  const btn = "inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs hover:bg-canvas";
  return (
    <div className="flex gap-1">
      <button type="submit" name="preset" value={`${k}|local`} className={btn} title="Calls 250–300 a day"><MapPin className="size-3" /> Local</button>
      <button type="submit" name="preset" value={`${k}|intl`} className={btn} title="Calls 550–600 a day"><Globe className="size-3" /> Intl</button>
    </div>
  );
}

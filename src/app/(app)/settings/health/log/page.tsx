import { redirect } from "next/navigation";
import { format, subDays, startOfDay } from "date-fns";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { CAUSE_LABEL, causeOf, pct, perfSettings, type Cause } from "@/lib/perf-log";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import Link from "@/components/link";
import { cn } from "@/lib/utils";
import { resolveError, savePerfSettings } from "./actions";

export const metadata = { title: "Speed & error log" };
export const dynamic = "force-dynamic";

type SP = { tab?: string; days?: string; user?: string; q?: string; kind?: string; slow?: string; day?: string; time?: string; src?: string; err?: string };
const KINDS: Record<string, string> = { load: "Opened page", nav: "Moved to page", action: "Saved", api: "Looked up" };
const sec = (ms: number) => ms >= 10000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`;
const TONE: Record<Cause, "green" | "red" | "amber" | "navy" | "neutral"> = { ok: "green", server: "red", internet: "amber", device: "navy", offline: "neutral" };
const netText = (e: { net: string | null; rtt: number | null; down: number | null }) =>
  e.net === "offline" ? "offline" : [e.net?.toUpperCase(), e.rtt != null ? `${e.rtt} ms delay` : null, e.down != null ? `${e.down} Mbps` : null].filter(Boolean).join(" · ") || "unknown";

export default async function SpeedLogPage({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireUser();
  if (!me.isSuperAdmin) redirect("/no-access");
  const sp = await searchParams;
  const s = await perfSettings();
  const off = s.record === "off";
  const tab = sp.tab === "errors" ? "errors" : sp.tab === "check" ? "check" : "speed";
  const days = [1, 7, 30].includes(Number(sp.days)) ? Number(sp.days) : 7;
  const from = days === 1 ? startOfDay(new Date()) : subDays(new Date(), days);
  const users = await db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const name = new Map(users.map((u) => [u.id, u.name]));
  const link = (p: Partial<SP>) => `/settings/health/log?${new URLSearchParams(Object.entries({ tab, days: String(days), user: sp.user, q: sp.q, kind: sp.kind, slow: sp.slow, src: sp.src, ...p }).filter(([, v]) => v) as [string, string][]).toString()}`;

  return (
    <>
      <PageHeader title="Speed & error log" description="How long every page, save and lookup took for each person, with their internet at that moment, and every error with who hit it. Use it to check a 'AMS is slow' complaint: is it AMS, or their internet or phone?" />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/settings/health" className="text-sm text-muted hover:text-ink">← System health</Link>
        <span className="flex-1" />
        {(["speed", "errors", "check"] as const).map((t) => (
          <Link key={t} href={link({ tab: t })} className={cn("rounded-full border px-3.5 py-1.5 text-sm", tab === t ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas")}>
            {t === "speed" ? "Speed" : t === "errors" ? "Errors" : "Check a complaint"}
          </Link>
        ))}
      </div>
      {off && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Speed recording is switched off (Settings below). Errors are still kept.</p>}

      {tab === "speed" && <Speed sp={sp} from={from} days={days} slowMs={s.slowMs} users={users} name={name} link={link} />}
      {tab === "errors" && <Errors sp={sp} from={from} days={days} users={users} name={name} link={link} />}
      {tab === "check" && <Check sp={sp} slowMs={s.slowMs} users={users} name={name} />}

      <Card className="mt-6 p-5">
        <h2 className="mb-3 font-semibold">Settings</h2>
        <ActionForm action={savePerfSettings} className="flex flex-wrap items-end gap-4">
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">Call it slow after (seconds)</span><input name="slowSec" type="number" step="0.5" min="1" max="20" defaultValue={s.slowMs / 1000} className="input w-28" /></label>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">Keep timings for (days)</span><input name="keepDays" type="number" min="3" max="90" defaultValue={s.keepDays} className="input w-28" /></label>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">Record</span>
            <select name="record" defaultValue={s.record} className="input w-52"><option value="all">Everything (best for checking)</option><option value="slow">Only slow ones (less data)</option><option value="off">Nothing (switched off)</option></select></label>
          <SubmitButton>Save</SubmitButton>
        </ActionForm>
        <p className="mt-3 text-xs text-muted">&quot;Server wait&quot; is the time until AMS answered (AMS + their internet). The rest is their phone or computer drawing the page. Internet quality comes from their browser (Chrome, Edge and the AMS app report it; iPhones don&apos;t). Errors are kept 90 days.</p>
      </Card>
    </>
  );
}

type Ctx = { sp: SP; from: Date; days: number; users: { id: string; name: string }[]; name: Map<string, string>; link: (p: Partial<SP>) => string };

function Filters({ sp, users, days, link, extra }: Omit<Ctx, "from" | "name"> & { extra?: React.ReactNode }) {
  return (
    <form className="mb-4 flex flex-wrap items-end gap-2" action="/settings/health/log">
      <input type="hidden" name="tab" value={sp.tab ?? "speed"} />
      <div className="flex gap-1">
        {[1, 7, 30].map((d) => <Link key={d} href={link({ days: String(d) })} className={cn("rounded-lg border px-3 py-2 text-sm", days === d ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface")}>{d === 1 ? "Today" : `${d} days`}</Link>)}
      </div>
      <input type="hidden" name="days" value={days} />
      <select name="user" defaultValue={sp.user ?? ""} className="input w-48"><option value="">Everyone</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
      <input name="q" defaultValue={sp.q ?? ""} placeholder="Page contains… (e.g. leads)" className="input w-56" />
      {extra}
      <button className="h-10 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas">Show</button>
    </form>
  );
}

async function Speed({ sp, from, days, slowMs, users, name, link }: Ctx & { slowMs: number }) {
  const where = { at: { gte: from }, ...(sp.user && { userId: sp.user }), ...(sp.q && { path: { contains: sp.q } }), ...(sp.kind && KINDS[sp.kind] && { kind: sp.kind }) };
  const rows = await db.perfEvent.findMany({ where, orderBy: { at: "desc" }, take: 20000 });
  const all = rows.map((r) => r.ms).sort((a, b) => a - b);
  const slow = rows.filter((r) => r.ms >= slowMs);
  const causes = new Map<Cause, number>();
  for (const r of slow) { const c = causeOf(r, slowMs); causes.set(c, (causes.get(c) ?? 0) + 1); }
  const group = <K extends string>(key: (r: (typeof rows)[number]) => K) => {
    const m = new Map<K, typeof rows>();
    for (const r of rows) { const k = key(r); m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()].map(([k, list]) => {
      const ms = list.map((r) => r.ms).sort((a, b) => a - b);
      const rtts = list.map((r) => r.rtt).filter((x): x is number => x != null).sort((a, b) => a - b);
      const nets = new Map<string, number>(); for (const r of list) if (r.net) nets.set(r.net, (nets.get(r.net) ?? 0) + 1);
      const slowList = list.filter((r) => r.ms >= slowMs);
      const mainCause = [...slowList.reduce((m, r) => m.set(causeOf(r, slowMs), (m.get(causeOf(r, slowMs)) ?? 0) + 1), new Map<Cause, number>()).entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return { k, n: list.length, med: pct(ms, 0.5), p90: pct(ms, 0.9), max: ms[ms.length - 1] ?? 0, slow: slowList.length, rtt: rtts.length ? pct(rtts, 0.5) : null, net: [...nets.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, mainCause };
    }).sort((a, b) => b.p90 - a.p90);
  };
  const byPage = group((r) => r.path).slice(0, 25);
  const byUser = group((r) => r.userId ?? "—");

  return (
    <>
      <Filters sp={sp} users={users} days={days} link={link} extra={
        <select name="kind" defaultValue={sp.kind ?? ""} className="input w-40"><option value="">All kinds</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>} />
      {rows.length === 0 ? <Card><EmptyState title="No timings yet" description="Timings appear as people use AMS (the browser sends them every few seconds)." /></Card> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[["Timings", rows.length.toLocaleString()], ["Typical (median)", sec(pct(all, 0.5))], ["Slowest 10% from", sec(pct(all, 0.9))], [`Slow (over ${sec(slowMs)})`, `${slow.length} · ${Math.round((slow.length / rows.length) * 100)}%`], ["Main cause of slow", slow.length ? CAUSE_LABEL[[...causes.entries()].sort((a, b) => b[1] - a[1])[0]![0]] : "—"]].map(([l, v]) => (
              <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className="mt-1 text-xl font-semibold">{v}</p></Card>
            ))}
          </div>
          {slow.length > 0 && (
            <Card className="mb-4 p-4">
              <p className="mb-2 text-sm font-semibold">Why things were slow</p>
              <div className="space-y-1.5">
                {[...causes.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => (
                  <div key={c} className="grid grid-cols-[13rem_1fr_3rem] items-center gap-3 text-sm">
                    <span>{CAUSE_LABEL[c]}</span>
                    <span className="h-2.5 overflow-hidden rounded-full bg-canvas"><span className={cn("block h-full rounded-full", c === "server" ? "bg-red-500" : c === "internet" ? "bg-amber-500" : c === "device" ? "bg-navy-700" : "bg-slate-400")} style={{ width: `${(n / slow.length) * 100}%` }} /></span>
                    <span className="text-right tabular-nums">{n}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <Card className="overflow-x-auto">
              <p className="px-4 pt-4 text-sm font-semibold">By person</p>
              <table className="w-full text-sm"><thead><tr><th className="th">Person</th><th className="th text-right">Timings</th><th className="th text-right">Typical</th><th className="th text-right">Slowest 10%</th><th className="th text-right">Slow</th><th className="th">Their internet</th><th className="th">Mostly</th></tr></thead>
                <tbody>{byUser.map((g) => (
                  <tr key={g.k} className="border-t border-line">
                    <td className="td"><Link href={link({ user: g.k })} className="font-medium hover:underline">{name.get(g.k) ?? "Unknown"}</Link></td>
                    <td className="td text-right tabular-nums">{g.n}</td><td className="td text-right tabular-nums">{sec(g.med)}</td><td className="td text-right tabular-nums">{sec(g.p90)}</td><td className="td text-right tabular-nums">{g.slow}</td>
                    <td className="td whitespace-nowrap text-xs">{g.net?.toUpperCase() ?? "—"}{g.rtt != null && ` · ${g.rtt} ms`}</td>
                    <td className="td">{g.mainCause && g.mainCause !== "ok" ? <Badge tone={TONE[g.mainCause]}>{CAUSE_LABEL[g.mainCause]}</Badge> : <Badge tone="green">Fast</Badge>}</td>
                  </tr>))}</tbody></table>
            </Card>
            <Card className="overflow-x-auto">
              <p className="px-4 pt-4 text-sm font-semibold">Slowest pages</p>
              <table className="w-full text-sm"><thead><tr><th className="th">Page</th><th className="th text-right">Opened</th><th className="th text-right">Typical</th><th className="th text-right">Slowest 10%</th><th className="th text-right">Worst</th></tr></thead>
                <tbody>{byPage.map((g) => (
                  <tr key={g.k} className="border-t border-line">
                    <td className="td max-w-[18rem] truncate"><Link href={link({ q: g.k })} className="font-mono text-xs hover:underline">{g.k}</Link></td>
                    <td className="td text-right tabular-nums">{g.n}</td><td className="td text-right tabular-nums">{sec(g.med)}</td>
                    <td className={cn("td text-right tabular-nums", g.p90 >= slowMs && "font-semibold text-red-600")}>{sec(g.p90)}</td><td className="td text-right tabular-nums">{sec(g.max)}</td>
                  </tr>))}</tbody></table>
            </Card>
          </div>
          <EventTable title={sp.slow === "all" ? "Every timing (newest first)" : `Slow ones (newest first) · ${slow.length}`} rows={(sp.slow === "all" ? rows : slow).slice(0, 300)} slowMs={slowMs} name={name}
            toggle={<Link href={link({ slow: sp.slow === "all" ? undefined : "all" })} className="text-xs text-navy-700 hover:underline">{sp.slow === "all" ? "Show only slow" : "Show every timing"}</Link>} />
        </>
      )}
    </>
  );
}

function EventTable({ title, rows, slowMs, name, toggle }: { title: string; rows: { id: string; at: Date; userId: string | null; kind: string; path: string; ms: number; ttfb: number | null; net: string | null; rtt: number | null; down: number | null; device: string | null }[]; slowMs: number; name: Map<string, string>; toggle?: React.ReactNode }) {
  return (
    <Card className="overflow-x-auto">
      <div className="flex items-center justify-between px-4 pt-4"><p className="text-sm font-semibold">{title}</p>{toggle}</div>
      {rows.length === 0 ? <p className="p-4 text-sm text-muted">Nothing here.</p> : (
        <table className="w-full text-sm">
          <thead><tr><th className="th">When</th><th className="th">Person</th><th className="th">What</th><th className="th">Page</th><th className="th text-right">Took</th><th className="th text-right">Server wait</th><th className="th">Internet</th><th className="th">Device</th><th className="th">Verdict</th></tr></thead>
          <tbody>{rows.map((r) => { const c = causeOf(r, slowMs); return (
            <tr key={r.id} className="border-t border-line">
              <td className="td whitespace-nowrap text-xs">{format(r.at, "d MMM, h:mm:ss a")}</td>
              <td className="td whitespace-nowrap">{name.get(r.userId ?? "") ?? "Unknown"}</td>
              <td className="td whitespace-nowrap text-xs">{KINDS[r.kind] ?? r.kind}</td>
              <td className="td max-w-[16rem] truncate font-mono text-xs" title={r.path}>{r.path}</td>
              <td className={cn("td text-right tabular-nums", r.ms >= slowMs && "font-semibold text-red-600")}>{sec(r.ms)}</td>
              <td className="td text-right tabular-nums text-xs">{r.ttfb != null ? sec(r.ttfb) : "—"}</td>
              <td className="td whitespace-nowrap text-xs">{netText(r)}</td>
              <td className="td whitespace-nowrap text-xs">{r.device ?? "—"}</td>
              <td className="td whitespace-nowrap"><Badge tone={TONE[c]}>{CAUSE_LABEL[c]}</Badge></td>
            </tr>); })}</tbody>
        </table>
      )}
    </Card>
  );
}

async function Errors({ sp, from, days, users, name, link }: Ctx) {
  const evWhere = { at: { gte: from }, ...(sp.user && { userId: sp.user }), ...(sp.q && { path: { contains: sp.q } }) };
  const events = await db.errorEvent.findMany({ where: evWhere, orderBy: { at: "desc" }, take: 5000 });
  const ids = [...new Set(events.map((e) => e.errorId))];
  const logs = await db.errorLog.findMany({
    where: { ...(ids.length || sp.user ? { id: { in: ids } } : { lastAt: { gte: from } }), ...(sp.src && { source: sp.src }) },
    orderBy: { lastAt: "desc" }, take: 200,
  });
  const byErr = new Map<string, typeof events>();
  for (const e of events) byErr.set(e.errorId, [...(byErr.get(e.errorId) ?? []), e]);
  return (
    <>
      <Filters sp={sp} users={users} days={days} link={link} extra={
        <select name="src" defaultValue={sp.src ?? ""} className="input w-36"><option value="">Server + browser</option><option value="server">Server</option><option value="browser">Browser</option></select>} />
      {logs.length === 0 ? <Card><EmptyState title="No errors in this period" description="Server crashes and browser errors appear here with who hit them, where and on what device." /></Card> : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-line">
            {logs.map((l) => {
              const ev = byErr.get(l.id) ?? [];
              const people = [...new Set(ev.map((e) => e.userId).filter(Boolean))].map((u) => name.get(u!) ?? "Unknown");
              return (
                <li key={l.id} className="px-4 py-3 text-sm">
                  <details open={sp.err === l.id}>
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                      <Badge tone={l.source === "server" ? "red" : "amber"}>{l.source}</Badge>
                      {/^Slow page/.test(l.message) && <Badge tone="navy">slow</Badge>}
                      <span className="min-w-0 flex-1 font-medium">{l.message.slice(0, 200)}</span>
                      <span className="text-xs text-muted">{ev.length || l.count}× in period · {people.length ? `${people.length} ${people.length === 1 ? "person" : "people"}` : "no one signed in"} · last {format(l.lastAt, "d MMM h:mm a")}</span>
                    </summary>
                    <div className="mt-3 space-y-3">
                      <p className="text-xs text-muted">Page: <span className="font-mono">{l.path ?? "—"}</span> · first seen {format(l.firstAt, "d MMM yyyy h:mm a")} · {l.count}× in total{people.length > 0 && <> · hit by {people.join(", ")}</>}</p>
                      {l.stack && <pre className="max-h-72 overflow-auto rounded-lg bg-canvas p-3 text-[11px] leading-snug">{l.stack}</pre>}
                      {ev.length > 0 && (
                        <div className="overflow-x-auto rounded-lg border border-line">
                          <table className="w-full text-xs"><thead><tr><th className="th">When</th><th className="th">Person</th><th className="th">Page</th><th className="th">Device</th></tr></thead>
                            <tbody>{ev.slice(0, 50).map((e) => (
                              <tr key={e.id} className="border-t border-line"><td className="td whitespace-nowrap">{format(e.at, "d MMM, h:mm:ss a")}</td><td className="td">{name.get(e.userId ?? "") ?? "—"}</td><td className="td font-mono">{e.path ?? "—"}</td><td className="td">{e.device ?? "—"}</td></tr>
                            ))}</tbody></table>
                        </div>
                      )}
                      <form action={resolveError}><input type="hidden" name="id" value={l.id} /><button className="rounded-lg border border-line px-3 py-1.5 text-xs hover:bg-canvas">Mark as fixed (hide until it happens again)</button></form>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </>
  );
}

async function Check({ sp, slowMs, users, name }: { sp: SP; slowMs: number; users: { id: string; name: string }[]; name: Map<string, string> }) {
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : format(new Date(), "yyyy-MM-dd");
  const time = sp.time && /^\d{2}:\d{2}$/.test(sp.time) ? sp.time : "";
  const at = time ? new Date(`${day}T${time}:00`) : null;
  const winFrom = at ? new Date(+at - 45 * 60_000) : new Date(`${day}T00:00:00`);
  const winTo = at ? new Date(+at + 45 * 60_000) : new Date(`${day}T23:59:59`);
  const rows = sp.user ? await db.perfEvent.findMany({ where: { userId: sp.user, at: { gte: winFrom, lte: winTo } }, orderBy: { at: "asc" }, take: 2000 }) : [];
  const errs = sp.user ? await db.errorEvent.findMany({ where: { userId: sp.user, at: { gte: winFrom, lte: winTo } }, orderBy: { at: "asc" }, take: 200 }) : [];
  const errMsgs = errs.length ? new Map((await db.errorLog.findMany({ where: { id: { in: [...new Set(errs.map((e) => e.errorId))] } }, select: { id: true, message: true } })).map((e) => [e.id, e.message])) : new Map<string, string>();
  // Everyone else at the same time: if AMS was slow for them too, it was AMS.
  const others = sp.user ? await db.perfEvent.findMany({ where: { userId: { not: sp.user }, at: { gte: winFrom, lte: winTo } }, select: { ms: true }, take: 5000 }) : [];
  const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
  const om = others.map((r) => r.ms).sort((a, b) => a - b);
  const slow = rows.filter((r) => r.ms >= slowMs);
  const causeCount = slow.reduce((m, r) => m.set(causeOf(r, slowMs), (m.get(causeOf(r, slowMs)) ?? 0) + 1), new Map<Cause, number>());
  const main = [...causeCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const who = name.get(sp.user ?? "") ?? "";
  const verdict = !sp.user ? null : rows.length === 0
    ? `${who} didn't use AMS in this window (no timings). If they say it was slow then, they may not have been on AMS, or Speed log was off.`
    : slow.length === 0
      ? `Everything ${who} did was fast: typically ${sec(pct(ms, 0.5))}, slowest ${sec(ms[ms.length - 1]!)}. No sign of slowness.`
      : main === "server"
        ? `${slow.length} of ${rows.length} were slow, mostly AMS's server (it took long to answer). ${om.length ? `Others at the same time: typically ${sec(pct(om, 0.5))}, slowest 10% from ${sec(pct(om, 0.9))}.` : ""} The complaint looks true: worth checking.`
        : main === "internet"
          ? `${slow.length} of ${rows.length} were slow because of ${who}'s internet (weak signal or slow connection). ${om.length ? `AMS was fine for others then (typically ${sec(pct(om, 0.5))}).` : ""}`
          : main === "device"
            ? `${slow.length} of ${rows.length} were slow on ${who}'s phone/computer: AMS answered quickly but the device took long to show the page. An old phone or many open tabs.`
            : `${slow.length} of ${rows.length} were slow while ${who} had no internet.`;
  return (
    <>
      <form className="mb-4 flex flex-wrap items-end gap-2" action="/settings/health/log">
        <input type="hidden" name="tab" value="check" />
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">Who complained</span><select name="user" defaultValue={sp.user ?? ""} className="input w-52" required><option value="">Choose…</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">Day</span><input type="date" name="day" defaultValue={day} className="input w-44" /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">About what time (empty = whole day)</span><input type="time" name="time" defaultValue={time} className="input w-36" /></label>
        <button className="h-10 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800">Check</button>
      </form>
      {verdict && (
        <Card className={cn("mb-4 border-l-4 p-4", !slow.length ? "border-l-emerald-500" : main === "server" ? "border-l-red-500" : "border-l-amber-500")}>
          <p className="text-xs text-muted">{format(winFrom, "d MMM, h:mm a")} – {format(winTo, "h:mm a")}</p>
          <p className="mt-1 text-[15px] font-medium">{verdict}</p>
          {causeCount.size > 1 && <p className="mt-1 text-sm">Slow ones by cause: {[...causeCount.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => `${n} ${CAUSE_LABEL[c].toLowerCase()}`).join(" · ")}</p>}
          {rows.length > 0 && <p className="mt-2 text-xs text-muted">{rows.length} timings · typical {sec(pct(ms, 0.5))} · their internet: {netText(rows[rows.length - 1]!)} · device: {rows[rows.length - 1]!.device ?? "unknown"}{errs.length > 0 && ` · ${errs.length} error${errs.length === 1 ? "" : "s"}`}</p>}
        </Card>
      )}
      {errs.length > 0 && (
        <Card className="mb-4 p-4"><p className="mb-2 text-sm font-semibold">Errors {who} hit</p>
          <ul className="space-y-1 text-sm">{errs.map((e) => <li key={e.id}><span className="text-xs text-muted">{format(e.at, "h:mm:ss a")}</span> · {errMsgs.get(e.errorId)?.slice(0, 160)} <span className="font-mono text-xs text-muted">{e.path}</span></li>)}</ul>
        </Card>
      )}
      {sp.user && <EventTable title={`Everything ${who} did (oldest first)`} rows={rows} slowMs={slowMs} name={name} />}
    </>
  );
}

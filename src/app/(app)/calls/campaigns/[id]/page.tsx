import { isCallSupervisor, dialerPeople } from "@/lib/calls";
import { redirect } from "next/navigation";
import Link from "@/components/link";
import { ListLink } from "@/components/list-memory";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { OUTCOMES, callAgents, outcome } from "@/lib/calls";
import { fmtPhone } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Button, Card, Drawer, LinkButton, PageHeader } from "@/components/ui";
import { DrillTiles } from "@/components/drill-tiles";
import { BarList } from "@/components/charts";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { addNumbersToBatch, bulkBatches, bulkTargets, createBatches, deleteCampaign, reassignBatch, saveVisibleFields, sendTargetToCrm, setCampaignStatus, uploadNumbers } from "../../actions";
import { BulkAll, BulkBar, BulkTick, DeleteCampaign } from "@/components/calls/bulk-bar";
import { CampaignForm } from "@/components/calls/campaign-form";
import { ImportNumbers } from "@/components/calls/import-numbers";
import { CallOrder } from "@/components/calls/call-order";
import { BatchMaker } from "@/components/calls/batch-maker";
import { listImportFiles } from "@/lib/call-files";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";

export const metadata = { title: "Campaign" };
const STATUS_LABEL: Record<string, string> = { new: "New", retry: "Retry later", callback: "Callback", done: "Done", dnc: "Do not call" };

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ status?: string; edit?: string; per?: string; page?: string; nq?: string; agent?: string; batch?: string; out?: string; round?: string; tries?: string }> }) {
  // Supervisors only: CSR agents work their own queue and never manage campaigns, batches or the team.
  if (!isCallSupervisor(await requirePermission("calls"))) redirect("/no-access");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const c = await db.callCampaign.findUnique({ where: { id } });
  if (!c) notFound();
  const off = await disabledFeatures();
  // Pick-up rate per Karachi hour over this campaign's calls (hours with at least 10 calls), best 3.
  const hourLogs = off.has("calls-besttime") ? [] : await db.callLog.findMany({ where: { campaignId: id, channel: { not: "whatsapp" } }, select: { startedAt: true, outcome: true }, orderBy: { startedAt: "desc" }, take: 5000 });
  const byHour = Array.from({ length: 24 }, () => ({ n: 0, r: 0 }));
  for (const l of hourLogs) { const b = byHour[new Date(+l.startedAt + 5 * 3_600_000).getUTCHours()]!; b.n++; if (outcome(l.outcome)?.reached) b.r++; }
  const bestHours = byHour.map((b, h) => ({ h, n: b.n, pct: b.n ? Math.round((b.r / b.n) * 100) : 0 })).filter((b) => b.n >= 10).sort((a, b) => b.pct - a.pct).slice(0, 3);
  await (await import("@/lib/call-batch-report")).linkLegacyRounds(id);
  // Numbers list: 20 a page by default (50, 100 or 500 to choose), with pages.
  const per = [20, 50, 100, 500].includes(Number(sp.per)) ? Number(sp.per) : 20;
  const nq = (sp.nq ?? "").trim(), digits = nq.replace(/\D/g, "");
  const numWhere = {
    campaignId: id, ...(sp.status === "round2" ? { round: 2 } : sp.status ? { status: sp.status } : {}),
    ...(sp.agent && { assigneeId: sp.agent === "none" ? null : sp.agent }), ...(sp.batch && { batchId: sp.batch === "none" ? null : sp.batch }),
    ...(sp.out && { outcome: sp.out === "none" ? null : sp.out }), ...(sp.round && { round: Number(sp.round) === 2 ? 2 : 1 }),
    ...(sp.tries === "0" ? { attempts: 0 } : sp.tries === "1" ? { attempts: 1 } : sp.tries === "2" ? { attempts: 2 } : sp.tries === "3" ? { attempts: { gte: 3 } } : {}),
    ...(nq && { OR: [{ name: { contains: nq } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] }),
  };
  const numFiltered = !!(sp.status || sp.agent || sp.batch || sp.out || sp.round || sp.tries || nq);
  const numTotal = await db.callTarget.count({ where: numWhere });
  const pages = Math.max(1, Math.ceil(numTotal / per)), page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const pageHref = (p: number, n = per) => { const q = new URLSearchParams(); for (const k of ["status", "nq", "agent", "batch", "out", "round", "tries"] as const) if (sp[k]) q.set(k, sp[k]!); if (n !== 20) q.set("per", String(n)); if (p > 1) q.set("page", String(p)); const t = q.toString(); return `/calls/campaigns/${id}${t ? `?${t}` : ""}#numbers`; };
  const [byStatus, byOutcome, batches, agents, targets, unassigned, samples, people] = await Promise.all([
    db.callTarget.groupBy({ by: ["status"], where: { campaignId: id }, _count: true }),
    db.callTarget.groupBy({ by: ["outcome"], where: { campaignId: id, outcome: { not: null } }, _count: true }),
    db.callBatch.findMany({ where: { campaignId: id }, include: { targets: { select: { status: true } } }, orderBy: { createdAt: "asc" } }),
    callAgents(true),
    db.callTarget.findMany({ where: numWhere, orderBy: [{ lastCalledAt: "desc" }, { createdAt: "asc" }, { id: "asc" }], take: per, skip: (page - 1) * per }),
    db.callTarget.count({ where: { campaignId: id, assigneeId: null, status: { in: ["new", "retry"] } } }),
    db.callTarget.findMany({ where: { campaignId: id, extra: { not: null } }, select: { extra: true }, take: 300 }),
    dialerPeople(),
  ]);
  const viewer = await requireUser();
  const givers = new Map((await db.user.findMany({ where: { id: { in: [...new Set(targets.map((t) => t.givenById).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const files = viewer.isSuperAdmin ? await listImportFiles(id) : [];
  // Every detail column the numbers have, and which ones agents don't see.
  const fields = [...new Set(samples.flatMap((t) => { try { return Object.keys(JSON.parse(t.extra!)); } catch { return []; } }))];
  const hidden = new Set<string>((() => { try { return JSON.parse(c.hiddenFields ?? "[]"); } catch { return []; } })());
  const count = (...st: string[]) => byStatus.filter((b) => st.includes(b.status)).reduce((s, b) => s + b._count, 0);
  const total = count("new", "retry", "callback", "done", "dnc");
  const worked = count("done", "dnc", ...(c.kind !== "sales" ? ["retry"] : []));
  const names = new Map(agents.map((a) => [a.id, a.name]));
  // Each batch with its 2nd round right under it (linked by parentId, or by the "2nd round · <name>" name).
  const parentOf = (x: (typeof batches)[number]) => x.parentId ? batches.find((p) => p.id === x.parentId) : batches.find((p) => p.id !== x.id && `2nd round · ${p.name}`.slice(0, 190) === x.name);
  const childOf = new Map<string, (typeof batches)[number]>();
  for (const x of batches) { const p = parentOf(x); if (p) childOf.set(p.id, x); }
  const ordered = batches.filter((x) => !parentOf(x)).flatMap((b) => { const c = childOf.get(b.id); return [{ b, child: c, parent: null as (typeof batches)[number] | null }, ...(c ? [{ b: c, child: undefined, parent: b }] : [])]; });

  // Per agent: batches given (2nd rounds apart), completed, numbers given and done.
  // Worked through: a result was given. In CSR campaigns "not answered / busy / switched off" (retry) is finished too —
  // it never comes back to the agent in that round — so it counts, matching the "left" count the agent sees.
  const finished = (st: string) => st === "done" || st === "dnc" || (c.kind !== "sales" && st === "retry");
  const doneSt = (t: { status: string }) => finished(t.status);
  const agentRows = new Map<string, { id: string; name: string; batches: number; completed: number; numbers: number; done: number; rounds: number; roundNumbers: number; roundDone: number }>();
  for (const { b, parent } of ordered) {
    const key = (parent ? parent.assigneeId : b.assigneeId) ?? "-";
    const row = agentRows.get(key) ?? { id: key, name: key === "-" ? "Unassigned" : names.get(key) ?? "Agent", batches: 0, completed: 0, numbers: 0, done: 0, rounds: 0, roundNumbers: 0, roundDone: 0 };
    if (parent) { row.rounds++; row.roundNumbers += b.targets.length; row.roundDone += b.targets.filter(doneSt).length; }
    else { row.batches++; if (b.completedAt) row.completed++; row.numbers += b.targets.length; row.done += b.targets.filter(doneSt).length; }
    agentRows.set(key, row);
  }
  const perAgent = [...agentRows.values()].filter((r) => r.batches || r.rounds).sort((a, b) => (a.id === "-" ? 1 : b.id === "-" ? -1 : b.batches - a.batches || a.name.localeCompare(b.name)));
  const totals = perAgent.reduce((t, r) => ({ ...t, batches: t.batches + r.batches, completed: t.completed + r.completed, numbers: t.numbers + r.numbers, done: t.done + r.done, rounds: t.rounds + r.rounds, roundNumbers: t.roundNumbers + r.roundNumbers, roundDone: t.roundDone + r.roundDone }),
    { id: "total", name: "Total", batches: 0, completed: 0, numbers: 0, done: 0, rounds: 0, roundNumbers: 0, roundDone: 0 });

  return (
    <>
      <ListLink href="/calls/campaigns" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" /> Campaigns</ListLink>
      <PageHeader title={c.name} description={`${c.kind === "sales" ? "Sales campaign: sales agents call; an interested caller becomes their own lead." : "CSR campaign: the calling team calls; interested callers go to the sales team by rotation."}${c.description ? ` · ${c.description}` : ""}${c.numbersFrom ? ` · Numbers from: ${c.numbersFrom}` : ""}`} actions={
        <div className="flex gap-2">
          <LinkButton href={`/calls/campaigns/${id}?edit=1`} variant="secondary" scroll={false}>Edit</LinkButton>
          {c.status !== "archived" && <form action={setCampaignStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={c.status === "active" ? "paused" : "active"} /><Button variant="secondary">{c.status === "active" ? "Pause" : "Resume"}</Button></form>}
          <form action={setCampaignStatus}><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={c.status === "archived" ? "active" : "archived"} /><Button variant="secondary" title={c.status === "archived" ? "Back to active campaigns" : "Hide it from the list and agents' dialers; numbers, calls and reports are kept"}>{c.status === "archived" ? "Unarchive" : "Archive"}</Button></form>
          <DeleteCampaign id={id} name={c.name} action={deleteCampaign} />
        </div>
      } />
      <DrillTiles className="mb-6 lg:grid-cols-5 xl:grid-cols-5" tiles={[
        { key: "t", label: "Numbers", tone: "navy", value: total, href: `/calls/campaigns/${id}` },
        { key: "n", label: "Not called yet", tone: "sky", value: count("new"), href: `/calls/campaigns/${id}?status=new` },
        { key: "r", label: c.kind === "sales" ? "To retry" : "Not answered", tone: "amber", value: count("retry"), href: `/calls/campaigns/${id}?status=retry` },
        { key: "c", label: "Callbacks", tone: "violet", value: count("callback"), href: `/calls/campaigns/${id}?status=callback` },
        { key: "d", label: "Done", tone: "green", value: count("done", "dnc"), sub: total ? `${Math.round((count("done", "dnc") / total) * 100)}%` : undefined, href: `/calls/campaigns/${id}?status=done` },
      ]} />
      <Card className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-2 p-4 text-sm">
        <div className="min-w-56 flex-1">
          <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Campaign progress</span><span className="font-medium tabular-nums">{total ? Math.round((worked / total) * 100) : 0}% worked through</span></div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-canvas">
            <span className="bg-emerald-500" style={{ width: `${total ? (worked / total) * 100 : 0}%` }} title="Worked through" />
            <span className="bg-violet-400" style={{ width: `${total ? (count("callback") / total) * 100 : 0}%` }} title="Call backs" />
            {c.kind === "sales" && <span className="bg-amber-400" style={{ width: `${total ? (count("retry") / total) * 100 : 0}%` }} title="To retry" />}
          </div>
        </div>
        <span className="text-xs text-muted"><b className="text-ink">{unassigned.toLocaleString()}</b> not given to anyone yet{unassigned > 0 && <> · <a href={`/api/calls/numbers?campaign=${id}&agent=none`} className="font-medium text-navy-700 hover:underline">Download</a> · <Link href={`/calls/numbers?campaign=${id}&agent=none`} className="font-medium text-navy-700 hover:underline">Move to another campaign…</Link></>}</span>
        <a href={`/api/calls/numbers?campaign=${id}`} className="text-xs font-medium text-navy-700 hover:underline">Download all {total.toLocaleString()} numbers</a>
        <span className="text-xs text-muted"><b className="text-ink">{ordered.filter((o) => !o.parent).length}</b> batches · <b className="text-ink">{new Set(batches.map((b) => b.assigneeId).filter(Boolean)).size}</b> agents</span>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", c.status === "active" ? "bg-emerald-50 text-emerald-700" : c.status === "paused" ? "bg-amber-50 text-amber-700" : "bg-canvas text-muted")}>{c.status === "active" ? "Active" : c.status === "paused" ? "Paused" : c.status === "archived" ? "Archived" : "Done"}</span>
      </Card>

      {perAgent.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-semibold">By agent <span className="font-normal text-muted">· batches and numbers given to each person</span></h2>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead className="bg-canvas text-left text-xs text-muted"><tr>
                <th className="px-4 py-2.5 font-medium">Agent</th><th className="px-3 text-right font-medium">Batches</th><th className="px-3 text-right font-medium">Completed</th><th className="px-3 text-right font-medium">Numbers given</th><th className="px-3 text-right font-medium">Done</th><th className="px-3 text-right font-medium">2nd rounds</th><th className="px-4 font-medium">Progress</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {[...perAgent, totals].map((r, i) => (
                  <tr key={r.id} className={cn(i === perAgent.length && "border-t-2 border-ink/40 bg-canvas/50 font-semibold")}>
                    <td className="px-4 py-2.5 font-medium">{r.name}</td>
                    <td className="px-3 text-right tabular-nums">{r.batches}</td>
                    <td className="px-3 text-right tabular-nums">{r.completed}</td>
                    <td className="px-3 text-right tabular-nums">{r.numbers.toLocaleString()}</td>
                    <td className="px-3 text-right tabular-nums">{r.done.toLocaleString()}</td>
                    <td className="px-3 text-right tabular-nums">{r.rounds ? `${r.rounds} · ${r.roundDone}/${r.roundNumbers}` : <span className="text-muted">—</span>}</td>
                    <td className="px-4"><div className="flex items-center gap-2"><div className="h-2 w-28 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${r.numbers ? (r.done / r.numbers) * 100 : 0}%` }} /></div><span className="text-xs tabular-nums text-muted">{r.numbers ? Math.round((r.done / r.numbers) * 100) : 0}%</span></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      )}
      <div className="mb-2 flex items-baseline justify-between"><h2 className="text-sm font-semibold">Batches <span className="font-normal text-muted">· {ordered.filter((o) => !o.parent).length} batch(es), 2nd rounds shown under their batch</span></h2><span className="flex items-center gap-1 text-xs"><span className="text-muted">Download (Excel):</span>{([["calls", "Calls"], ["numbers", "Numbers"], ["", "Both"]] as const).map(([o, l]) => <a key={l} href={`/api/export/calls?campaign=${id}&all=1${o ? `&only=${o}` : ""}`} download className="rounded-md border border-line px-2 py-0.5 font-medium text-navy-700 hover:bg-canvas">{l}</a>)}</span></div>
      <Card className="mb-6 overflow-x-auto">
        {batches.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted">No batches yet.</p> : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="w-10 px-4 py-2.5"><BulkAll form="bulk-batches" /></th><th className="px-4 py-2.5">Batch</th><th className="px-4 py-2.5">Progress</th><th className="px-4 py-2.5">Agent</th><th className="px-4 py-2.5" /></tr></thead>
            <tbody className="divide-y divide-line">
              {ordered.map(({ b, child, parent }) => {
                // A batch keeps counting the numbers that moved on to its 2nd round (they were called in round 1).
                const own = b.targets.filter(doneSt).length;
                const size = b.targets.length + (child?.targets.length ?? 0);
                const done = own + (child?.targets.length ?? 0);
                return (
                  <tr key={b.id} className={cn(parent && "bg-amber-50/30")}>
                    <td className="px-4 py-2.5">{!parent && <BulkTick form="bulk-batches" id={b.id} label={b.name} />}</td>
                    <td className={cn("px-4 py-2.5 font-medium", parent && "pl-10")}>{parent && <span className="mr-1 text-muted">↳</span>}<Link href={`/calls/batches/${b.id}`} className="hover:underline">{parent ? "2nd round" : b.name}</Link>{parent && <span className="ml-1.5 text-xs font-normal text-muted">not answered · call back · voicemail · switched off · wrong</span>}<span className="block text-xs font-normal text-muted">{format(b.createdAt, "d MMM")}{b.completedAt && <span className="ml-1.5 font-medium text-emerald-700">· Completed by agent {format(b.completedAt, "d MMM, h:mm a")}</span>}{child && <span className="ml-1.5">· {child.targets.length} went to 2nd round</span>}</span></td>
                    <td className="px-4 py-2.5"><div className="flex items-center gap-2"><div className="h-2 w-40 rounded-full bg-canvas"><div className={cn("h-full rounded-full", parent ? "bg-amber-400" : "bg-emerald-500")} style={{ width: `${size ? (done / size) * 100 : 0}%` }} /></div><span className="text-xs tabular-nums text-muted">{done}/{size}</span></div></td>
                    <td className="px-4 py-2.5">
                      <form action={reassignBatch} className="flex gap-2">
                        <input type="hidden" name="batchId" value={b.id} />
                        <select name="agentId" defaultValue={b.assigneeId ?? ""} className="input h-8 w-44 text-xs" aria-label="Agent"><option value="">Unassigned</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                        <button className="rounded px-2 text-xs text-navy-700 hover:bg-canvas">Move</button>
                      </form>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right text-xs">
                      <Link href={`/calls/campaigns/${id}?batch=${b.id}#numbers`} title="Show this batch's numbers in the Numbers list below" className="mr-3 inline-flex items-center rounded-md border border-line px-2 py-0.5 font-medium text-navy-700 hover:bg-canvas">Numbers</Link><Link href={`/calls/batches/${b.id}`} className="mr-3 font-medium text-navy-700 hover:underline">Report</Link>
                      <details className="relative inline-block text-left">
                        <summary className="cursor-pointer list-none font-medium text-navy-700 hover:underline">+ Add numbers</summary>
                        <div className="absolute right-0 z-20 mt-2 w-80 rounded-xl border border-line bg-surface p-4 shadow-xl">
                          <ActionForm action={addNumbersToBatch} className="space-y-2"><input type="hidden" name="batchId" value={b.id} />
                            <label className="block text-xs font-medium">From unassigned ({unassigned} left)<input type="number" name="count" min={0} max={Math.min(5000, unassigned)} placeholder="How many" className="input mt-1 h-9" /></label>
                            <label className="block text-xs font-medium">Or paste new numbers<textarea name="numbers" rows={3} className="input mt-1 font-mono text-xs" placeholder={"03001234567\nAli, 0321-7654321"} /></label>
                            <input type="file" name="file" accept=".csv,.txt,text/csv" className="block w-full text-xs" aria-label="CSV file" />
                            <SubmitButton className="h-9 w-full" pendingText="Adding…">Add to {b.name.length > 18 ? "batch" : b.name}</SubmitButton>
                          </ActionForm>
                        </div>
                      </details>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-3 text-sm font-semibold">Add numbers</h2>
          <ImportNumbers campaignId={id} check={!off.has("calls-numbercheck")} />
          {bestHours.length > 0 && <p className="mt-2 text-xs text-muted">🕑 Best hours for this campaign (most pick up): {bestHours.map((b) => `${b.h % 12 || 12} ${b.h < 12 ? "am" : "pm"} (${b.pct}%)`).join(" · ")}</p>}
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-medium text-muted hover:text-ink">Or paste numbers</summary>
            <ActionForm action={uploadNumbers} className="mt-2 space-y-2">
              <input type="hidden" name="campaignId" value={id} />
              <textarea name="numbers" rows={4} className="input font-mono text-xs" placeholder={"03001234567\nAli Khan, 0321-7654321\n+971 50 123 4567"} aria-label="Numbers" />
              <SubmitButton variant="secondary" pendingText="Adding…">Add numbers</SubmitButton>
            </ActionForm>
          </details>
        </Card>
        <div className="space-y-6">
        <Card className="p-5">
          <h2 className="mb-1 text-sm font-semibold">Make batches</h2>
          <BatchMaker campaignId={id} unassigned={unassigned} people={people} kind={c.kind === "sales" ? "sales" : "csr"} action={createBatches} />
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Outcomes</h2>
          <BarList rows={byOutcome.map((o) => ({ name: outcome(o.outcome)?.label ?? o.outcome ?? "", value: o._count, display: String(o._count) })).sort((a, b) => b.value - a.value)} empty="No calls yet." />
        </Card>
        </div>
      </div>

      <details className="mb-6 rounded-xl border border-line bg-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3 text-sm font-semibold">Campaign settings <span className="text-xs font-normal text-muted">Call order · what agents see{files.length ? " · imported files" : ""}</span></summary>
        <div className="space-y-4 border-t border-line p-4">
      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">Call order</h2>
        <CallOrder campaignId={id} order={c.callOrder} field={c.orderField} desc={c.orderDesc} fields={fields} />
      </Card>
      {fields.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-1 text-sm font-semibold">What agents see</h2>
          <p className="mb-3 text-xs text-muted">Tick the details shown on the agent&apos;s dialer. Unticked ones stay saved with the number; only supervisors see them here.</p>
          <ActionForm action={saveVisibleFields} className="space-y-3">
            <input type="hidden" name="campaignId" value={id} />
            <div className="flex flex-wrap gap-2">
              {fields.map((f) => (
                <label key={f} className="flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy-900/40 has-[:checked]:bg-navy-900/[0.04]">
                  <input type="hidden" name="field" value={f} />
                  <input type="checkbox" name="show" value={f} defaultChecked={!hidden.has(f)} className="accent-navy-900" /> {f}
                </label>
              ))}
            </div>
            <SubmitButton variant="secondary" pendingText="Saving…">Save</SubmitButton>
          </ActionForm>
        </Card>
      )}
      {files.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-1 text-sm font-semibold">Imported files <span className="font-normal text-muted">· Super Admin only</span></h2>
          <p className="mb-2 text-xs text-muted">Exactly as they were uploaded or pasted. Kept in the database, so redeploys don&apos;t remove them.</p>
          <ul className="space-y-1 text-sm">{files.map((f) => <li key={f.id}><a href={`/api/calls/files/${id}/${f.id}`} download className="font-medium text-navy-900 hover:underline">{f.name}</a> <span className="text-xs text-muted">{Math.max(1, Math.round(f.size / 1024))} KB</span></li>)}</ul>
        </Card>
      )}
        </div>
      </details>
      <div id="numbers" className="mb-2 flex scroll-mt-20 flex-wrap items-baseline gap-2">
        <h2 className="text-sm font-semibold">Numbers</h2>
        <span className="text-xs text-muted">{numTotal.toLocaleString()} {numFiltered ? "match" : "in this campaign"}</span>
      </div>
      <form action={`/calls/campaigns/${id}#numbers`} className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2.5">
        {per !== 20 && <input type="hidden" name="per" value={per} />}
        <input name="nq" defaultValue={nq} placeholder="Name or number" className="input h-9 w-48" aria-label="Search numbers" />
        <select name="status" defaultValue={sp.status ?? ""} className="input h-9 w-auto" aria-label="Status"><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select name="agent" defaultValue={sp.agent ?? ""} className="input h-9 w-auto" aria-label="Agent"><option value="">Any agent</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="none">Unassigned</option></select>
        <select name="batch" defaultValue={sp.batch ?? ""} className="input h-9 w-auto max-w-52" aria-label="Batch"><option value="">Any batch</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}<option value="none">Not in a batch</option></select>
        <select name="out" defaultValue={sp.out ?? ""} className="input h-9 w-auto" aria-label="Last outcome"><option value="">Any outcome</option>{OUTCOMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}<option value="none">Not called yet</option></select>
        <select name="round" defaultValue={sp.round ?? ""} className="input h-9 w-auto" aria-label="Round"><option value="">1st &amp; 2nd round</option><option value="1">1st round</option><option value="2">2nd round</option></select>
        <select name="tries" defaultValue={sp.tries ?? ""} className="input h-9 w-auto" aria-label="Tries"><option value="">Any tries</option><option value="0">Not tried</option><option value="1">1 try</option><option value="2">2 tries</option><option value="3">3 or more</option></select>
        <button className="h-9 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800">Filter</button>
        {numFiltered && <Link href={`/calls/campaigns/${id}#numbers`} scroll={false} className="text-xs text-muted underline">Clear</Link>}
      </form>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="w-10 px-4 py-2.5"><BulkAll form="bulk-numbers" /></th><th className="px-4 py-2.5">Number</th><th className="px-4 py-2.5">Agent · given by</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Last outcome</th><th className="px-4 py-2.5">Tries</th><th className="px-4 py-2.5" /></tr></thead>
          <tbody className="divide-y divide-line">
            {targets.map((t) => (
              <tr key={t.id}>
                <td className="px-4 py-2"><BulkTick form="bulk-numbers" id={t.id} label={t.name ?? t.phone} /></td>
                <td className="px-4 py-2"><span className="font-medium">{t.name ?? "—"}</span><span className="block font-mono text-xs text-muted">{fmtPhone(t.phone)}</span></td>
                <td className="px-4 py-2">{t.assigneeId ? names.get(t.assigneeId) ?? "—" : <span className="text-muted">unassigned</span>}{t.givenById && <span className="block text-xs text-muted">by {names.get(t.givenById) ?? givers.get(t.givenById) ?? "—"}{t.givenAt ? ` · ${format(t.givenAt, "d MMM")}` : ""}</span>}</td>
                <td className="px-4 py-2">{STATUS_LABEL[t.status] ?? t.status}{t.round === 2 && <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">2nd round</span>}{t.status === "callback" && t.callbackAt && <span className="block text-xs text-muted">{format(t.callbackAt, "d MMM, h:mm a")}</span>}</td>
                <td className="px-4 py-2">{t.outcome ? <Badge tone={outcome(t.outcome)?.tone === "green" ? "green" : outcome(t.outcome)?.tone === "red" ? "red" : "neutral"}>{outcome(t.outcome)?.label}</Badge> : "—"}{t.lastCalledAt && <span className="block text-xs text-muted">{format(t.lastCalledAt, "d MMM, h:mm a")}</span>}</td>
                <td className="px-4 py-2 tabular-nums">{t.attempts}</td>
                <td className={cn("px-4 py-2 text-right")}>
                  {t.leadId ? <Link href={`/crm/leads/${t.leadId}`} className="text-xs font-medium text-emerald-700 hover:underline">In CRM</Link>
                    : t.outcome === "interested" && <form action={sendTargetToCrm}><input type="hidden" name="targetId" value={t.id} /><button className="text-xs font-medium text-navy-700 hover:underline">Send to CRM</button></form>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <BulkBar form="bulk-batches" action={bulkBatches} noun="batch(es)" people={agents.map((a) => ({ id: a.id, name: a.name }))} ops={[
        { value: "assign", label: "Give to an agent", needsPerson: true },
        { value: "unassign", label: "Unassign (keep the batches)" },
        { value: "duplicate", label: "Duplicate for another agent (same numbers, own results)", needsPerson: true },
        { value: "merge", label: "Merge into one batch…", needsText: "Name of the merged batch" },
        { value: "reset", label: "Call every number again" },
        { value: "complete", label: "Mark completed" },
        { value: "reopen", label: "Open again" },
        { value: "dissolve", label: "Remove batches, numbers back to unassigned", danger: true },
        { value: "delete", label: "Delete batches and their numbers", danger: true },
      ]} />
      <BulkBar form="bulk-numbers" action={bulkTargets} noun="number(s)" people={agents.map((a) => ({ id: a.id, name: a.name }))} ops={[{ value: "assign", label: "Give to an agent", needsPerson: true }, { value: "unassign", label: "Back to unassigned" }, { value: "reset", label: "Call again (reset)" }, { value: "dnc", label: "Do not call", danger: true }, { value: "delete", label: "Delete", danger: true }]} />
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>{numTotal ? `${((page - 1) * per + 1).toLocaleString()}–${Math.min(numTotal, page * per).toLocaleString()} of ${numTotal.toLocaleString()}` : "No numbers"}</span>
        <span className="ml-2">Show</span>
        {[20, 50, 100, 500].map((n) => <Link key={n} href={pageHref(1, n)} scroll={false} className={cn("rounded-md px-2 py-1", per === n ? "bg-navy-900 font-medium text-white" : "border border-line hover:bg-canvas")}>{n}</Link>)}
        {pages > 1 && <span className="ml-auto flex items-center gap-1">
          {page > 1 ? <Link href={pageHref(page - 1)} scroll={false} className="rounded-md border border-line px-2.5 py-1 hover:bg-canvas">← Previous</Link> : <span className="rounded-md border border-line px-2.5 py-1 opacity-40">← Previous</span>}
          <span className="px-2 tabular-nums">Page {page} of {pages}</span>
          {page < pages ? <Link href={pageHref(page + 1)} scroll={false} className="rounded-md border border-line px-2.5 py-1 hover:bg-canvas">Next →</Link> : <span className="rounded-md border border-line px-2.5 py-1 opacity-40">Next →</span>}
        </span>}
      </div>
      <p className="mt-2 text-xs text-muted">Outcomes: {OUTCOMES.map((o) => o.label).join(", ")}.</p>

      {sp.edit && <Drawer title={`Edit ${c.name}`} closeHref={`/calls/campaigns/${id}`} width="max-w-xl"><CampaignForm c={c} groups={await db.callCampaignGroup.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } })} /></Drawer>}
    </>
  );
}

import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { format } from "date-fns";
import { ArrowLeft, Download, ListChecks, MessageCircle, Plus } from "lucide-react";
import { requirePermission } from "@/lib/permissions";
import { isCallSupervisor, outcome } from "@/lib/calls";
import { batchReport, batchReportText, rootBatch, type RoundStats } from "@/lib/call-batch-report";
import { fmtPhone } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { Badge, Card, PageHeader } from "@/components/ui";
import { BarList } from "@/components/charts";
import { CopyLink } from "@/components/copy-link";
import { CopyReport } from "@/components/reports/copy-report";
import { SnapHeader } from "@/components/reports/snap-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { addNumbersToBatch, numbersAction } from "../../actions";
import { BulkAll, BulkBar, BulkTick } from "@/components/calls/bulk-bar";

export const metadata = { title: "Batch report" };
const tone = (o?: string | null) => { const t = outcome(o)?.tone; return t === "green" ? "green" : t === "red" ? "red" : t === "amber" ? "amber" : t === "blue" ? "navy" : "neutral"; };

/** One batch from start to finish: 1st round, 2nd round, where every number ended up; copy for WhatsApp or Excel. */
export default async function BatchReportPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("calls");
  const { id } = await params;
  const root = await rootBatch(id);
  if (!root) notFound();
  if (root.id !== id) redirect(`/calls/batches/${root.id}`);
  const sup = isCallSupervisor(user);
  if (!sup && root.assigneeId !== user.id) redirect("/no-access");
  const r = (await batchReport(root.id))!;
  const text = batchReportText(r);
  const [batchPeople, batchChoices] = sup ? await Promise.all([
    (await import("@/lib/db")).db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    (await import("@/lib/db")).db.callBatch.findMany({ where: { campaignId: root.campaignId, id: { not: root.id } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
  ]) : [[], []];
  const unassigned = sup ? await (await import("@/lib/db")).db.callTarget.count({ where: { campaignId: root.campaignId, assigneeId: null, status: { in: ["new", "retry"] } } }) : 0;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  // Per number: result in each round (latest call of that round) and overall.
  const cut = r.second ? +r.second.createdAt : Infinity;
  const res = (tid: string, n: 1 | 2) => { const ls = r.logs.filter((l) => l.targetId === tid && (n === 1 ? +l.startedAt < cut : +l.startedAt >= cut)); return ls.at(-1)?.outcome ?? null; };
  const rows = [...r.targets].sort((a, b) => a.round - b.round || +(b.lastCalledAt ?? 0) - +(a.lastCalledAt ?? 0));
  const status = r.done ? ["Finished", "bg-emerald-100 text-emerald-800"] : r.second ? ["2nd round in progress", "bg-amber-100 text-amber-800"] : r.batch.completedAt ? ["Round 1 completed", "bg-sky-100 text-sky-800"] : ["Round 1 in progress", "bg-amber-100 text-amber-800"];

  const Round = ({ title, s, done }: { title: string; s: RoundStats; done: Date | null }) => (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{title}</h2><span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", done ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{done ? `Completed ${format(done, "d MMM, h:mm a")}` : "In progress"}</span></div>
      <dl className="mb-4 grid grid-cols-4 gap-2">
        {([["Numbers", s.numbers], ["Called", s.called], ["Calls", s.calls], ["Talk", `${s.talkMin}m`]] as const).map(([k, v]) => <div key={k} className="rounded-lg bg-canvas px-3 py-2"><dt className="text-[11px] uppercase tracking-wide text-muted">{k}</dt><dd className="text-lg font-semibold tabular-nums">{v}</dd></div>)}
      </dl>
      <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Called</span><span className="tabular-nums">{pct(s.called, s.numbers)}%</span></div>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct(s.called, s.numbers)}%` }} /></div>
      <BarList rows={s.outcomes.map((o) => ({ name: o.label, value: o.n, display: String(o.n), sub: `${pct(o.n, s.called)}%` }))} empty="No calls yet." />
      {s.first && <p className="mt-3 text-xs text-muted">First call {format(s.first, "d MMM, h:mm a")} · last {format(s.last!, "d MMM, h:mm a")}</p>}
    </Card>
  );

  return (
    <>
      <Link href={sup ? `/calls/campaigns/${root.campaignId}` : "/calls"} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" /> {sup ? r.campaign?.name ?? "Campaign" : "Dialer"}</Link>
      <PageHeader eyebrow="Batch report" title={r.batch.name} description={`${r.agent?.name ?? "Unassigned"} · ${r.campaign?.name ?? ""} · given ${format(r.batch.createdAt, "d MMM yyyy")}${r.giver ? ` by ${r.giver}` : ""}`}
        actions={<>
          <CopyReport target="report-snap" text={text} fileName={`Batch report ${r.batch.name}`} />
          <CopyLink url={text} label="Copy text" />
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"><MessageCircle className="size-4" /> WhatsApp</a>
          {sup && <Link href={`/calls/numbers?batch=${root.id}`} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><ListChecks className="size-4" /> Manage numbers</Link>}
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2 text-sm"><Download className="size-4 text-muted" />{([["calls", "Calls"], ["numbers", "Numbers"], ["", "Both"]] as const).map(([o, l]) => <a key={l} href={`/api/export/calls?batch=${root.id}&all=1${o ? `&only=${o}` : ""}`} download className="rounded px-2 py-1.5 hover:bg-canvas">{l}</a>)}</span>
        </>} />

      {sup && (
        <details className="card mb-5 rounded-xl border border-line bg-surface">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold"><Plus className="size-4" /> Add more numbers to this batch</summary>
          <ActionForm action={addNumbersToBatch} className="grid grid-cols-1 gap-4 border-t border-line px-5 py-4 md:grid-cols-2">
            <input type="hidden" name="batchId" value={root.id} />
            <label className="block text-sm"><span className="mb-1 block font-medium">From the campaign&apos;s unassigned numbers</span>
              <input type="number" name="count" min={0} max={Math.min(5000, unassigned)} placeholder={`How many (up to ${unassigned})`} className="input" />
              <span className="mt-1 block text-xs text-muted">{unassigned} unassigned number(s) left in {r.campaign?.name}.</span></label>
            <div className="text-sm"><span className="mb-1 block font-medium">Or new numbers</span>
              <textarea name="numbers" rows={3} className="input font-mono text-xs" placeholder={"03001234567\nAli Khan, 0321-7654321"} aria-label="New numbers" />
              <input type="file" name="file" accept=".csv,.txt,text/csv" className="mt-2 block w-full text-xs" aria-label="CSV file" /></div>
            <div className="md:col-span-2 flex items-center justify-between gap-3"><p className="text-xs text-muted">They go to {r.agent?.name ?? "the batch's agent"} in this batch{r.batch.completedAt ? "; the batch opens again" : ""}. Duplicates and do-not-call numbers are skipped.</p><SubmitButton pendingText="Adding…">Add to batch</SubmitButton></div>
          </ActionForm>
        </details>
      )}

      <div id="report-snap">
        <SnapHeader title={`Batch report · ${r.batch.name}`} sub={`${r.agent?.name ?? ""} · ${r.campaign?.name ?? ""}`} />
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="col-span-2 rounded-2xl bg-navy-950 p-5 text-white lg:col-span-1">
            <p className="text-xs uppercase tracking-[0.14em] text-white/60">Numbers</p>
            <p className="font-display text-5xl font-semibold tabular-nums">{r.total.numbers}</p>
            <span className={cn("mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold", status[1])}>{status[0]}</span>
          </div>
          {([
            ["Interested", r.total.interested, `${pct(r.total.interested, r.total.numbers)}% of numbers`, "text-emerald-700"],
            ["Sent to CRM", r.total.leads, "leads made", "text-sky-700"],
            ["Never reached", r.total.notReached, `${pct(r.total.notReached, r.total.numbers)}% after all rounds`, r.total.notReached ? "text-amber-700" : "text-muted"],
            ["Calls made", r.total.calls, `${r.total.talkMin} min talk`, ""],
          ] as const).map(([l, v, sub, t]) => <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-3xl font-semibold tabular-nums", t)}>{v}</p><p className="text-xs text-muted">{sub}</p></Card>)}
        </div>
        <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Round title="1st round" s={r.first} done={r.batch.completedAt} />
          {r.secondStats && r.second ? <Round title="2nd round" s={r.secondStats} done={r.second.completedAt} /> : (
            <Card className="flex flex-col items-center justify-center p-8 text-center text-sm text-muted">
              <p className="font-medium text-ink">2nd round</p>
              <p className="mt-1 max-w-sm">{r.batch.completedAt ? "Nothing needed a 2nd round: every number was reached." : "Starts when the agent marks the 1st round completed: not answered, call back, voicemail, switched off and wrong numbers come back to them as a 2nd-round batch."}</p>
            </Card>
          )}
        </div>
      </div>

      <Card className="overflow-x-auto">
        <div className="border-b border-line px-4 py-3"><h2 className="text-sm font-semibold">Every number ({rows.length})</h2></div>
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr>{sup && <th className="w-10 px-4 py-2.5"><BulkAll form="bulk-batch-num" /></th>}<th className="px-4 py-2.5">Number</th><th className="px-4 py-2.5">1st round</th><th className="px-4 py-2.5">2nd round</th><th className="px-4 py-2.5">Tries</th><th className="px-4 py-2.5">Last call</th><th className="px-4 py-2.5">Remarks</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((t) => {
              const a = res(t.id, 1), b = t.round === 2 ? res(t.id, 2) : null;
              return (
                <tr key={t.id} className="align-top hover:bg-canvas/40">
                  {sup && <td className="px-4 py-2"><BulkTick form="bulk-batch-num" id={t.id} label={t.name ?? t.phone} /></td>}
                  <td className="px-4 py-2"><span className="font-medium">{t.name ?? "—"}</span><span className="block font-mono text-xs text-muted">{fmtPhone(t.phone)}</span>{t.leadId && <Link href={`/crm/leads/${t.leadId}`} className="text-xs font-medium text-emerald-700 hover:underline">In CRM</Link>}</td>
                  <td className="px-4 py-2">{a ? <Badge tone={tone(a)}>{outcome(a)?.label ?? a}</Badge> : <span className="text-xs text-muted">Not called</span>}</td>
                  <td className="px-4 py-2">{t.round === 2 ? (b ? <Badge tone={tone(b)}>{outcome(b)?.label ?? b}</Badge> : <span className="text-xs text-amber-700">Waiting</span>) : <span className="text-muted/50">·</span>}</td>
                  <td className="px-4 py-2 tabular-nums">{r.logs.filter((l) => l.targetId === t.id).length}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-xs text-muted">{t.lastCalledAt ? format(t.lastCalledAt, "d MMM, h:mm a") : "—"}</td>
                  <td className="max-w-xs px-4 py-2 text-xs text-muted"><span className="line-clamp-2 whitespace-pre-line">{t.notes ?? ""}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      {sup && <p className="mt-2 text-xs text-muted">Tick numbers (Shift-click for a range) to move, give, reset or remove them. More tools: <Link href={`/calls/numbers?batch=${root.id}`} className="font-medium text-navy-700 hover:underline">Manage numbers</Link>.</p>}
      {sup && <BulkBar form="bulk-batch-num" action={numbersAction} noun="number(s)" people={batchPeople} ops={[
        { value: "assign", label: "Give to an agent", needsPerson: true },
        { value: "unassign", label: "Back to unassigned" },
        { value: "new_batch", label: "Make a new batch (named)…", needsText: "New batch name", optionalPerson: "Unassigned (or give to…)" },
    { value: "fresh", label: "Fresh start for another agent (hide old feedback)…", needsText: "New batch name", optionalPerson: "Unassigned (or give to…)" },
        { value: "move_batch", label: "Move to a batch", choices: batchChoices, choiceLabel: "Choose batch…" },
        { value: "reset", label: "Call again (reset)" },
        { value: "dnc", label: "Do not call", danger: true },
        { value: "delete", label: "Remove", danger: true },
      ]} />}
    </>
  );
}

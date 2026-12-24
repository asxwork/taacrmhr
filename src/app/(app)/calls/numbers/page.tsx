import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { dialerOutcomes, isCallSupervisor, outcome } from "@/lib/calls";
import { FILTER_KEYS, countryOf, numbersWhere, pickFilters } from "@/lib/call-numbers";
import { fmtPhone } from "@/lib/crm-shared";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { BulkAll, BulkBar, BulkTick } from "@/components/calls/bulk-bar";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { numbersAction } from "../actions";

export const metadata = { title: "Numbers · Calls" };
const STATUS: Record<string, string> = { new: "Not called yet", retry: "Not answered (retry)", callback: "Call back", done: "Done", dnc: "Do not call" };

/** Calls → Manage → Numbers: find numbers across campaigns; download, move to a batch / campaign / agent, or remove. */
export default async function NumbersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requirePermission("calls");
  if (!user.isSuperAdmin && !isCallSupervisor(user)) redirect("/calls");
  const sp = await searchParams;
  const f = pickFilters(sp);
  const where = numbersWhere(f);
  const [campaigns, batches, agents, outcomes, total, rows] = await Promise.all([
    db.callCampaign.findMany({ where: { status: { not: "archived" } }, orderBy: { createdAt: "desc" }, select: { id: true, name: true } }),
    db.callBatch.findMany({ where: f.campaign ? { campaignId: f.campaign } : {}, orderBy: { createdAt: "asc" }, select: { id: true, name: true, campaignId: true, parentId: true } }),
    // Agents: anyone who has numbers or has made calls.
    Promise.all([db.callTarget.groupBy({ by: ["assigneeId"] }), db.callLog.groupBy({ by: ["agentId"] })]).then(([t, l]) => db.user.findMany({ where: { active: true, id: { in: [...t.map((x) => x.assigneeId), ...l.map((x) => x.agentId)].filter((x): x is string => !!x) } }, orderBy: { name: "asc" }, select: { id: true, name: true } })),
    dialerOutcomes({ withHidden: true }),
    db.callTarget.count({ where }),
    db.callTarget.findMany({ where, orderBy: [{ lastCalledAt: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }], take: 200, select: { id: true, name: true, phone: true, status: true, outcome: true, attempts: true, lastCalledAt: true, round: true, assigneeId: true, campaign: { select: { name: true } }, batch: { select: { name: true } } } }),
  ]);
  const names = new Map(agents.map((a) => [a.id, a.name]));
  // Earlier rounds with other agents (fresh starts): shown to supervisors under the current result.
  const pasts = rows.length ? await db.callTargetPast.findMany({ where: { targetId: { in: rows.map((r) => r.id) } }, orderBy: { endedAt: "asc" } }) : [];
  const pastNames = new Map((await db.user.findMany({ where: { id: { in: [...new Set(pasts.map((p) => p.agentId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  // Numbers by country code (of what's filtered, ignoring the country filter itself), for the quick chips.
  const { pfx: _pfx, ...noPfx } = f; void _pfx;
  const countries = Object.keys(noPfx).length || sp.show === "all" ? [...(await db.callTarget.findMany({ where: numbersWhere(noPfx), select: { phoneKey: true }, take: 100_000 })).reduce((m, t) => { const c = countryOf(t.phoneKey); const k = `${c.code}|${c.name}`; m.set(k, (m.get(k) ?? 0) + 1); return m; }, new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 12) : [];
  const withPfx = (code: string | null) => { const q = new URLSearchParams(Object.entries(noPfx) as [string, string][]); if (code) q.set("pfx", `+${code}`); if (!Object.keys(noPfx).length && sp.show === "all" && !code) q.set("show", "all"); return `/calls/numbers?${q}`; };
  const campName = new Map(campaigns.map((c) => [c.id, c.name]));
  // "Every number" (?show=all): list and download all campaigns; changes still need a filter, so nothing is moved by mistake.
  const showAll = sp.show === "all" && !Object.keys(f).length;
  const filtered = Object.keys(f).length > 0 || showAll;
  const qs = new URLSearchParams(Object.entries(f) as [string, string][]).toString();
  const batchChoices = batches.map((b) => ({ id: b.id, name: `${b.name}${f.campaign ? "" : ` · ${campName.get(b.campaignId) ?? ""}`}` }));
  const ops = [
    { value: "move_batch", label: "Move to a batch", choices: batchChoices, choiceLabel: "Choose batch…" },
    { value: "move_campaign", label: "Move to a campaign", choices: campaigns, choiceLabel: "Choose campaign…" },
    { value: "assign", label: "Give to an agent", needsPerson: true },
    { value: "unassign", label: "Back to unassigned" },
    { value: "new_batch", label: "Make a new batch (named)…", needsText: "New batch name", optionalPerson: "Unassigned (or give to…)" },
    { value: "fresh", label: "Fresh start for another agent (hide old feedback)…", needsText: "New batch name", optionalPerson: "Unassigned (or give to…)" },
    { value: "reset", label: "Call again (reset)" },
    { value: "dnc", label: "Do not call", danger: true },
    { value: "delete", label: "Remove", danger: true },
  ];
  const sel = (name: string, value: string | undefined, opts: { id: string; name: string }[], all: string) => (
    <select name={name} defaultValue={value ?? ""} className="input h-9 w-auto max-w-56" aria-label={all}><option value="">{all}</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
  );
  return (
    <>
      <PageHeader title="Numbers" description="Find numbers in any campaign, then download them, move them to another batch, campaign or agent, call them again, or remove them."
        actions={filtered && total > 0 ? <a href={`/api/calls/numbers?${showAll ? "" : qs}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><Download className="size-4" /> Download {total.toLocaleString()} (Excel)</a> : undefined} />
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        <span className="text-muted">Quick:</span>
        <Link href="/calls/numbers?show=all" className="rounded-full border border-line bg-surface px-3 py-1 hover:border-navy-900/40">Every number (all campaigns)</Link>
        <Link href="/calls/numbers?agent=none" className="rounded-full border border-line bg-surface px-3 py-1 hover:border-navy-900/40">Unassigned (all campaigns)</Link>
        {f.campaign && <Link href={`/calls/numbers?campaign=${f.campaign}&agent=none`} className="rounded-full border border-line bg-surface px-3 py-1 hover:border-navy-900/40">Unassigned in this campaign</Link>}
      </div>
      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        {sel("campaign", f.campaign, campaigns, "All campaigns")}
        {sel("batch", f.batch, batches.filter((b) => !b.parentId && !b.name.startsWith("2nd round")).map((b) => ({ id: b.id, name: `${b.name} (with 2nd round)` })), "All batches")}
        {sel("agent", f.agent, [{ id: "none", name: "Unassigned" }, ...agents], "All agents")}
        {sel("status", f.status, Object.entries(STATUS).map(([id, name]) => ({ id, name })), "Any status")}
        {sel("outcome", f.outcome, [{ id: "none", name: "Never called" }, ...outcomes.map((o) => ({ id: o.value, name: o.label }))], "Any last result")}
        {sel("round", f.round, [{ id: "1", name: "1st round" }, { id: "2", name: "2nd round" }], "Both rounds")}
        <input name="q" defaultValue={f.q ?? ""} placeholder="Name, number or remark" className="input h-9 w-52" aria-label="Search" />
        <input name="pfx" defaultValue={f.pfx ?? ""} placeholder="Code / starts with: +44, +4420, 0300, -+92" className="input h-9 w-72" aria-label="Country code or starting digits" title="Comma for several (+44, +971). A minus in front leaves them out (-+92 = everyone except Pakistan)." />
      </AutoFilterForm>
      {countries.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">By country:</span>
          {f.pfx && <Link href={withPfx(null)} className="rounded-full border border-line bg-surface px-2.5 py-1 hover:border-navy-900/40">All countries ✕</Link>}
          {countries.map(([k, n]) => { const [code, name] = k.split("|"); return <Link key={k} href={withPfx(code!)} className={`rounded-full border px-2.5 py-1 ${f.pfx === `+${code}` ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:border-navy-900/40"}`}>+{code} {name} <b className="tabular-nums">{n.toLocaleString()}</b></Link>; })}
        </div>
      )}

      {filtered && !showAll && total > 0 && (
        <Card className="mb-4 p-4">
          <ActionForm action={numbersAction} review={false} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="all" value="1" />
            {FILTER_KEYS.map((k) => f[k] && <input key={k} type="hidden" name={`f_${k}`} value={f[k]} />)}
            <span className="text-sm">All <b>{total.toLocaleString()}</b> matching numbers:</span>
            <AllOps ops={ops} agents={agents} />
            <input name="batchName" placeholder="New batch name (for “Make a new batch”)" className="input h-9 w-64" aria-label="New batch name" />
            <label className="flex items-center gap-1.5 text-xs text-muted">To remove or DNC all {total.toLocaleString()}, type DELETE <input name="sure" autoComplete="off" className="input h-8 w-24" /></label>
            <SubmitButton variant="secondary">Apply to all {total.toLocaleString()}</SubmitButton>
          </ActionForm>
          <p className="mt-2 text-xs text-muted">Or tick some numbers below for just those. Moving to a campaign makes them unassigned and ready to call there; numbers already in that campaign stay where they are.</p>
        </Card>
      )}

      {!filtered ? <Card><EmptyState title="Pick a campaign, batch, agent or result" description="Set a filter above to see and work with those numbers." /></Card> : total === 0 ? <Card><EmptyState title="No numbers match" description="Change the filters." /></Card> : (
        <>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="w-10 px-4 py-2.5"><BulkAll form="bulk-num" /></th><th className="px-4 py-2.5">Number</th><th className="px-4 py-2.5">Campaign · batch</th><th className="px-4 py-2.5">Agent</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Last result</th><th className="px-4 py-2.5 text-right">Tries</th></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2"><BulkTick form="bulk-num" id={t.id} label={t.name ?? t.phone} /></td>
                    <td className="px-4 py-2"><span className="font-medium">{t.name ?? "—"}</span><span className="block font-mono text-xs text-muted">{fmtPhone(t.phone)}</span></td>
                    <td className="px-4 py-2">{t.campaign.name}<span className="block text-xs text-muted">{t.batch?.name ?? "No batch"}{t.round === 2 ? " · 2nd round" : ""}</span></td>
                    <td className="px-4 py-2">{t.assigneeId ? names.get(t.assigneeId) ?? "—" : <span className="text-muted">Unassigned</span>}</td>
                    <td className="px-4 py-2">{STATUS[t.status] ?? t.status}</td>
                    <td className="px-4 py-2">{t.outcome ? <Badge tone={outcome(t.outcome)?.reached ? "green" : "neutral"}>{outcome(t.outcome)?.label ?? t.outcome}</Badge> : <span className="text-muted">—</span>}{t.lastCalledAt && <span className="block text-xs text-muted">{format(t.lastCalledAt, "d MMM, h:mm a")}</span>}
                      {pasts.filter((p) => p.targetId === t.id).map((p) => <span key={p.id} className="mt-0.5 block text-[11px] text-amber-800" title={p.notes ?? ""}>Earlier: {p.agentId ? pastNames.get(p.agentId) ?? "agent" : "unassigned"} — {p.outcome ? outcome(p.outcome)?.label ?? p.outcome : "not reached"}{p.attempts ? ` (${p.attempts} tries)` : ""}{p.notes ? ` · “${p.notes.slice(0, 40)}${p.notes.length > 40 ? "…" : ""}”` : ""}</span>)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{t.attempts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="mt-2 text-xs text-muted">Showing {Math.min(200, total).toLocaleString()} of {total.toLocaleString()}. Download or “Apply to all” covers every matching number.</p>
          {showAll && <p className="mt-1 text-xs text-muted">To move or change many at once, pick a campaign, agent or result above first (e.g. “Unassigned”).</p>}
          <BulkBar form="bulk-num" action={numbersAction} noun="number(s)" people={agents} ops={ops} />
        </>
      )}
    </>
  );
}

/** The action picker for "all matching" (a plain select pair; the value list follows the action). */
function AllOps({ ops, agents }: { ops: { value: string; label: string; choices?: { id: string; name: string }[]; needsPerson?: boolean }[]; agents: { id: string; name: string }[] }) {
  return (
    <>
      <select name="op" required className="input h-9 w-48" aria-label="Action" defaultValue="">
        <option value="">Choose action…</option>
        {ops.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <select name="value" className="input h-9 w-60" aria-label="Where to / who" defaultValue="">
        <option value="">Batch / campaign / agent (if needed)…</option>
        {ops.filter((o) => o.choices).map((o) => <optgroup key={o.value} label={o.label}>{o.choices!.map((c) => <option key={`${o.value}-${c.id}`} value={c.id}>{c.name}</option>)}</optgroup>)}
        <optgroup label="Give to an agent (or the new batch's agent)">{agents.map((a) => <option key={`a-${a.id}`} value={a.id}>{a.name}</option>)}</optgroup>
      </select>
    </>
  );
}

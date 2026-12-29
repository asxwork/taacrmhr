import { isCallSupervisor, mergeSecondRoundCampaigns } from "@/lib/calls";
import { memo } from "@/lib/memo";
import { cn } from "@/lib/utils";
import { redirect } from "next/navigation";
import Link from "@/components/link";
import { format } from "date-fns";
import { Plus } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { Badge, Card, Drawer, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { BulkAll, BulkBar, BulkTick } from "@/components/calls/bulk-bar";
import { CampaignForm } from "@/components/calls/campaign-form";
import { CampaignRows } from "@/components/calls/campaign-rows";

import { createDemoCampaign, bulkCampaigns, saveCampaignGroup, deleteCampaignGroup } from "../actions";
import { loadOutcomeSettings, outcome } from "@/lib/calls";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";

export const metadata = { title: "Campaigns" };
const TONE = { active: "green", paused: "amber", done: "neutral", archived: "neutral" } as const;

/** Calls → Campaigns: each campaign is a list of numbers with a script and WhatsApp message, split into batches. */
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ new?: string; show?: string; q?: string; group?: string; kind?: string; by?: string; from?: string; to?: string; groups?: string; editGroup?: string; tag?: string }> }) {
  // Supervisors only: CSR agents work their own queue and never manage campaigns, batches or the team.
  if (!isCallSupervisor(await requirePermission("calls"))) redirect("/no-access");
  const sp = await searchParams;
  // Old "… — 2nd round" campaigns are folded into their original campaign (checked every 10 minutes).
  await memo("mergeRound2Campaigns", 600_000, () => mergeSecondRoundCampaigns().catch(() => 0));
  const everything = await db.callCampaign.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], include: { _count: { select: { targets: true, batches: true } } } });
  const groupList = await db.callCampaignGroup.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  await loadOutcomeSettings();
  const [logStats, leadStats, batchRows, batchCounts] = await Promise.all([
    db.callLog.groupBy({ by: ["campaignId", "outcome"], _count: true }),
    db.callTarget.groupBy({ by: ["campaignId"], where: { leadId: { not: null } }, _count: true }),
    db.callBatch.findMany({ select: { id: true, name: true, campaignId: true, assigneeId: true, parentId: true, completedAt: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.callTarget.groupBy({ by: ["batchId", "status"], where: { batchId: { not: null } }, _count: true }),
  ]);
  const [counts, assignees, lastCalls] = await Promise.all([
    db.callTarget.groupBy({ by: ["campaignId", "status"], _count: true }),
    db.callBatch.findMany({ where: { assigneeId: { not: null } }, select: { campaignId: true, assigneeId: true }, distinct: ["campaignId", "assigneeId"] }),
    db.callLog.groupBy({ by: ["campaignId"], _max: { startedAt: true } }),
  ]);
  // Archived campaigns stay out of everything here except their own tab.
  const archived = everything.filter((c) => c.status === "archived");
  const all = everything.filter((c) => c.status !== "archived");
  const people = new Map((await db.user.findMany({ where: { id: { in: [...new Set(assignees.map((a) => a.assigneeId!))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const n = (id: string, ...st: string[]) => counts.filter((c) => c.campaignId === id && st.includes(c.status)).reduce((s, c) => s + c._count, 0);
  const show = ["active", "paused", "done", "archived"].includes(sp.show ?? "") ? sp.show! : "all";
  const q = (sp.q ?? "").trim().toLowerCase();
  const tagsOf = (t: string | null) => (t ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const allTags = [...new Map(all.flatMap((c) => tagsOf(c.tags)).map((t) => [t.toLowerCase(), t])).values()].sort((a, b) => a.localeCompare(b));
  const creators = new Map((await db.user.findMany({ where: { id: { in: [...new Set(everything.map((c) => c.createdById).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const fromD = sp.from ? new Date(`${sp.from}T00:00:00`) : null, toD = sp.to ? new Date(`${sp.to}T23:59:59`) : null;
  const campaigns = (show === "archived" ? archived : all).filter((c) => (show === "all" || c.status === show) && (!q || `${c.name} ${c.description ?? ""} ${c.numbersFrom ?? ""} ${c.tags ?? ""}`.toLowerCase().includes(q))
    && (!sp.group || (sp.group === "none" ? !c.groupId : c.groupId === sp.group)) && (!sp.kind || c.kind === sp.kind) && (!sp.by || c.createdById === sp.by)
    && (!sp.tag || tagsOf(c.tags).some((t) => t.toLowerCase() === sp.tag!.toLowerCase()))
    && (!fromD || c.createdAt >= fromD) && (!toD || c.createdAt <= toD));
  // Per campaign: calls made, reached, interested and leads made (all time), for the group summaries.
  const stat = (ids: string[]) => {
    const set = new Set(ids);
    const logs = logStats.filter((l) => l.campaignId && set.has(l.campaignId));
    return {
      numbers: everything.filter((c) => set.has(c.id)).reduce((a, c) => a + c._count.targets, 0),
      left: counts.filter((c) => set.has(c.campaignId) && ["new", "retry", "callback"].includes(c.status)).reduce((a, c) => a + c._count, 0),
      calls: logs.reduce((a, l) => a + l._count, 0),
      reached: logs.filter((l) => outcome(l.outcome)?.reached).reduce((a, l) => a + l._count, 0),
      interested: logs.filter((l) => l.outcome === "interested").reduce((a, l) => a + l._count, 0),
      leads: leadStats.filter((l) => set.has(l.campaignId)).reduce((a, l) => a + l._count, 0),
    };
  };
  const bn = (id: string, ...st: string[]) => batchCounts.filter((c) => c.batchId === id && st.includes(c.status)).reduce((s, c) => s + c._count, 0);
  const batchesOf = (cid: string) => batchRows.filter((b) => b.campaignId === cid).map((b) => {
    const total = bn(b.id, "new", "retry", "callback", "done", "dnc"), left = bn(b.id, "new", "retry", "callback");
    return { ...b, total, left, pct: total ? Math.round(((total - left) / total) * 100) : 0 };
  }).filter((b) => b.total > 0);
  const assigneeNames = new Map((await db.user.findMany({ where: { id: { in: [...new Set(batchRows.map((b) => b.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const groupOf = new Map(groupList.map((g) => [g.id, g]));
  // Sections: one per group (in group order), then campaigns with no group.
  const sections = [...groupList.map((g) => ({ g, rows: campaigns.filter((c) => c.groupId === g.id) })), { g: null, rows: campaigns.filter((c) => !c.groupId || !groupOf.has(c.groupId)) }].filter((x) => x.rows.length);
  const filterHref = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const cur: Record<string, string | undefined> = { show: show === "all" ? undefined : show, q: sp.q, tag: sp.tag, group: sp.group, kind: sp.kind, by: sp.by, from: sp.from, to: sp.to, ...patch };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    const qs = p.toString(); return `/calls/campaigns${qs ? `?${qs}` : ""}`;
  };
  const editing = sp.editGroup ? groupList.find((g) => g.id === sp.editGroup) : null;
  const COLORS = ["#2F6FEB", "#8B5CF6", "#16A34A", "#D97706", "#E11D48", "#0EA5E9", "#64748B", "#C9A24B"];
  const liveIds = new Set(all.map((c) => c.id));
  const live = counts.filter((c) => liveIds.has(c.campaignId));
  const total = live.reduce((a, c) => a + c._count, 0), left = live.filter((c) => ["new", "retry", "callback"].includes(c.status)).reduce((a, c) => a + c._count, 0);
  const tab = (k: string) => filterHref({ show: k === "all" ? undefined : k });

  return (
    <>
      <PageHeader title="Campaigns & batches" description="1. New campaign  2. Open it and add numbers (paste, or a CSV like the sample)  3. Make batches: tick the agents, and their numbers appear on their dialer."
        actions={<><form action={createDemoCampaign}><button className="inline-flex h-10 items-center rounded-lg border border-dashed border-line px-3 text-sm text-muted hover:bg-canvas hover:text-ink" title="30 fake numbers (0300-0000xxx) to practise with">Create demo campaign</button></form><a href={`/api/calls/sample`} download className="inline-flex h-10 items-center rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas">Sample CSV</a><LinkButton href="/calls/campaigns?groups=1" variant="secondary" scroll={false}>Groups</LinkButton><LinkButton href="/calls/campaigns?new=1" scroll={false}><Plus className="size-4" /> New campaign</LinkButton></>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ["Active campaigns", all.filter((c) => c.status === "active").length, `${all.length} in all`, "text-emerald-700"],
          ["Numbers", total.toLocaleString(), `${all.reduce((a, c) => a + c._count.batches, 0)} batches`, ""],
          ["Left to call", left.toLocaleString(), "not called · retry · call back", left ? "text-amber-700" : "text-muted"],
          ["Done", `${total ? Math.round(((total - left) / total) * 100) : 0}%`, `${(total - left).toLocaleString()} numbers finished`, "text-sky-700"],
        ] as const).map(([l, v, sub, t]) => <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", t)}>{v}</p><p className="text-xs text-muted">{sub}</p></Card>)}
      </div>
      {groupList.length > 0 && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {groupList.map((g) => {
            const ids = all.filter((c) => c.groupId === g.id).map((c) => c.id);
            const st = stat(ids), done = st.numbers ? Math.round(((st.numbers - st.left) / st.numbers) * 100) : 0;
            return (
              <Link key={g.id} href={filterHref({ group: sp.group === g.id ? undefined : g.id })} className={cn("rounded-xl border bg-surface p-4 transition hover:shadow-sm", sp.group === g.id ? "border-navy-900 ring-2 ring-navy-900/15" : "border-line")}>
                <div className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: g.color }} /><p className="min-w-0 flex-1 truncate font-semibold">{g.name}</p><span className="text-xs text-muted">{ids.length} campaign{ids.length === 1 ? "" : "s"}</span></div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full" style={{ width: `${done}%`, background: g.color }} /></div>
                <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[11px] text-muted">
                  {([["Numbers", st.numbers], ["Called", st.calls], ["Reached", st.reached], ["Leads", st.leads + 0 || st.interested]] as const).map(([l, v]) => <div key={l}><p className="text-sm font-semibold tabular-nums text-ink">{v.toLocaleString()}</p>{l === "Leads" && !st.leads && st.interested ? "Interested" : l}</div>)}
                </div>
                <p className="mt-1.5 text-[11px] text-muted">{done}% done · {st.left.toLocaleString()} left{st.reached ? ` · ${Math.round((st.interested / st.reached) * 100)}% of reached interested` : ""}</p>
              </Link>
            );
          })}
        </div>
      )}
      <form className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2.5" action="/calls/campaigns">
        {show !== "all" && <input type="hidden" name="show" value={show} />}
        <input name="q" defaultValue={sp.q} placeholder="Search campaigns" className="input h-9 w-52" aria-label="Search campaigns" />
        <select name="group" defaultValue={sp.group ?? ""} className="input h-9 w-auto" aria-label="Group"><option value="">All groups</option>{groupList.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}<option value="none">No group</option></select>
        {allTags.length > 0 && <select name="tag" defaultValue={sp.tag ?? ""} className="input h-9 w-auto" aria-label="Tag"><option value="">Any tag</option>{allTags.map((t) => <option key={t} value={t}>#{t}</option>)}</select>}
        <select name="kind" defaultValue={sp.kind ?? ""} className="input h-9 w-auto" aria-label="Type"><option value="">CSR &amp; sales</option><option value="csr">CSR</option><option value="sales">Sales</option></select>
        <select name="by" defaultValue={sp.by ?? ""} className="input h-9 w-auto" aria-label="Made by"><option value="">Made by anyone</option>{[...creators].map(([id, nm]) => <option key={id} value={id}>{nm}</option>)}</select>
        <label className="flex items-center gap-1 text-xs text-muted">Made<input type="date" name="from" defaultValue={sp.from} className="input h-9 w-auto" /> –<input type="date" name="to" defaultValue={sp.to} className="input h-9 w-auto" /></label>
        <button className="h-9 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800">Filter</button>
        {(sp.q || sp.tag || sp.group || sp.kind || sp.by || sp.from || sp.to) && <Link href={show === "all" ? "/calls/campaigns" : `/calls/campaigns?show=${show}`} className="text-xs text-muted underline">Clear</Link>}
      </form>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(["all", "active", "paused", "done", "archived"] as const).map((k) => (
          <Link key={k} href={tab(k)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm capitalize", show === k ? "bg-navy-900 font-medium text-white" : "text-muted hover:bg-canvas hover:text-ink")}>
            {k}<span className={cn("rounded-full px-1.5 text-xs tabular-nums", show === k ? "bg-white/20" : "bg-black/5")}>{k === "all" ? all.length : k === "archived" ? archived.length : all.filter((c) => c.status === k).length}</span>
          </Link>
        ))}
      </div>
      <Card className="overflow-x-auto">
        {campaigns.length === 0 ? <EmptyState title={show === "archived" ? "No archived campaigns" : all.length ? "No campaigns match" : "No campaigns yet"} description={all.length ? "Try another tab or search." : "Create one, paste or upload numbers, and hand out batches."} /> : (
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="w-10 px-4 py-2.5"><BulkAll form="bulk-campaigns" /></th><th className="px-4 py-2.5">Campaign</th><th className="px-4 py-2.5">Status</th><th className="w-52 px-4 py-2.5">Progress</th><th className="px-4 py-2.5 text-right">Numbers</th><th className="px-4 py-2.5 text-right">Left</th><th className="px-4 py-2.5">Agents</th><th className="px-4 py-2.5">Last call</th></tr></thead>
            {sections.map(({ g, rows }) => (
            <tbody key={g?.id ?? "none"} className="divide-y divide-line">
              {(groupList.length > 0) && (
                <tr className="bg-canvas/40"><td colSpan={8} className="px-4 py-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
                    <span className="size-2.5 rounded-full" style={{ background: g?.color ?? "#CBD2DC" }} />{g?.name ?? "No group"}<span className="font-normal normal-case text-muted">{rows.length} campaign{rows.length === 1 ? "" : "s"}</span>
                    {g && <Link href={`/calls/campaigns?groups=1&editGroup=${g.id}`} scroll={false} className="ml-auto font-normal normal-case text-muted underline">Edit group</Link>}
                  </div>
                </td></tr>
              )}
              {rows.map((c) => (<CampaignRows key={c.id} batches={batchesOf(c.id)} names={Object.fromEntries(assigneeNames)}>
                <tr>
                  <td className="px-4 py-2.5"><BulkTick form="bulk-campaigns" id={c.id} label={c.name} /></td>
                  <td className="px-4 py-2.5"><Link href={`/calls/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link><span className="ml-1.5 align-middle"><Badge tone={c.kind === "sales" ? "gold" : "navy"}>{c.kind === "sales" ? "Sales" : "CSR"}</Badge></span>{c.tags && <span className="mt-0.5 flex flex-wrap gap-1">{tagsOf(c.tags).map((t) => <Link key={t} href={filterHref({ tag: t })} className="rounded-full bg-gold-100 px-1.5 text-[11px] text-gold-700 hover:underline">#{t}</Link>)}</span>}{(c.numbersFrom || c.description) && <span className="block max-w-sm truncate text-xs text-muted">{c.numbersFrom || c.description}</span>}<span className="block text-[11px] text-muted">Created {format(c.createdAt, "d MMM yyyy")} · {c._count.batches} batch{c._count.batches === 1 ? "" : "es"}</span></td>
                  <td className="px-4 py-2.5"><Badge tone={TONE[c.status as keyof typeof TONE] ?? "neutral"}>{c.status}</Badge></td>
                  <td className="px-4 py-2.5">{(() => { const d = n(c.id, "done", "dnc"), p = c._count.targets ? Math.round((d / c._count.targets) * 100) : 0; return <div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", p === 100 ? "bg-emerald-500" : "bg-sky-500")} style={{ width: `${p}%` }} /></div><span className="w-9 text-right text-xs tabular-nums text-muted">{p}%</span></div>; })()}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c._count.targets.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{n(c.id, "new", "retry", "callback").toLocaleString()}</td>
                  <td className="max-w-48 px-4 py-2.5 text-xs">{(() => { const ns = assignees.filter((a) => a.campaignId === c.id).map((a) => people.get(a.assigneeId!) ?? "").filter(Boolean); return ns.length ? <span className="line-clamp-2">{[...new Set(ns)].join(", ")}</span> : <span className="text-muted">—</span>; })()}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{(() => { const d = lastCalls.find((l) => l.campaignId === c.id)?._max.startedAt; return d ? format(d, "d MMM, h:mm a") : "—"; })()}</td>
                </tr>
              </CampaignRows>))}
            </tbody>
            ))}
          </table>
        )}
      </Card>
      <BulkBar form="bulk-campaigns" action={bulkCampaigns} noun="campaign(s)" ops={[...(groupList.length ? [{ value: "group", label: "Move to group…", choices: [...groupList.map((g) => ({ id: g.id, name: g.name })), { id: "none", name: "No group" }], choiceLabel: "Choose group…" }] : []), { value: "merge", label: "Merge into one campaign…", choices: all.map((c) => ({ id: c.id, name: c.name })), choiceLabel: "Merge into…" }, { value: "asbatches", label: "Move into another campaign as batches…", choices: all.map((c) => ({ id: c.id, name: c.name })), choiceLabel: "Move into…" }, { value: "tag", label: "Add a tag…", needsText: "Tag, e.g. UAE" }, { value: "untag", label: "Take a tag off…", needsText: "Tag to take off" }, { value: "active", label: show === "archived" ? "Unarchive" : "Activate" }, { value: "paused", label: "Pause" }, { value: "done", label: "Mark done" }, { value: "archived", label: "Archive" }, { value: "delete", label: "Delete (with their numbers)", danger: true }]} />
      {sp.new && (
        <Drawer title="New campaign" closeHref="/calls/campaigns" width="max-w-xl">
          <CampaignForm groups={groupList.map((g) => ({ id: g.id, name: g.name }))} c={sp.group && sp.group !== "none" ? undefined : undefined} />
        </Drawer>
      )}
      {sp.groups && (
        <Drawer title={editing ? `Edit group: ${editing.name}` : "Campaign groups"} closeHref="/calls/campaigns" width="max-w-lg">
          <div className="space-y-5">
            {!editing && (groupList.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {groupList.map((g) => { const k = all.filter((c) => c.groupId === g.id).length; return (
                  <li key={g.id} className="flex items-center gap-2 px-3 py-2.5 text-sm"><span className="size-3 rounded-full" style={{ background: g.color }} /><span className="flex-1 font-medium">{g.name}</span><span className="text-xs text-muted">{k} campaign{k === 1 ? "" : "s"}</span><Link href={`/calls/campaigns?groups=1&editGroup=${g.id}`} scroll={false} className="text-xs underline">Edit</Link></li>
                ); })}
              </ul>
            ) : <p className="text-sm text-muted">No groups yet. Make one, e.g. &ldquo;UAE investors&rdquo; or &ldquo;DHA projects&rdquo;, and put campaigns in it.</p>)}
            <ActionForm key={editing?.id ?? "new"} action={saveCampaignGroup} className="space-y-3 rounded-xl border border-line p-4" successHref={editing ? "/calls/campaigns" : undefined}>
              <h3 className="text-sm font-semibold">{editing ? "Rename or recolour" : "New group"}</h3>
              {editing && <input type="hidden" name="id" value={editing.id} />}
              <Field label="Name"><input name="name" required defaultValue={editing?.name} maxLength={80} className="input" placeholder="e.g. UAE investors" /></Field>
              <div><p className="mb-1 text-[13px] font-medium text-ink/85">Colour</p><div className="flex flex-wrap gap-2">{COLORS.map((col, i) => (
                <label key={col} className="cursor-pointer"><input type="radio" name="color" value={col} defaultChecked={(editing?.color ?? COLORS[groupList.length % COLORS.length]) === col || (!editing && i === groupList.length % COLORS.length)} className="peer sr-only" /><span className="block size-7 rounded-full ring-offset-2 peer-checked:ring-2 peer-checked:ring-navy-900" style={{ background: col }} /></label>
              ))}</div></div>
              <div><p className="mb-1 text-[13px] font-medium text-ink/85">Campaigns in this group</p>
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line p-2">{all.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="campaignIds" value={c.id} defaultChecked={!!editing && c.groupId === editing.id} /><span className="flex-1 truncate">{c.name}</span>{c.groupId && c.groupId !== editing?.id && <span className="text-[11px] text-muted">in {groupOf.get(c.groupId)?.name}</span>}</label>
                ))}</div>
                <p className="mt-1 text-xs text-muted">Ticked campaigns move into this group. Unticking here doesn&apos;t take one out: use Move to group on the list.</p>
              </div>
              <SubmitButton>{editing ? "Save group" : "Add group"}</SubmitButton>
            </ActionForm>
            {editing && <form action={deleteCampaignGroup}><input type="hidden" name="id" value={editing.id} /><button className="text-sm text-red-700 underline">Delete this group (its campaigns are kept, with no group)</button></form>}
          </div>
        </Drawer>
      )}
    </>
  );
}

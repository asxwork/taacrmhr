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

import { createDemoCampaign, bulkCampaigns } from "../actions";

export const metadata = { title: "Campaigns" };
const TONE = { active: "green", paused: "amber", done: "neutral", archived: "neutral" } as const;

/** Calls → Campaigns: each campaign is a list of numbers with a script and WhatsApp message, split into batches. */
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ new?: string; show?: string; q?: string }> }) {
  // Supervisors only: CSR agents work their own queue and never manage campaigns, batches or the team.
  if (!isCallSupervisor(await requirePermission("calls"))) redirect("/no-access");
  const sp = await searchParams;
  // Old "… — 2nd round" campaigns are folded into their original campaign (checked every 10 minutes).
  await memo("mergeRound2Campaigns", 600_000, () => mergeSecondRoundCampaigns().catch(() => 0));
  const everything = await db.callCampaign.findMany({ orderBy: [{ status: "asc" }, { createdAt: "desc" }], include: { _count: { select: { targets: true, batches: true } } } });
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
  const campaigns = (show === "archived" ? archived : all).filter((c) => (show === "all" || c.status === show) && (!q || `${c.name} ${c.description ?? ""} ${c.numbersFrom ?? ""}`.toLowerCase().includes(q)));
  const liveIds = new Set(all.map((c) => c.id));
  const live = counts.filter((c) => liveIds.has(c.campaignId));
  const total = live.reduce((a, c) => a + c._count, 0), left = live.filter((c) => ["new", "retry", "callback"].includes(c.status)).reduce((a, c) => a + c._count, 0);
  const tab = (k: string) => `/calls/campaigns${k === "all" ? "" : `?show=${k}`}${q ? `${k === "all" ? "?" : "&"}q=${encodeURIComponent(q)}` : ""}`;

  return (
    <>
      <PageHeader title="Campaigns & batches" description="1. New campaign  2. Open it and add numbers (paste, or a CSV like the sample)  3. Make batches: tick the agents, and their numbers appear on their dialer."
        actions={<><form action={createDemoCampaign}><button className="inline-flex h-10 items-center rounded-lg border border-dashed border-line px-3 text-sm text-muted hover:bg-canvas hover:text-ink" title="30 fake numbers (0300-0000xxx) to practise with">Create demo campaign</button></form><a href={`/api/calls/sample`} download className="inline-flex h-10 items-center rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas">Sample CSV</a><LinkButton href="/calls/campaigns?new=1" scroll={false}><Plus className="size-4" /> New campaign</LinkButton></>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([
          ["Active campaigns", all.filter((c) => c.status === "active").length, `${all.length} in all`, "text-emerald-700"],
          ["Numbers", total.toLocaleString(), `${all.reduce((a, c) => a + c._count.batches, 0)} batches`, ""],
          ["Left to call", left.toLocaleString(), "not called · retry · call back", left ? "text-amber-700" : "text-muted"],
          ["Done", `${total ? Math.round(((total - left) / total) * 100) : 0}%`, `${(total - left).toLocaleString()} numbers finished`, "text-sky-700"],
        ] as const).map(([l, v, sub, t]) => <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", t)}>{v}</p><p className="text-xs text-muted">{sub}</p></Card>)}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(["all", "active", "paused", "done", "archived"] as const).map((k) => (
          <Link key={k} href={tab(k)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm capitalize", show === k ? "bg-navy-900 font-medium text-white" : "text-muted hover:bg-canvas hover:text-ink")}>
            {k}<span className={cn("rounded-full px-1.5 text-xs tabular-nums", show === k ? "bg-white/20" : "bg-black/5")}>{k === "all" ? all.length : k === "archived" ? archived.length : all.filter((c) => c.status === k).length}</span>
          </Link>
        ))}
        <form className="ml-auto">{show !== "all" && <input type="hidden" name="show" value={show} />}<input name="q" defaultValue={sp.q} placeholder="Search campaigns" className="input h-9 w-56" aria-label="Search campaigns" /></form>
      </div>
      <Card className="overflow-x-auto">
        {campaigns.length === 0 ? <EmptyState title={show === "archived" ? "No archived campaigns" : all.length ? "No campaigns match" : "No campaigns yet"} description={all.length ? "Try another tab or search." : "Create one, paste or upload numbers, and hand out batches."} /> : (
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="w-10 px-4 py-2.5"><BulkAll form="bulk-campaigns" /></th><th className="px-4 py-2.5">Campaign</th><th className="px-4 py-2.5">Status</th><th className="w-52 px-4 py-2.5">Progress</th><th className="px-4 py-2.5 text-right">Numbers</th><th className="px-4 py-2.5 text-right">Left</th><th className="px-4 py-2.5">Agents</th><th className="px-4 py-2.5">Last call</th></tr></thead>
            <tbody className="divide-y divide-line">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2.5"><BulkTick form="bulk-campaigns" id={c.id} label={c.name} /></td>
                  <td className="px-4 py-2.5"><Link href={`/calls/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link><span className="ml-1.5 align-middle"><Badge tone={c.kind === "sales" ? "gold" : "navy"}>{c.kind === "sales" ? "Sales" : "CSR"}</Badge></span>{(c.numbersFrom || c.description) && <span className="block max-w-sm truncate text-xs text-muted">{c.numbersFrom || c.description}</span>}<span className="block text-[11px] text-muted">Created {format(c.createdAt, "d MMM yyyy")} · {c._count.batches} batch{c._count.batches === 1 ? "" : "es"}</span></td>
                  <td className="px-4 py-2.5"><Badge tone={TONE[c.status as keyof typeof TONE] ?? "neutral"}>{c.status}</Badge></td>
                  <td className="px-4 py-2.5">{(() => { const d = n(c.id, "done", "dnc"), p = c._count.targets ? Math.round((d / c._count.targets) * 100) : 0; return <div className="flex items-center gap-2"><div className="h-2 flex-1 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", p === 100 ? "bg-emerald-500" : "bg-sky-500")} style={{ width: `${p}%` }} /></div><span className="w-9 text-right text-xs tabular-nums text-muted">{p}%</span></div>; })()}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c._count.targets.toLocaleString()}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{n(c.id, "new", "retry", "callback").toLocaleString()}</td>
                  <td className="max-w-48 px-4 py-2.5 text-xs">{(() => { const ns = assignees.filter((a) => a.campaignId === c.id).map((a) => people.get(a.assigneeId!) ?? "").filter(Boolean); return ns.length ? <span className="line-clamp-2">{[...new Set(ns)].join(", ")}</span> : <span className="text-muted">—</span>; })()}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs text-muted">{(() => { const d = lastCalls.find((l) => l.campaignId === c.id)?._max.startedAt; return d ? format(d, "d MMM, h:mm a") : "—"; })()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <BulkBar form="bulk-campaigns" action={bulkCampaigns} noun="campaign(s)" ops={[{ value: "active", label: show === "archived" ? "Unarchive" : "Activate" }, { value: "paused", label: "Pause" }, { value: "done", label: "Mark done" }, { value: "archived", label: "Archive" }, { value: "delete", label: "Delete (with their numbers)", danger: true }]} />
      {sp.new && (
        <Drawer title="New campaign" closeHref="/calls/campaigns" width="max-w-xl">
          <CampaignForm />
        </Drawer>
      )}
    </>
  );
}

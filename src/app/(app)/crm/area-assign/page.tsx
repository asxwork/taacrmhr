import Link from "@/components/link";
import { redirect } from "next/navigation";
import { CheckCircle2, MapPin, Search, Sparkles, Users } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { areaAgents, areaChoices, areaOverview, expand, isBranchToken, salesByBranch, skippedLeads } from "@/lib/area-assign";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { BulkAll, BulkBar, BulkTick } from "@/components/calls/bulk-bar";
import { Card, Drawer, EmptyState, PageHeader } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";
import { bulkAreas, bulkSuggestions, saveArea, unskipAll } from "./actions";

export const metadata = { title: "Area assignment" };

type SP = { tab?: string; q?: string; show?: string; branch?: string; edit?: string; area?: string; saved?: string };

/**
 * CRM → Area assignment (Super Admin): which branches / agents cover which areas, and leads asking about an area
 * that someone else holds — suggested for the area's agent. Nothing moves until a Super Admin approves.
 */
export default async function AreaAssign({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/no-access");
  const sp = await searchParams;
  const tab = sp.tab === "areas" ? "areas" : "suggestions";
  const [map, choices, { suggestions, demand, open }, { users: agents, byBranch }, branches, skipped] = await Promise.all([
    areaAgents(), areaChoices(), areaOverview(), salesByBranch(), db.branch.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }), skippedLeads(),
  ]);
  const agentName = new Map(agents.map((a) => [a.id, a.name]));
  const branchName = new Map(branches.map((b) => [b.id, b.name]));
  const agentBranch = new Map(agents.map((a) => [a.id, a.branchId]));
  const label = (t: string) => (isBranchToken(t) ? branchName.get(t.slice(7)) ?? "Branch" : agentName.get(t) ?? "—");
  const allAreas = [...new Set([...Object.keys(map), ...choices])];
  const covered = allAreas.filter((a) => map[a]?.length).length;
  const q = (sp.q ?? "").toLowerCase();
  const inBranch = (tokens: string[]) => !sp.branch || tokens.includes(`branch:${sp.branch}`) || expand(tokens, byBranch).some((id) => agentBranch.get(id) === sp.branch);
  const areas = allAreas
    .filter((a) => !q || a.toLowerCase().includes(q))
    .filter((a) => sp.show === "covered" ? map[a]?.length : sp.show === "empty" ? !map[a]?.length : true)
    .filter((a) => inBranch(map[a] ?? []))
    .sort((a, b) => (demand.get(b) ?? 0) - (demand.get(a) ?? 0) || a.localeCompare(b));
  const sugg = suggestions
    .filter((s) => !q || `${s.lead} ${s.location} ${s.area}`.toLowerCase().includes(q))
    .filter((s) => !sp.branch || agentBranch.get(s.toId) === sp.branch)
    .filter((s) => !sp.area || s.area === sp.area);
  const href = (patch: Partial<SP>) => "/crm/area-assign?" + new URLSearchParams(Object.entries({ tab, q: sp.q, show: sp.show, branch: sp.branch, area: sp.area, ...patch }).filter(([, v]) => v) as [string, string][]).toString();
  const editing = sp.edit ? (sp.edit === "__new" ? "" : sp.edit) : null;
  const cover = new Set(editing ? map[editing] ?? [] : []);
  const people = [...branches.map((b) => ({ id: `branch:${b.id}`, name: `🏢 ${b.name} (whole branch)` })), ...agents.map((a) => ({ id: a.id, name: a.name }))];
  const tiles = [
    { label: "Waiting for approval", value: suggestions.length, icon: Sparkles, tone: "bg-amber-50 text-amber-700" },
    { label: "Areas covered", value: `${covered} / ${allAreas.length}`, icon: MapPin, tone: "bg-emerald-50 text-emerald-700" },
    { label: "Areas with no one", value: allAreas.length - covered, icon: MapPin, tone: "bg-red-50 text-red-600" },
    { label: "Sales agents", value: agents.length, icon: Users, tone: "bg-navy-900/[0.06] text-navy-900" },
  ];

  return (
    <>
      <PageHeader title="Area assignment" description="Choose which branch or agents cover each area. New leads asking about an area are suggested for its agent with the fewest open leads; nothing moves until you approve." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label} className="flex items-center gap-3 p-4">
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", t.tone)}><t.icon className="size-5" /></span>
            <div className="min-w-0"><p className="truncate text-xs text-muted">{t.label}</p><p className="text-xl font-semibold tabular-nums">{t.value}</p></div>
          </Card>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex rounded-lg bg-black/5 p-0.5">
          {([["suggestions", `Suggestions · ${suggestions.length}`], ["areas", `Areas & agents · ${allAreas.length}`]] as const).map(([t, l]) => (
            <Link key={t} href={href({ tab: t, area: undefined, show: undefined })} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", tab === t ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{l}</Link>
          ))}
        </div>
        <form className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
          <input type="hidden" name="tab" value={tab} />
          <label className="relative min-w-0 flex-1 sm:max-w-64"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q} placeholder={tab === "areas" ? "Search areas…" : "Search leads or areas…"} className="input h-9 pl-9" /></label>
          <select name="branch" defaultValue={sp.branch ?? ""} className="input h-9 w-auto" aria-label="Branch"><option value="">All branches</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          {tab === "areas" && <select name="show" defaultValue={sp.show ?? ""} className="input h-9 w-auto" aria-label="Show"><option value="">All areas</option><option value="covered">Covered</option><option value="empty">No one yet</option></select>}
          <button className="h-9 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas">Filter</button>
          {tab === "areas" && <Link href={href({ edit: "__new" })} className="inline-flex h-9 items-center rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800">+ Add area</Link>}
        </form>
      </div>

      {tab === "suggestions" ? (
        sugg.length === 0 ? (
          <Card><EmptyState title={suggestions.length ? "No suggestions match" : "Nothing to approve"} description={Object.keys(map).length ? "Every open lead from the last 30 days already sits with someone who covers its area." : "Set who covers each area in the Areas & agents tab first."} /></Card>
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-canvas text-left text-xs text-muted"><tr>
                <th className="w-10 px-4 py-2.5"><BulkAll form="area-sugg" /></th><th className="py-2.5 font-medium">Lead</th><th className="font-medium">Wants</th><th className="font-medium">Now with</th><th className="font-medium">Suggested agent</th><th className="pr-4 text-right font-medium">Added</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {sugg.map((s) => (
                  <tr key={s.leadId} className="hover:bg-canvas/60">
                    <td className="px-4 py-2.5"><BulkTick form="area-sugg" id={s.leadId} label={s.lead} /></td>
                    <td className="py-2.5"><Link href={`/crm/leads/${s.leadId}`} className="font-medium hover:underline">{s.lead}</Link></td>
                    <td><Link href={href({ area: s.area })} className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-xs text-sky-800 hover:bg-sky-100"><MapPin className="size-3" />{s.area}</Link>{s.location.toLowerCase() !== s.area.toLowerCase() && <span className="ml-1 text-xs text-muted">{s.location}</span>}</td>
                    <td className="text-muted">{s.from ?? <span className="italic">Nobody</span>}</td>
                    <td>
                      {s.options.length > 1 ? (
                        <select name={`to:${s.leadId}`} form="area-sugg" defaultValue={s.toId} className="input h-8 w-auto py-0 text-sm">{s.options.map((id) => <option key={id} value={id}>{agentName.get(id)} · {open.get(id) ?? 0} open</option>)}</select>
                      ) : <span className="font-medium">{s.to}</span>}
                    </td>
                    <td className="pr-4 text-right text-xs text-muted">{fmtDate(s.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-canvas text-left text-xs text-muted"><tr>
              <th className="w-10 px-4 py-2.5"><BulkAll form="area-bulk" /></th><th className="py-2.5 font-medium">Area</th><th className="font-medium">Covered by</th><th className="text-right font-medium">Leads · 30 days</th><th className="pr-4" />
            </tr></thead>
            <tbody className="divide-y divide-line">
              {areas.map((a) => {
                const tokens = map[a] ?? [];
                return (
                  <tr key={a} className={cn("hover:bg-canvas/60", sp.saved === a && "bg-emerald-50/60")}>
                    <td className="px-4 py-2.5"><BulkTick form="area-bulk" id={a} label={a} /></td>
                    <td className="py-2.5 font-medium">{a}</td>
                    <td className="py-2">
                      {tokens.length ? (
                        <div className="flex flex-wrap gap-1">{tokens.map((t) => (
                          <span key={t} className={cn("rounded-full px-2 py-0.5 text-xs", isBranchToken(t) ? "bg-violet-50 font-medium text-violet-800" : "bg-navy-900/[0.07] text-navy-900")}>{isBranchToken(t) ? `🏢 ${label(t)}` : label(t)}</span>
                        ))}</div>
                      ) : <span className="text-xs text-muted">No one yet</span>}
                    </td>
                    <td className="text-right tabular-nums">{demand.get(a) ? <Link href={href({ tab: "suggestions", area: a })} className="hover:underline">{demand.get(a)}</Link> : <span className="text-muted">0</span>}</td>
                    <td className="pr-4 text-right"><Link href={href({ edit: a })} className="rounded-md px-2 py-1 text-xs font-medium text-navy-900 hover:bg-canvas">Edit</Link></td>
                  </tr>
                );
              })}
              {!areas.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-muted">No areas match.</td></tr>}
            </tbody>
          </table>
        </Card>
      )}
      {tab === "suggestions" && skipped.size > 0 && <form action={unskipAll} className="mt-3 text-xs text-muted">{skipped.size} skipped suggestion{skipped.size === 1 ? "" : "s"} hidden. <button className="underline">Show them again</button></form>}

      {tab === "suggestions" ? (
        <BulkBar form="area-sugg" action={bulkSuggestions} noun="leads" people={agents.map((a) => ({ id: a.id, name: a.name }))}
          ops={[{ value: "approve", label: "Approve (to the agent shown)" }, { value: "to", label: "Assign all to…", needsPerson: true }, { value: "skip", label: "Skip (hide these suggestions)" }]} />
      ) : (
        <BulkBar form="area-bulk" action={bulkAreas} noun="areas" people={people} personLabel="Choose branch or agent…"
          ops={[{ value: "add", label: "Add branch / agent", needsPerson: true }, { value: "only", label: "Give only to…", needsPerson: true }, { value: "remove", label: "Remove branch / agent", needsPerson: true }, { value: "clear", label: "Clear (no one)", danger: true }]} />
      )}

      {editing !== null && (
        <Drawer title={editing ? `${editing} · Who covers this area` : "Add area"} closeHref={href({ edit: undefined })}>
          <ActionForm action={saveArea} review={false} className="space-y-5">
            <input type="hidden" name="area" value={editing} />
            <label className="block"><span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-muted">Area name</span><input name="name" defaultValue={editing} required className="input" placeholder="e.g. Scheme 33" /></label>
            {branches.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Whole branch</p>
                <p className="mb-2 text-xs text-muted">Every sales agent in the branch covers it (new joiners included).</p>
                <div className="flex flex-wrap gap-1.5">{branches.map((b) => (
                  <label key={b.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-violet-700 has-[:checked]:bg-violet-700 has-[:checked]:text-white">
                    <input type="checkbox" name="cover" value={`branch:${b.id}`} defaultChecked={cover.has(`branch:${b.id}`)} className="sr-only" />🏢 {b.name} <span className="text-xs opacity-70">{byBranch.get(b.id)?.length ?? 0}</span>
                  </label>
                ))}</div>
              </div>
            )}
            {[...new Set([...branches.map((b) => b.id), "none"])].map((bid) => {
              const list = agents.filter((a) => (a.branchId ?? "none") === bid);
              if (!list.length) return null;
              return (
                <div key={bid}>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{bid === "none" ? "Agents (no branch)" : `Agents · ${branchName.get(bid)}`}</p>
                  <div className="flex flex-wrap gap-1.5">{list.map((g) => (
                    <label key={g.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900 has-[:checked]:text-white">
                      <input type="checkbox" name="cover" value={g.id} defaultChecked={cover.has(g.id)} className="sr-only" /><CheckCircle2 className="hidden size-3.5 [label:has(:checked)_&]:inline" />{g.name}
                    </label>
                  ))}</div>
                </div>
              );
            })}
            <SubmitButton>Save area</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}

import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { areaAgents, areaChoices, areaSuggestions } from "@/lib/area-assign";
import { salesPeopleIds } from "@/lib/sales-people";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { fmtDate } from "@/lib/utils";
import { approveAreaAssign, saveAreaAgents } from "./actions";

export const metadata = { title: "Area assignment" };

/**
 * CRM → Area assignment (Super Admin): which agents know which areas, and leads asking about an area that a
 * different agent has — suggested to move to the area's agent. Nothing moves until a Super Admin approves.
 */
export default async function AreaAssign() {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/no-access");
  const [map, choices, suggestions, sales] = await Promise.all([areaAgents(), areaChoices(), areaSuggestions(), salesPeopleIds()]);
  const agents = await db.user.findMany({ where: { id: { in: [...sales] }, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const areas = [...new Set([...Object.keys(map), ...choices])];

  return (
    <>
      <PageHeader title="Area assignment" description="Tell AMS which agents know which areas. Leads asking about an area are then suggested for that area's agent (the one with the fewest open leads). Nothing is reassigned until you approve it below." />

      <section className="mb-8">
        <h2 className="mb-3 font-medium">Suggestions to approve <span className="text-muted">{suggestions.length}</span></h2>
        {suggestions.length === 0 ? <Card><EmptyState title="Nothing to approve" description={Object.keys(map).length ? "Every open lead from the last 30 days already has an agent who knows its area." : "Set the areas' agents below first."} /></Card> : (
          <ActionForm action={approveAreaAssign}>
            <Card className="divide-y divide-line">
              {suggestions.map((s) => (
                <label key={s.leadId} className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-2.5 text-sm hover:bg-canvas">
                  <input type="checkbox" name="lead" value={s.leadId} defaultChecked className="size-4 accent-navy-900" />
                  <span className="min-w-0 flex-1"><Link href={`/crm/leads/${s.leadId}`} className="font-medium hover:underline">{s.lead}</Link> <span className="text-xs text-muted">· wants {s.location} · {fmtDate(s.createdAt)}</span></span>
                  <span className="text-xs">{s.from ?? "Nobody"} → <b>{s.to}</b> <span className="text-muted">(knows {s.area})</span></span>
                </label>
              ))}
            </Card>
            <div className="mt-3"><SubmitButton pendingText="Reassigning…">Approve ticked</SubmitButton></div>
          </ActionForm>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-medium">Who knows which area</h2>
        <ActionForm action={saveAreaAgents}>
          <Card className="divide-y divide-line">
            {areas.map((a) => (
              <div key={a} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="w-48 shrink-0 font-medium">{a}</span>
                <div className="flex flex-1 flex-wrap gap-1.5">
                  {agents.map((g) => (
                    <label key={g.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900 has-[:checked]:text-white">
                      <input type="checkbox" name={`area:${a}`} value={g.id} defaultChecked={map[a]?.includes(g.id)} className="sr-only" />{g.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
              <input name="newArea" placeholder="Another area…" className="input h-8 w-48" />
              <select name="newAgents" multiple className="input h-16 min-w-48 flex-1">{agents.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
            </div>
          </Card>
          <div className="mt-3"><SubmitButton variant="secondary">Save areas</SubmitButton></div>
        </ActionForm>
      </section>
    </>
  );
}

import Link from "@/components/link";
import { db } from "@/lib/db";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { pkShort, projectStage } from "@/lib/inventory-shared";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";

export const metadata = { title: "Project stock" };

/**
 * Inventory → Projects → Stock board: for each project, how many of its units are sold (closed deals), booked (open
 * deals: token / booking / finalizing) and still free (total units from the project, minus those), plus the open
 * leads asking about it. Deals count for a project when their project name matches or they're linked to its units.
 */
export default async function ProjectStock({ searchParams }: { searchParams: Promise<{ dev?: string }> }) {
  const user = await requirePermission("inventory.projects");
  const sp = await searchParams;
  const [projects, deals, leadCounts] = await Promise.all([
    db.project.findMany({ where: { active: true, ...(sp.dev ? { developer: sp.dev } : {}) }, select: { id: true, name: true, developer: true, location: true, city: true, status: true, totalUnits: true, launchPrice: true }, orderBy: { name: "asc" } }),
    (async () => { const scope = await scopeWhere(user, "crm.deals"); return scope ? db.deal.findMany({ where: { ...scope, stage: { kind: { in: ["open", "won"] } } }, select: { projectName: true, value: true, stage: { select: { kind: true } }, units: { select: { unit: { select: { projectId: true } } } } } }) : []; })(),
    db.lead.groupBy({ by: ["projectId"], where: { projectId: { not: null }, status: { kind: "open" } }, _count: true }),
  ]);
  const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const byName = new Map(projects.map((p) => [norm(p.name), p.id]));
  const stat = new Map<string, { sold: number; booked: number; value: number }>();
  for (const d of deals) {
    const pid = d.units.find((u) => u.unit.projectId)?.unit.projectId ?? byName.get(norm(d.projectName));
    if (!pid) continue;
    const s = stat.get(pid) ?? { sold: 0, booked: 0, value: 0 };
    if (d.stage.kind === "won") { s.sold++; s.value += d.value ?? 0; } else s.booked++;
    stat.set(pid, s);
  }
  const leads = new Map(leadCounts.map((l) => [l.projectId!, l._count]));
  const developers = [...new Set(projects.map((p) => p.developer).filter((d): d is string => !!d))].sort();
  const totals = [...stat.values()].reduce((t, s) => ({ sold: t.sold + s.sold, booked: t.booked + s.booked, value: t.value + s.value }), { sold: 0, booked: 0, value: 0 });

  return (
    <>
      <PageHeader eyebrow="Inventory" title="Project stock" description="Sold and booked units per project from your deals, what's still free (from the project's total units), and the open leads asking about each one." />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href="/inventory/projects/stock" className={cn("rounded-full border px-3 py-1", !sp.dev ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>All developers</Link>
        {developers.map((d) => <Link key={d} href={`/inventory/projects/stock?dev=${encodeURIComponent(d)}`} className={cn("rounded-full border px-3 py-1", sp.dev === d ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{d}</Link>)}
        <span className="ml-auto text-muted"><b className="text-ink">{totals.sold}</b> sold · <b className="text-ink">{totals.booked}</b> booked{totals.value ? ` · PKR ${pkShort(totals.value)} sold` : ""}</span>
      </div>
      {projects.length === 0 ? <Card><EmptyState title="No projects" /></Card> : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const s = stat.get(p.id) ?? { sold: 0, booked: 0, value: 0 };
            const total = p.totalUnits ?? null;
            const free = total != null ? Math.max(0, total - s.sold - s.booked) : null;
            const pc = (n: number) => (total ? `${Math.min(100, (n / total) * 100)}%` : "0%");
            return (
              <Card key={p.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><Link href={`/inventory/projects/${p.id}`} className="block truncate font-semibold hover:underline">{p.name}</Link><p className="truncate text-xs text-muted">{[p.developer, [p.location, p.city].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p></div>
                  <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-[11px] font-medium">{projectStage(p.status)}</span>
                </div>
                {total ? (
                  <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-emerald-100" title={`${free} free of ${total}`}>
                    <div className="bg-navy-900" style={{ width: pc(s.sold) }} /><div className="bg-amber-400" style={{ width: pc(s.booked) }} />
                  </div>
                ) : <p className="mt-3 text-xs text-muted">Add the total number of units to the project to see what&apos;s free.</p>}
                <dl className="mt-3 grid grid-cols-4 gap-1 text-center">
                  {([["Sold", s.sold, "text-navy-900"], ["Booked", s.booked, "text-amber-700"], ["Free", free ?? "—", "text-emerald-700"], ["Leads", leads.get(p.id) ?? 0, "text-sky-700"]] as const).map(([k, v, c]) => (
                    <div key={k} className="rounded-lg bg-canvas/60 py-1.5"><dd className={cn("text-lg font-semibold tabular-nums", c)}>{v}</dd><dt className="text-[11px] text-muted">{k}</dt></div>
                  ))}
                </dl>
                {total != null && <p className="mt-2 text-xs text-muted">{total} units in total{p.launchPrice ? ` · from PKR ${pkShort(p.launchPrice)}` : ""}</p>}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

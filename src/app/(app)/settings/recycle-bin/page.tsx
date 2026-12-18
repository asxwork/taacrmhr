import { redirect } from "next/navigation";
import Link from "@/components/link";
import { format, formatDistanceToNowStrict } from "date-fns";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RECYCLED, RECYCLE_KEEP_DAYS } from "@/lib/recycle";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { restoreDeleted, restoreGroup } from "./actions";

export const metadata = { title: "Recycle bin" };
const PAGE = 50;

/** Settings → Recycle bin: everything important that was deleted in the last 90 days, with one-click restore. */
export default async function RecycleBin({ searchParams }: { searchParams: Promise<{ type?: string; q?: string; show?: string; page?: string }> }) {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/no-access");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = {
    ...(sp.type && RECYCLED[sp.type] ? { model: sp.type } : {}),
    ...(sp.q ? { OR: [{ label: { contains: sp.q } }, { deletedByName: { contains: sp.q } }] } : {}),
    ...(sp.show === "restored" ? { restoredAt: { not: null } } : { restoredAt: null }),
  };
  const [items, total, byType] = await Promise.all([
    db.recycleItem.findMany({ where, orderBy: { deletedAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, model: true, label: true, children: true, deletedByName: true, deletedAt: true, restoredAt: true } }),
    db.recycleItem.count({ where }),
    db.recycleItem.groupBy({ by: ["model"], where: { restoredAt: null }, _count: true }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // Deleted together (same type, person and minute, 3 or more): restore the whole lot in one click.
  const recent = await db.recycleItem.findMany({ where: { restoredAt: null, deletedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }, select: { model: true, deletedAt: true, deletedById: true, deletedByName: true, batchId: true } });
  // One line per delete action (batch); older copies without a batch: same type, person and minute.
  const groups = [...recent.reduce((m, r) => {
    const minute = new Date(Math.floor(+r.deletedAt / 60_000) * 60_000);
    const k = r.batchId ?? `${r.model}|${r.deletedById ?? ""}|${+minute}`;
    const g = m.get(k) ?? { model: r.model, by: r.deletedById ?? "", byName: r.deletedByName, at: minute, n: 0, batch: r.batchId ?? "" };
    g.n++; m.set(k, g); return m;
  }, new Map<string, { model: string; by: string; byName: string | null; at: Date; n: number; batch: string }>()).values()].filter((g) => g.n >= 2).sort((a, b) => +b.at - +a.at);
  const link = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(Object.entries({ type: sp.type, q: sp.q, show: sp.show, ...o }).filter(([, v]) => v) as [string, string][]); return `/settings/recycle-bin${p.size ? `?${p}` : ""}`; };

  return (
    <>
      <PageHeader title="Recycle bin" description={`A full copy of every important record deleted in the last ${RECYCLE_KEEP_DAYS} days (employees, payroll, leave, deals, contacts, listings, projects, finance entries, invoices, users…), with what was removed along with it. Leads have their own Trash in CRM.`} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <AutoFilterForm className="flex min-w-0 flex-1 flex-wrap gap-2">
          {sp.show && <input type="hidden" name="show" value={sp.show} />}
          <select name="type" defaultValue={sp.type ?? ""} className="input h-9 min-w-0 flex-1 sm:w-56 sm:flex-none" aria-label="Type">
            <option value="">Everything ({byType.reduce((s, b) => s + b._count, 0)})</option>
            {Object.entries(RECYCLED).sort((a, b) => a[1].localeCompare(b[1])).map(([k, l]) => { const n = byType.find((b) => b.model === k)?._count ?? 0; return n ? <option key={k} value={k}>{l} ({n})</option> : null; })}
          </select>
          <input name="q" defaultValue={sp.q} placeholder="Search name or who deleted" className="input h-9 min-w-0 flex-1 sm:w-64 sm:flex-none" aria-label="Search" />
        </AutoFilterForm>
        <div className="flex rounded-lg bg-black/5 p-0.5 text-sm">
          <Link href={link({ show: undefined, page: undefined })} className={!sp.show ? "rounded-md bg-surface px-3 py-1.5 font-medium shadow-sm" : "px-3 py-1.5 text-muted"}>Deleted</Link>
          <Link href={link({ show: "restored", page: undefined })} className={sp.show === "restored" ? "rounded-md bg-surface px-3 py-1.5 font-medium shadow-sm" : "px-3 py-1.5 text-muted"}>Restored</Link>
        </div>
      </div>
      {groups.length > 0 && !sp.show && (
        <Card className="mb-4 divide-y divide-line border-amber-200">
          <p className="px-4 py-3 text-sm font-semibold">Deleted together — restore the whole lot</p>
          {groups.map((g) => (
            <div key={g.batch || `${g.model}${g.by}${+g.at}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <p className="min-w-0 flex-1 text-sm"><b>{g.n.toLocaleString()}</b> {RECYCLED[g.model] ?? g.model} · {format(g.at, "d MMM yyyy, h:mm a")}{g.byName ? ` by ${g.byName}` : ""}</p>
              <ActionForm action={restoreGroup} className="shrink-0"><input type="hidden" name="model" value={g.model} /><input type="hidden" name="by" value={g.by} /><input type="hidden" name="batch" value={g.batch} /><input type="hidden" name="at" value={g.at.toISOString()} /><SubmitButton pendingText="Restoring…">Restore all {g.n.toLocaleString()}</SubmitButton></ActionForm>
            </div>
          ))}
        </Card>
      )}
      <Card className="divide-y divide-line">
        {!items.length ? <EmptyState title={sp.show === "restored" ? "Nothing restored yet" : "Nothing deleted"} description="Deleted records show up here automatically." /> : items.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{i.label}</p>
              <p className="text-xs text-muted"><Badge tone="neutral">{RECYCLED[i.model] ?? i.model}</Badge> · deleted {formatDistanceToNowStrict(i.deletedAt, { addSuffix: true })} ({format(i.deletedAt, "d MMM yyyy, h:mm a")}){i.deletedByName ? ` by ${i.deletedByName}` : ""}{i.children ? ` · with ${i.children} attached item(s)` : ""}</p>
            </div>
            {i.restoredAt ? <Badge tone="green">Restored {format(i.restoredAt, "d MMM")}</Badge> : (
              <ActionForm action={restoreDeleted} className="shrink-0"><input type="hidden" name="id" value={i.id} /><SubmitButton variant="secondary" pendingText="Restoring…">Restore</SubmitButton></ActionForm>
            )}
          </div>
        ))}
      </Card>
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={link({ page: String(page - 1) })} className="underline">← Newer</Link> : <span />}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages ? <Link href={link({ page: String(page + 1) })} className="underline">Older →</Link> : <span />}
        </div>
      )}
    </>
  );
}

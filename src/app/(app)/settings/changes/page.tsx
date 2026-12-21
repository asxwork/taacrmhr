import { redirect } from "next/navigation";
import { format } from "date-fns";
import Link from "@/components/link";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { undoOne, undoPersonDay } from "./actions";

export const metadata = { title: "Change log" };
const LABEL: Record<string, string> = { FinEntry: "Finance entry", Lead: "Lead", CallTarget: "Call numbers" };
const FIELD: Record<string, string> = { categoryId: "category", accountId: "holder", toAccountId: "to holder", statusId: "stage", ownerId: "responsible", personal: "Sir personal", amount: "amount", date: "date", description: "description", party: "paid to", status: "status", assigneeId: "agent", batchId: "batch", campaignId: "campaign" };
const show = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : String(v).slice(0, 40));

/** Settings → Change log: every edit to finance entries and leads (and bulk number changes) with the old values; undo. */
export default async function ChangesPage({ searchParams }: { searchParams: Promise<{ user?: string; model?: string; day?: string }> }) {
  const user = await requireUser();
  if (!user.isSuperAdmin) redirect("/no-access");
  const sp = await searchParams;
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) ? sp.day : new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
  const start = new Date(`${day}T00:00:00+05:00`), end = new Date(+start + 86_400_000);
  const where = { at: { gte: start, lt: end }, ...(sp.user ? { userId: sp.user } : {}), ...(sp.model ? { model: sp.model } : {}) };
  const [logs, people] = await Promise.all([
    db.changeLog.findMany({ where, orderBy: { at: "desc" }, take: 300 }),
    db.changeLog.groupBy({ by: ["userId", "userName"], where: { at: { gte: start, lt: end }, undoneAt: null }, _count: true }),
  ]);
  // Names for ids shown in the before/after (categories, holders, stages, people).
  const ids = new Set<string>();
  for (const l of logs.slice(0, 100)) for (const c of (JSON.parse(l.changes) as { before: Record<string, unknown>; after: Record<string, unknown> }[]).slice(0, 3)) for (const v of [...Object.values(c.before), ...Object.values(c.after)]) if (typeof v === "string" && /^c[a-z0-9]{20,}$/.test(v)) ids.add(v);
  const list = [...ids];
  const [cats, accs, stages, users] = list.length ? await Promise.all([
    db.finCategory.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }), db.finAccount.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }),
    db.leadStatus.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }), db.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } }),
  ]) : [[], [], [], []];
  const nameOf = new Map([...cats, ...accs, ...stages, ...users].map((x) => [x.id, x.name]));
  const val = (v: unknown) => (typeof v === "string" && nameOf.has(v) ? nameOf.get(v)! : show(v));

  return (
    <>
      <PageHeader title="Change log" description="Every edit to finance entries and leads, and every bulk change to call numbers, with the old values — undo one change, or everything one person did on a day. Kept 45 days. Deleted records are in the Recycle bin." />
      <AutoFilterForm className="mb-4 flex flex-wrap gap-2">
        <input type="date" name="day" defaultValue={day} className="input h-9 w-44" aria-label="Day" />
        <select name="model" defaultValue={sp.model ?? ""} className="input h-9 w-44" aria-label="What"><option value="">Everything</option>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select name="user" defaultValue={sp.user ?? ""} className="input h-9 w-48" aria-label="Who"><option value="">Everyone</option>{people.filter((p) => p.userId).map((p) => <option key={p.userId} value={p.userId!}>{p.userName} ({p._count})</option>)}</select>
      </AutoFilterForm>

      {sp.user && people.some((p) => p.userId === sp.user) && (
        <Card className="mb-4 border-amber-200 p-4">
          <ActionForm action={undoPersonDay} review={false} className="flex flex-wrap items-end gap-2 text-sm">
            <input type="hidden" name="userId" value={sp.user} /><input type="hidden" name="day" value={day} />
            <p className="w-full">Undo <b>everything {people.find((p) => p.userId === sp.user)?.userName}</b> changed on {format(start, "d MMM yyyy")} ({people.find((p) => p.userId === sp.user)?._count} change(s)), newest first.</p>
            <label>Type UNDO<input name="confirm" autoComplete="off" className="input mt-1 h-9 w-32" /></label>
            <SubmitButton variant="danger" pendingText="Undoing…">Undo all of it</SubmitButton>
          </ActionForm>
        </Card>
      )}

      <Card className="divide-y divide-line">
        {!logs.length ? <EmptyState title="No changes that day" description="Pick another day or person." /> : logs.map((l) => {
          const changes = JSON.parse(l.changes) as { id: string; before: Record<string, unknown>; after: Record<string, unknown> }[];
          const first = changes[0]!;
          return (
            <div key={l.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p><b>{l.userName ?? "Someone"}</b> changed <b>{l.count.toLocaleString()}</b> {LABEL[l.model] ?? l.model}{l.count === 1 ? "" : "s"} · <span className="text-muted">{format(l.at, "h:mm a")}</span> {l.count === 1 && <Link href={l.model === "FinEntry" ? `/finance/entries/${first.id}` : l.model === "Lead" ? `/crm/leads/${first.id}` : "/calls/numbers"} className="text-xs text-navy-700 underline">open</Link>}</p>
                <p className="mt-0.5 text-xs text-muted">{l.fields.split(",").map((f) => <span key={f} className="mr-3 inline-block">{FIELD[f] ?? f}: {val(first.before[f])} → <span className="text-ink">{val(first.after[f])}</span></span>)}{l.count > 1 ? " (first of them shown)" : ""}</p>
              </div>
              {l.undoneAt ? <Badge tone="neutral">Undone {format(l.undoneAt, "d MMM, h:mm a")}</Badge> : (
                <ActionForm action={undoOne} review={false} className="shrink-0"><input type="hidden" name="id" value={l.id} /><SubmitButton variant="secondary" pendingText="Undoing…">Undo</SubmitButton></ActionForm>
              )}
            </div>
          );
        })}
      </Card>
    </>
  );
}

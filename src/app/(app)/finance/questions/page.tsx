import Link from "@/components/link";
import { format } from "date-fns";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { listLimit, pkr } from "@/lib/finance";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { canAsk } from "../query-actions";

export const metadata = { title: "Questions · Finance" };

/** Finance → Questions: expenses the boss asked about — waiting for an answer, answered, closed. */
export default async function QuestionsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const user = await requirePermission("finance");
  const sp = await searchParams;
  const boss = await canAsk(user);
  const show = ["open", "answered", "closed"].includes(sp.show ?? "") ? sp.show! : "waiting";
  const lim = listLimit(user);
  const mine = boss ? {} : { OR: [{ askedToId: user.id }, { askedById: user.id }] };
  const where = { ...mine, ...(show === "waiting" ? { status: { in: ["open", "answered"] } } : { status: show }), ...(lim ? { entryId: { in: (await db.finEntry.findMany({ where: lim, select: { id: true } })).map((e) => e.id) } } : {}) };
  const qs = await db.finQuery.findMany({ where, orderBy: { createdAt: "asc" }, take: 300, include: { replies: { orderBy: { createdAt: "desc" }, take: 1 } } });
  const entries = new Map((await db.finEntry.findMany({ where: { id: { in: qs.map((q) => q.entryId) } }, select: { id: true, description: true, amount: true, date: true } })).map((e) => [e.id, e]));
  const people = new Map((await db.user.findMany({ where: { id: { in: [...new Set(qs.flatMap((q) => [q.askedById, q.askedToId ?? ""]).filter(Boolean))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  const tabs = [["waiting", "Not closed"], ["open", "Waiting for an answer"], ["answered", "Answered"], ["closed", "Closed"]] as const;
  return (
    <>
      <PageHeader eyebrow="Finance" title="Questions about expenses" description={boss ? "What you asked about expenses, and the answers. Close a question when you're satisfied." : "Questions the boss asked about expenses you entered. Open one to answer."} />
      <div className="mb-3 flex flex-wrap gap-1.5 text-sm">{tabs.map(([k, l]) => <Link key={k} href={k === "waiting" ? "/finance/questions" : `?show=${k}`} className={`rounded-full border px-3 py-1 ${show === k ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas"}`}>{l}</Link>)}</div>
      <Card className="overflow-hidden">
        {!qs.length ? <EmptyState title="No questions here" description={boss ? "Open any expense and use Ask about this expense." : "Nothing to answer."} /> : (
          <ul className="divide-y divide-line">
            {qs.map((q) => { const e = entries.get(q.entryId); return (
              <li key={q.id}>
                <Link href={`/finance/entries/${q.entryId}#questions`} className="flex flex-wrap items-start gap-3 px-4 py-3 hover:bg-canvas/60">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{q.question.split("\n")[0]}</p>
                    <p className="mt-0.5 text-xs text-muted">{e ? `${e.description} · ${pkr(e.amount)} · ${format(e.date, "d MMM yyyy")}` : "Entry"} · asked by {people.get(q.askedById) ?? "—"}{q.askedToId ? ` to ${people.get(q.askedToId) ?? "—"}` : ""} · {format(q.createdAt, "d MMM")}</p>
                    {q.replies[0] && <p className="mt-1 line-clamp-1 text-xs text-ink/80">↳ {q.replies[0].body}</p>}
                  </div>
                  <Badge tone={q.status === "closed" ? "green" : q.status === "answered" ? "navy" : "amber"}>{q.status === "closed" ? "Closed" : q.status === "answered" ? "Answered" : "Waiting"}</Badge>
                </Link>
              </li>
            ); })}
          </ul>
        )}
      </Card>
    </>
  );
}

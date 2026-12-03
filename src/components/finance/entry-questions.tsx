import { format } from "date-fns";
import { CheckCircle2, MessageCircleQuestion } from "lucide-react";
import { db } from "@/lib/db";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar, Badge, Card } from "@/components/ui";
import { closeQuery, replyToQuery } from "@/app/(app)/finance/query-actions";
import { AskForm } from "./ask-form";

/** Questions on an expense: the boss asks, the person who entered it answers, the boss closes it. */
export async function EntryQuestions({ entryId, userId, canAsk }: { entryId: string; userId: string; canAsk: boolean }) {
  const qs = await db.finQuery.findMany({ where: { entryId }, include: { replies: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "asc" } });
  if (!qs.length && !canAsk) return null;
  const people = new Map((await db.user.findMany({ where: { id: { in: [...new Set(qs.flatMap((q) => [q.askedById, ...q.replies.map((r) => r.userId)]))] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
  return (
    <Card id="questions" className="scroll-mt-24 p-5">
      <h2 className="mb-3 flex items-center gap-2 font-semibold"><MessageCircleQuestion className="size-4" /> Questions {qs.some((q) => q.status !== "closed") && <Badge tone="amber">{qs.filter((q) => q.status !== "closed").length} open</Badge>}</h2>
      <div className="space-y-4">
        {qs.map((q) => (
          <div key={q.id} className={`rounded-xl border p-3 ${q.status === "closed" ? "border-line bg-canvas/40" : "border-amber-200 bg-amber-50/50"}`}>
            <div className="flex items-start gap-2.5">
              <Avatar name={people.get(q.askedById) ?? "?"} className="size-7" />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted"><b className="text-ink">{people.get(q.askedById) ?? "Someone"}</b> asked · {format(q.createdAt, "d MMM, h:mm a")} · <span className={q.status === "closed" ? "text-emerald-700" : q.status === "answered" ? "text-sky-700" : "text-amber-700"}>{q.status === "closed" ? "closed" : q.status === "answered" ? "answered" : "waiting for an answer"}</span></p>
                <p className="mt-0.5 whitespace-pre-line text-sm font-medium">{q.question}</p>
              </div>
            </div>
            {q.replies.map((r) => (
              <div key={r.id} className="ml-9 mt-2 flex items-start gap-2.5">
                <Avatar name={people.get(r.userId) ?? "?"} className="size-6" />
                <div className="min-w-0 flex-1 rounded-lg bg-surface px-3 py-2 text-sm shadow-xs"><p className="text-[11px] text-muted"><b className="text-ink">{people.get(r.userId) ?? "Someone"}</b> · {format(r.createdAt, "d MMM, h:mm a")}</p><p className="whitespace-pre-line">{r.body}</p></div>
              </div>
            ))}
            {q.status !== "closed" ? (
              <div className="ml-9 mt-2 flex flex-wrap items-start gap-2">
                <ActionForm action={replyToQuery} className="flex min-w-0 flex-1 gap-2">
                  <input type="hidden" name="queryId" value={q.id} />
                  <input name="body" required placeholder={q.askedById === userId ? "Add more…" : "Your answer…"} className="input h-9 min-w-0 flex-1 text-sm" />
                  <SubmitButton className="h-9 px-3 text-xs">{q.askedById === userId ? "Send" : "Answer"}</SubmitButton>
                </ActionForm>
                {(q.askedById === userId || canAsk) && <form action={closeQuery}><input type="hidden" name="queryId" value={q.id} /><button className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 text-xs hover:bg-canvas"><CheckCircle2 className="size-3.5 text-emerald-600" /> Close</button></form>}
              </div>
            ) : canAsk && <form action={closeQuery} className="ml-9 mt-1"><input type="hidden" name="queryId" value={q.id} /><input type="hidden" name="op" value="reopen" /><button className="text-xs text-muted hover:text-ink">Reopen</button></form>}
          </div>
        ))}
        {canAsk && <AskForm entryId={entryId} />}
      </div>
    </Card>
  );
}

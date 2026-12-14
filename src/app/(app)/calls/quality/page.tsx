import { subDays } from "date-fns";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { callAgentScope, isCallSupervisor, outcome } from "@/lib/calls";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn, fmtDate } from "@/lib/utils";
import { saveCallReview } from "./actions";

export const metadata = { title: "Call quality" };

const POINTS = [["greeting", "Greeting & introduction"], ["needs", "Found what the client needs"], ["product", "Explained the project / offer"], ["nextStep", "Agreed a next step"]] as const;
const tone = (s: number) => (s >= 80 ? "text-emerald-700" : s >= 60 ? "text-amber-700" : "text-red-600");

/**
 * Calls → Quality. Supervisors get a few calls to review from each agent (connected calls from the last 3 days, with
 * the recording when there is one) and score them on four points; each agent's average shows who needs coaching.
 * Agents see the reviews of their own calls.
 */
export default async function CallQuality() {
  const viewer = await requirePermission("calls");
  const supervisor = isCallSupervisor(viewer);
  const only = supervisor ? await callAgentScope(viewer) : [viewer.id];
  const since = subDays(new Date(), 30);
  const [reviews, recentLogs] = await Promise.all([
    db.callReview.findMany({ where: { createdAt: { gte: since }, ...(only ? { agentId: { in: only } } : {}) }, orderBy: { createdAt: "desc" }, take: 200 }),
    supervisor ? db.callLog.findMany({
      where: { startedAt: { gte: subDays(new Date(), 3) }, channel: "phone", durationSec: { gte: 20 }, outcome: { in: ["interested", "callback", "not_interested", "inbound_answered", "manual_call"] }, ...(only ? { agentId: { in: only } } : {}) },
      orderBy: { startedAt: "desc" }, take: 400, select: { id: true, agentId: true, phone: true, outcome: true, durationSec: true, startedAt: true, recordingId: true, target: { select: { name: true } } },
    }) : [],
  ]);
  const reviewed = new Set(reviews.map((r) => r.logId));
  // Up to 3 calls per agent to review, recordings first.
  const perAgent = new Map<string, typeof recentLogs>();
  for (const l of [...recentLogs].sort((a, b) => Number(!!b.recordingId) - Number(!!a.recordingId))) {
    if (reviewed.has(l.id)) continue;
    const list = perAgent.get(l.agentId) ?? [];
    if (list.length < 3) perAgent.set(l.agentId, [...list, l]);
  }
  const names = new Map((await db.user.findMany({ where: { id: { in: [...new Set([...reviews.map((r) => r.agentId), ...reviews.map((r) => r.reviewerId), ...recentLogs.map((l) => l.agentId)])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const avg = new Map<string, { n: number; total: number }>();
  for (const r of reviews) { const a = avg.get(r.agentId) ?? { n: 0, total: 0 }; avg.set(r.agentId, { n: a.n + 1, total: a.total + r.score }); }
  const canListen = viewer.isSuperAdmin || can(viewer, "calls", "listen");

  return (
    <>
      <PageHeader title="Call quality" description={supervisor ? "Score a few calls from each agent every week (1 to 5 on four points). Agents are told their score and your note, and the averages show who needs coaching." : "Reviews of your calls by your supervisor."} />
      {avg.size > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[...avg].sort((a, b) => b[1].total / b[1].n - a[1].total / a[1].n).map(([id, a]) => (
            <Card key={id} className="p-4"><div className="truncate text-sm text-muted">{names.get(id) ?? "—"}</div><div className={cn("mt-1 text-3xl font-semibold tabular-nums", tone(a.total / a.n))}>{Math.round(a.total / a.n)}</div><div className="text-xs text-muted">{a.n} review{a.n === 1 ? "" : "s"} · 30 days</div></Card>
          ))}
        </div>
      )}

      {supervisor && (
        <section className="mb-8">
          <h2 className="mb-3 font-medium">To review</h2>
          {perAgent.size === 0 ? <Card><EmptyState title="Nothing new to review" description="Connected calls of 20 seconds or more from the last 3 days show up here." /></Card> : (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {[...perAgent.values()].flat().map((l) => (
                <Card key={l.id} className="p-4">
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span><b>{names.get(l.agentId)}</b> → {l.target?.name ?? l.phone}</span>
                    <span className="text-xs text-muted">{outcome(l.outcome)?.label ?? l.outcome} · {Math.round((l.durationSec ?? 0) / 60)} min · {fmtDate(l.startedAt)}</span>
                  </div>
                  {l.recordingId && canListen ? <audio controls preload="none" src={`/api/calls/recordings/${l.recordingId}`} className="mb-2 h-9 w-full" /> : <p className="mb-2 text-xs text-muted">{l.recordingId ? "Recording: needs the Listen permission." : "No recording: score it from what you heard live or from the notes."}</p>}
                  <ActionForm action={saveCallReview} className="space-y-2">
                    <input type="hidden" name="logId" value={l.id} />
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {POINTS.map(([k, label]) => (
                        <label key={k} className="flex items-center justify-between gap-2 rounded-lg bg-canvas/60 px-2.5 py-1.5 text-xs">
                          {label}
                          <select name={k} required defaultValue="" className="input h-8 w-16 text-center"><option value="" disabled>–</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select>
                        </label>
                      ))}
                    </div>
                    <input name="note" placeholder="Note for the agent (optional), e.g. ask about budget earlier" className="input h-9 w-full" />
                    <SubmitButton variant="secondary" pendingText="Saving…">Save review</SubmitButton>
                  </ActionForm>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      <h2 className="mb-3 font-medium">Recent reviews</h2>
      {reviews.length === 0 ? <Card><EmptyState title="No reviews yet" /></Card> : (
        <Card className="divide-y divide-line">
          {reviews.slice(0, 60).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className={cn("w-10 text-lg font-semibold tabular-nums", tone(r.score))}>{r.score}</span>
              <span className="min-w-0 flex-1"><b>{names.get(r.agentId)}</b> <span className="text-xs text-muted">· by {names.get(r.reviewerId) ?? "—"} · {fmtDate(r.createdAt)} · greeting {r.greeting}, needs {r.needs}, offer {r.product}, next step {r.nextStep}</span>{r.note && <span className="block text-xs">“{r.note}”</span>}</span>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

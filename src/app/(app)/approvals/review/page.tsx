import Link from "@/components/link";
import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { isHrAdmin } from "@/lib/permissions";
import { disabledFeatures } from "@/lib/features";
import { APPROVAL_TYPES } from "@/lib/hr-shared";
import { rejectFixAt, undoPlan } from "@/lib/approval-undo";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { undoWrongApproval } from "./actions";

export const metadata = { title: "Check approvals made by mistake" };

type SP = { show?: string; days?: string };

/**
 * HR / Super Admin: until 31 Dec 2026, pressing Reject in Approvals saved the request as Approved. This lists the
 * approvals made while that was live, the likely ones first (a reason was typed, which Reject asks for), and undoes
 * any of them: marked rejected, what the approval changed put back, the person told.
 */
export default async function ReviewApprovals({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  if (!isHrAdmin(user)) redirect("/no-access");
  if ((await disabledFeatures()).has("approvals-undo")) redirect("/approvals");
  const sp = await searchParams;
  const days = Math.min(Math.max(Number(sp.days) || 120, 7), 730);
  const fixAt = await rejectFixAt();
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db.approvalRequest.findMany({
    where: { status: "approved", decidedAt: { gte: since, ...(fixAt ? { lt: fixAt } : {}) } },
    include: { employee: { select: { id: true, fullName: true, code: true } }, actions: { include: { user: { select: { name: true } } }, orderBy: { createdAt: "asc" } } },
    orderBy: { decidedAt: "desc" }, take: 400,
  });
  // Reject asks for a reason; Approve doesn't. An approval with a typed reason was most likely meant as Reject.
  const withComment = (r: (typeof rows)[number]) => r.actions.some((a) => a.decision === "approved" && a.comment?.trim());
  const likely = rows.filter(withComment);
  const list = sp.show === "all" ? [...likely, ...rows.filter((r) => !withComment(r))] : likely;
  const plans = await Promise.all(list.map((r) => undoPlan(r)));
  const q = (extra: Partial<SP>) => `?${new URLSearchParams(Object.entries({ show: sp.show, days: sp.days, ...extra }).filter(([, v]) => v) as [string, string][]).toString()}`;

  return (
    <>
      <PageHeader title="Check approvals made by mistake"
        description={`Until the fix, pressing Reject in Approvals saved the request as Approved. ${fixAt ? `The fix went live on ${format(fixAt, "d MMM yyyy, h:mm a")}; approvals before then are listed.` : "The fix isn't live yet: every approval so far is listed."} Undo turns one into a rejection and puts back what it changed.`}
        actions={<Link href="/approvals?tab=all" className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm hover:bg-canvas">All requests</Link>} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href={q({ show: undefined })} className={cn("rounded-full border px-3 py-1", sp.show !== "all" ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>Likely meant to reject ({likely.length})</Link>
        <Link href={q({ show: "all" })} className={cn("rounded-full border px-3 py-1", sp.show === "all" ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>All approvals in that time ({rows.length})</Link>
        <span className="ml-auto text-muted">Last</span>
        {[30, 120, 365].map((d) => <Link key={d} href={q({ days: String(d) })} className={cn("rounded-full border px-3 py-1", days === d ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{d} days</Link>)}
      </div>
      <p className="mb-4 rounded-lg bg-canvas px-3 py-2 text-xs text-muted">&quot;Likely&quot; means the approver typed a reason. Reject asks for one, Approve doesn&apos;t, so these were most likely meant as rejections. Check with the approver if unsure: the others in &quot;All approvals&quot; may be real.</p>

      {!list.length ? <EmptyState title={sp.show === "all" ? "No approvals in this time" : "Nothing looks wrongly approved"} description={sp.show === "all" ? "Try a longer time." : "No approval in this time has a typed reason. Open All approvals to check the rest."} /> : (
        <div className="space-y-3">
          {list.map((r, i) => {
            const plan = plans[i]!;
            const appr = [...r.actions].reverse().find((a) => a.decision === "approved");
            return (
              <Card key={r.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium"><Link href={`/approvals?tab=all&open=${r.id}`} className="hover:underline">{r.title}</Link></p>
                    <p className="text-sm text-muted">{APPROVAL_TYPES[r.type] ?? r.type} · <Link href={`/hr/employees/${r.employee.id}`} className="hover:underline">{r.employee.fullName}</Link> ({r.employee.code}) · approved {r.decidedAt ? format(r.decidedAt, "d MMM yyyy, h:mm a") : ""}{appr?.user ? ` by ${appr.user.name}` : ""}</p>
                    {appr?.comment && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><b>Reason typed:</b> {appr.comment}</p>}
                  </div>
                  {withComment(r) && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">Likely meant to reject</span>}
                </div>
                <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                  <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Undo puts back</p>
                    {plan.auto.length ? <ul className="list-disc space-y-0.5 pl-5">{plan.auto.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="text-muted">Nothing by itself</p>}</div>
                  <div><p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Check by hand</p>
                    {plan.manual.length ? <ul className="list-disc space-y-0.5 pl-5 text-red-700">{plan.manual.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="text-muted">Nothing</p>}</div>
                </div>
                <ActionForm action={undoWrongApproval} review={false} className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <input type="hidden" name="id" value={r.id} />
                  <input name="reason" defaultValue={appr?.comment ?? ""} placeholder="Reason for the person (optional)" className="input h-9 min-w-0 flex-1" aria-label="Reason" />
                  <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" name="tell" value="1" defaultChecked className="size-4 accent-navy-900" /> Tell {r.employee.fullName.split(" ")[0]}</label>
                  <SubmitButton variant="danger" pendingText="Undoing…">Undo: make it rejected</SubmitButton>
                </ActionForm>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

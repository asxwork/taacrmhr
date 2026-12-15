import Link from "@/components/link";
import { ArrowRight, Bell, CheckCircle2, EyeOff, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { RELEASES, itemKey, releasesFor } from "@/lib/whats-new";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveWhatsNewItem, sendWhatsNewBell } from "./actions";

export const metadata = { title: "What's new" };

const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * Tutorials → What's new: every update in plain words. Staff see what's for them; a Super Admin sees everything,
 * who each item is for, how to check it works, who has seen each release, and can hide / reword items.
 */
export default async function WhatsNew() {
  const user = await requireUser();
  const off = await disabledFeatures();
  const admin = user.isSuperAdmin;
  const releases = await releasesFor(user, off, { all: admin });
  const [seen, active] = admin ? await Promise.all([
    db.whatsNewSeen.groupBy({ by: ["releaseId"], _count: true }),
    db.user.count({ where: { active: true } }),
  ]) : [[], 0];
  const seenBy = new Map(seen.map((s) => [s.releaseId, s._count]));

  return (
    <>
      <PageHeader eyebrow="Tutorials" title="What's new in AMS" description={admin ? "Everything shipped, newest first. You see every item, who it's for and how to check it; staff see only what's for them, once as a pop-up." : "The latest changes to AMS that you can use, newest first."} />
      <div className="mx-auto max-w-3xl space-y-8">
        {releases.map((r) => (
          <section key={r.id}>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-gold-700"><Sparkles className="size-3.5" /> {nice(r.date)}</p>
                <h2 className="text-lg font-semibold">{r.title}</h2>
              </div>
              {admin && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">Seen by {seenBy.get(r.id) ?? 0} of {active}</span>
                  <form action={sendWhatsNewBell}><input type="hidden" name="id" value={r.id} /><button className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 hover:bg-canvas"><Bell className="size-3.5" /> Send to bell</button></form>
                </div>
              )}
            </div>
            <Card className="divide-y divide-line">
              {r.items.map((i) => (
                <div key={i.id} className={cn("p-4", i.hidden && "bg-canvas/60 opacity-70")}>
                  <div className="flex flex-wrap items-start gap-2">
                    <p className="min-w-0 flex-1 font-semibold">{i.title}</p>
                    {admin && i.who && <span className="rounded-full bg-navy-900/[0.06] px-2 py-0.5 text-[11px] font-medium text-navy-900">For: {i.who}</span>}
                    {admin && i.hidden && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"><EyeOff className="size-3" /> Hidden from staff</span>}
                  </div>
                  <p className="mt-1 text-sm text-muted">{i.body}</p>
                  {i.href && <Link href={i.href} className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-navy-900 hover:underline">Open it <ArrowRight className="size-3.5" /></Link>}
                  {admin && i.check && (
                    <div className="mt-3 rounded-lg bg-emerald-50/70 p-3 text-sm">
                      <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-800"><CheckCircle2 className="size-3.5" /> How to check it works</p>
                      <ol className="list-decimal space-y-0.5 pl-5 text-emerald-950">{i.check.map((c) => <li key={c}>{c}</li>)}</ol>
                    </div>
                  )}
                  {admin && (
                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer text-xs text-muted hover:text-ink">Edit or hide for staff</summary>
                      <div className="mt-2 flex flex-wrap items-start gap-2">
                        <ActionForm action={saveWhatsNewItem} review={false} className="grid min-w-0 flex-1 gap-2">
                          <input type="hidden" name="key" value={itemKey(r, i)} />
                          <input name="title" defaultValue={i.title} className="input h-9" aria-label="Title" />
                          <textarea name="body" defaultValue={i.body} rows={3} className="input" aria-label="Text" />
                          <div><SubmitButton variant="secondary">Save words</SubmitButton></div>
                        </ActionForm>
                        <ActionForm action={saveWhatsNewItem} review={false}>
                          <input type="hidden" name="key" value={itemKey(r, i)} /><input type="hidden" name="op" value={i.hidden ? "show" : "hide"} />
                          <SubmitButton variant="secondary">{i.hidden ? "Show to staff" : "Hide from staff"}</SubmitButton>
                        </ActionForm>
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </Card>
          </section>
        ))}
        {!releases.length && <Card className="p-8 text-center text-sm text-muted">Nothing new for you yet.</Card>}
        <p className="text-center text-xs text-muted">{RELEASES.length} update{RELEASES.length === 1 ? "" : "s"} so far.</p>
      </div>
    </>
  );
}

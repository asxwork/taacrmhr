import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format, subDays } from "date-fns";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { disabledFeatures } from "@/lib/features";
import { isNight, leakReport, leakSettings } from "@/lib/leak-guard";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, PageHeader } from "@/components/ui";
import { saveLeakSettings } from "./actions";

export const metadata = { title: "Leak guard" };

const KIND: Record<string, string> = { view: "Opened lead", list: "Leads list", copy: "Copied", print: "Printed", phone_change: "Changed phone" };

/** Settings → Leak guard (Super Admin): who opened, copied or changed client data, and the alert limits. */
export default async function LeakGuardPage({ searchParams }: { searchParams: Promise<{ days?: string; user?: string }> }) {
  const me = await requireUser();
  if (!me.isSuperAdmin) redirect("/no-access");
  const off = await disabledFeatures();
  const sp = await searchParams;
  const days = [1, 7, 30, 90].includes(Number(sp.days)) ? Number(sp.days) : 7;
  const from = subDays(new Date(), days), to = new Date();
  const [s, rows] = await Promise.all([leakSettings(), leakReport(from, to)]);
  const who = sp.user ? await db.user.findUnique({ where: { id: sp.user }, select: { id: true, name: true } }) : null;
  const events = who ? await db.leakEvent.findMany({ where: { userId: who.id, createdAt: { gte: from } }, orderBy: { createdAt: "desc" }, take: 300 }) : [];
  const leads = who ? new Map((await db.lead.findMany({ where: { id: { in: [...new Set(events.map((e) => e.leadId).filter(Boolean) as string[])] } }, select: { id: true, name: true, ownerId: true, owner: { select: { name: true } } } })).map((l) => [l.id, l])) : new Map();
  const tone = (score: number) => (score >= 60 ? "red" : score >= 25 ? "amber" : "neutral") as "red" | "amber" | "neutral";
  const q = (o: Record<string, string | number | undefined>) => `?${new URLSearchParams(Object.entries({ days, ...o }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString()}`;

  return (
    <>
      <PageHeader title="Leak guard" description="Agents can't export leads. This watches the other ways client data can leave: many leads opened at once, night work, other agents' leads, copying, printing and swapped phone numbers. Super Admins aren't watched." />
      {off.has("leak-guard") && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">Leak guard is off, so nothing new is being recorded. Switch it on in <Link href="/settings/features" className="font-medium underline">Apps &amp; features</Link> (CRM → Leak guard).</p>}
      <div className="mb-3 flex flex-wrap gap-1.5 text-sm">
        {[1, 7, 30, 90].map((d) => <Link key={d} href={q({ days: d, user: sp.user })} className={`rounded-full border px-3 py-1 ${d === days ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas"}`}>{d === 1 ? "Today" : `Last ${d} days`}</Link>)}
      </div>
      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-line bg-canvas/60 text-left text-xs text-muted">
                <tr>{["Person", "Risk", "Leads opened", "Others' leads", "Busiest hour", "At night", "Copies", "Prints", "Phone changes", "List pages", "Exports"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.length === 0 && <tr><td colSpan={11} className="px-3 py-8 text-center text-muted">Nothing recorded in this period.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.userId} className={r.userId === who?.id ? "bg-sky-50/60" : undefined}>
                    <td className="px-3 py-2"><Link href={q({ user: r.userId })} className="font-medium hover:underline">{r.name}</Link></td>
                    <td className="whitespace-nowrap px-3 py-2"><Badge tone={tone(r.score)}>{r.score >= 60 ? "High" : r.score >= 25 ? "Check" : "Normal"} · {r.score}</Badge></td>
                    <td className="px-3 py-2 tabular-nums">{r.leads}</td>
                    <td className="px-3 py-2 tabular-nums">{r.notTheirs}</td>
                    <td className={`px-3 py-2 tabular-nums ${r.peakHour >= s.viewsPerHour ? "font-semibold text-red-700" : ""}`}>{r.peakHour}</td>
                    <td className={`px-3 py-2 tabular-nums ${r.night >= s.nightViews ? "font-semibold text-red-700" : ""}`}>{r.night}</td>
                    <td className="px-3 py-2 tabular-nums">{r.copies}</td>
                    <td className="px-3 py-2 tabular-nums">{r.prints}</td>
                    <td className={`px-3 py-2 tabular-nums ${r.phoneChanges ? "font-semibold text-amber-700" : ""}`}>{r.phoneChanges}</td>
                    <td className="px-3 py-2 tabular-nums">{r.lists}</td>
                    <td className="px-3 py-2 tabular-nums">{r.exports}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          {who && (
            <Card className="p-0">
              <div className="flex items-center gap-3 border-b border-line px-4 py-3">
                <h2 className="font-semibold">{who.name}: what they did</h2>
                <span className="text-xs text-muted">newest first, up to 300</span>
                <Link href={q({})} className="ml-auto text-sm text-muted hover:text-ink">Close</Link>
              </div>
              <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto text-sm">
                {events.length === 0 && <li className="px-4 py-6 text-center text-muted">Nothing in this period.</li>}
                {events.map((e) => {
                  const l = e.leadId ? leads.get(e.leadId) : null;
                  return (
                    <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2">
                      <span className="w-36 shrink-0 tabular-nums text-muted">{format(e.createdAt, "d MMM, h:mm a")}{isNight(e.createdAt, s) && <span className="ml-1" title="At night">🌙</span>}</span>
                      <span className={e.kind === "phone_change" ? "font-medium text-amber-700" : e.kind === "copy" || e.kind === "print" ? "font-medium" : ""}>{KIND[e.kind] ?? e.kind}</span>
                      {l && <Link href={`/crm/leads/${l.id}`} className="hover:underline">{l.name}</Link>}
                      {l && l.ownerId !== who.id && <span className="text-xs text-muted">({l.owner?.name ?? "no owner"}&apos;s lead)</span>}
                      {e.detail && <span className="text-xs text-muted">{e.detail}</span>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <Card className="h-fit max-w-xl p-5">
          <h2 className="mb-3 font-semibold">Alert me when someone…</h2>
          <ActionForm action={saveLeakSettings} className="space-y-3">
            <Field label="Opens this many leads in one hour"><input name="viewsPerHour" type="number" min={5} defaultValue={s.viewsPerHour} className="input w-28" /></Field>
            <Field label="Opens this many leads in a day"><input name="viewsPerDay" type="number" min={10} defaultValue={s.viewsPerDay} className="input w-28" /></Field>
            <Field label="Opens this many leads at night"><input name="nightViews" type="number" min={1} defaultValue={s.nightViews} className="input w-28" /></Field>
            <Field label="Copies from AMS this many times a day"><input name="copiesPerDay" type="number" min={1} defaultValue={s.copiesPerDay} className="input w-28" /></Field>
            <Field label="Night is from … to … (Pakistan time, 24h)">
              <div className="flex items-center gap-2"><input name="nightFrom" type="number" min={0} max={23} defaultValue={s.nightFrom} className="input w-20" /> to <input name="nightTo" type="number" min={0} max={23} defaultValue={s.nightTo} className="input w-20" /></div>
            </Field>
            <p className="text-xs text-muted">Each person and reason alerts at most once a day (notification and email to Super Admins). Records are kept 120 days. Phone number changes on a lead are always listed.</p>
            <SubmitButton>Save limits</SubmitButton>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}

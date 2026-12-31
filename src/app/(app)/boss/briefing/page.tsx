import { format } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { briefingText, ceoBriefing } from "@/lib/ceo-briefing";
import { fmtPKR } from "@/lib/crm-shared";
import { Card, PageHeader } from "@/components/ui";
import { CopyButton } from "@/components/copy-button";

export const metadata = { title: "Morning briefing" };

/** Yesterday on one screen for the owner: Super Admins and the Boss. */
export default async function BriefingPage() {
  const user = await requireUser();
  if (!user.isBoss && !user.isSuperAdmin) redirect("/no-access");
  if ((await disabledFeatures()).has("boss-briefing")) redirect("/boss");
  const b = await ceoBriefing();
  const text = briefingText(b);
  const tile = (label: string, value: string | number, sub?: string, tone = "") => (
    <Card className="p-4"><p className="text-xs text-muted">{label}</p><p className={`mt-1 text-2xl font-semibold ${tone}`}>{value}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</Card>
  );
  return (
    <>
      <PageHeader title={`Good morning — ${format(b.day, "EEEE d MMM")}`} description="Yesterday in one screen. It also comes to you every morning as a notification and email."
        actions={<div className="flex gap-2"><CopyButton text={text} label="Copy for WhatsApp" /><a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg border border-emerald-600/40 px-3 text-sm text-emerald-700 hover:bg-emerald-50">Send on WhatsApp</a></div>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tile("New leads", b.newLeads)}
        {tile("Calls", b.calls, `${b.connected} connected`)}
        {tile("Site visits · meetings", `${b.visits} · ${b.meetings}`)}
        {tile("Deals booked", b.booked.length, b.booked.length ? fmtPKR(b.booked.reduce((s, d) => s + d.value, 0)) : undefined)}
        {tile("Deals closed", b.won, b.commission ? `commission ${fmtPKR(b.commission)}` : undefined)}
        {tile("Cash in", fmtPKR(b.cashIn), undefined, "text-emerald-700")}
        {tile("Cash out", fmtPKR(b.cashOut), undefined, "text-red-700")}
        {tile("Net", fmtPKR(b.cashIn - b.cashOut), undefined, b.cashIn >= b.cashOut ? "text-emerald-700" : "text-red-700")}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Needs you today</h2>
          {b.problems.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{b.problems.map((p) => <li key={p}>{p}</li>)}</ul> : <p className="text-sm text-muted">Nothing waiting. 👍</p>}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Top agents</h2>
          {b.top.length ? b.top.map((t) => <p key={t.name} className="flex justify-between text-sm"><span>{t.name}</span><span className="text-muted">{t.calls} calls · {t.visits} visits{t.deals ? ` · ${t.deals} deals` : ""}</span></p>) : <p className="text-sm text-muted">No agent activity yesterday.</p>}
          {!!b.bottom.length && <><h3 className="mb-1 mt-3 text-sm font-semibold text-amber-800">Needs a push</h3>{b.bottom.map((t) => <p key={t.name} className="flex justify-between text-sm"><span>{t.name}</span><span className="text-muted">{t.calls} calls · {t.visits} visits</span></p>)}</>}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Deals booked</h2>
          {b.booked.length ? b.booked.map((d, i) => <p key={i} className="flex justify-between gap-2 text-sm"><span className="truncate">{d.title}</span><span className="shrink-0 text-muted">{d.agent} · {fmtPKR(d.value)}</span></p>) : <p className="text-sm text-muted">None yesterday.</p>}
        </Card>
      </div>
    </>
  );
}

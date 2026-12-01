import { notFound } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { CAMPAIGN_STATUS, campaignFormOptions, campaignStats, channelName, pkr } from "@/lib/marketing";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Drawer, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { ConfirmButton } from "@/components/confirm-button";
import { CopyReport } from "@/components/reports/copy-report";
import { CampaignForm } from "@/components/marketing/campaign-form";
import { addSpend, deleteSpend } from "../../actions";

export const metadata = { title: "Campaign · Marketing" };
const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** One campaign: real cost, the funnel (leads → contacted → visits → deals), the spend log and its leads. */
export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const user = await requirePermission("marketing");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const c = await db.mktCampaign.findUnique({ where: { id } });
  if (!c) notFound();
  const [stats, spends, platform, project, source] = await Promise.all([
    campaignStats([c]), db.mktSpend.findMany({ where: { campaignId: id }, orderBy: { date: "desc" } }),
    c.platformId ? db.mktPlatform.findUnique({ where: { id: c.platformId } }) : null,
    c.projectId ? db.project.findUnique({ where: { id: c.projectId }, select: { name: true } }) : null,
    c.sourceId ? db.leadSource.findUnique({ where: { id: c.sourceId }, select: { name: true } }) : null,
  ]);
  const s = stats.get(id)!;
  const leads = s.leadIds.length ? await db.lead.findMany({ where: { id: { in: s.leadIds.slice(0, 5000) } }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, name: true, createdAt: true, status: { select: { name: true } }, owner: { select: { name: true } } } }) : [];
  const canEdit = can(user, "marketing", "edit");
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const funnel = [["Leads", s.leads], ["Contacted", s.contacted], ["Visits", s.visits], ["Deals won", s.deals]] as const;
  const status = CAMPAIGN_STATUS.find(([k]) => k === c.status)?.[1] ?? c.status;
  const text = [
    `📊 *${c.name}*`, `${channelName(c.channel)} · ${fmt(c.startDate)} – ${c.endDate ? fmt(c.endDate) : "now"} · ${status}`, "",
    `💰 Real cost: ${pkr(s.cost)} (spend ${pkr(s.spend)} + tax/charges ${pkr(s.overhead)})${c.budget ? ` of ${pkr(c.budget)} budget` : ""}`,
    `👥 Leads: ${s.leads} · cost per lead ${pkr(s.cpl)}`, `📞 Contacted: ${s.contacted} (${pct(s.contacted, s.leads)}%) · junk ${s.junk}`,
    `🏠 Visits: ${s.visits} · 🤝 Deals: ${s.deals}${s.deals ? ` (${pkr(s.value)} value)` : ""}`,
    `📈 Return: ${s.roi == null ? "—" : `${Math.round(s.roi * 100)}%`} (commission ${pkr(s.commission)})`,
  ].join("\n");

  return (
    <>
      <PageHeader eyebrow="Marketing › Campaigns" title={c.name}
        description={`${channelName(c.channel)}${platform ? ` · ${platform.name}` : ""} · ${fmt(c.startDate)} – ${c.endDate ? fmt(c.endDate) : "running"}`}
        actions={<>
          <CopyReport target="campaign-snap" text={text} fileName={`Campaign ${c.name}`} />
          {canEdit && <LinkButton href="?edit=1" variant="secondary"><Pencil className="size-4" /> Edit</LinkButton>}
        </>} />

      <div id="campaign-snap" className="space-y-4">
        <div data-snap-only="" className="hidden"><p className="text-xl font-semibold">{c.name}</p><p className="text-sm text-muted">{channelName(c.channel)} · {fmt(c.startDate)} – {c.endDate ? fmt(c.endDate) : "now"}</p></div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Real cost</p><p className="mt-1 text-xl font-semibold tabular-nums">{pkr(s.cost)}</p><p className="text-xs text-muted">spend {pkr(s.spend)} + tax/charges {pkr(s.overhead)}</p>
            {c.budget ? <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"><div className={`h-full rounded-full ${s.cost > c.budget ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, pct(s.cost, c.budget))}%` }} /></div> : null}
          </Card>
          <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Cost per lead</p><p className="mt-1 text-xl font-semibold tabular-nums">{pkr(s.cpl)}</p><p className="text-xs text-muted">{s.leads} leads</p></Card>
          <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Cost per deal</p><p className="mt-1 text-xl font-semibold tabular-nums">{pkr(s.cpd)}</p><p className="text-xs text-muted">{s.deals} won · {pkr(s.value)} value</p></Card>
          <Card className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">Return</p><p className={`mt-1 text-xl font-semibold tabular-nums ${s.roi == null ? "" : s.roi >= 0 ? "text-emerald-700" : "text-red-600"}`}>{s.roi == null ? "—" : `${Math.round(s.roi * 100)}%`}</p><p className="text-xs text-muted">{s.deals ? `commission ${pkr(s.commission)}` : "no deals won yet"}</p></Card>
        </div>

        <Card className="p-5">
          <p className="mb-3 font-semibold">Funnel</p>
          <div className="space-y-2.5">
            {funnel.map(([k, v], i) => (
              <div key={k} className="flex items-center gap-3 text-sm">
                <span className="w-24 shrink-0 text-muted">{k}</span>
                <div className="h-7 flex-1 overflow-hidden rounded-lg bg-canvas"><div className="flex h-full items-center rounded-lg bg-gradient-to-r from-pink-500 to-rose-600 px-2 text-xs font-semibold text-white" style={{ width: `${v ? Math.max(6, pct(v, s.leads || 1)) : 0}%`, padding: v ? undefined : 0 }}>{v || ""}</div></div>
                <span className="w-12 shrink-0 text-right text-xs text-muted">{i ? `${pct(v, s.leads)}%` : ""}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-muted">Leads counted: created {fmt(c.startDate)} – {c.endDate ? fmt(c.endDate) : "today"}{source ? ` · source ${source.name}` : ""}{project ? ` · project ${project.name}` : ""}{c.matchText ? ` · words "${c.matchText}"` : ""}. Junk: {s.junk} ({pct(s.junk, s.leads)}%).</p>
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Card className="p-5 lg:col-span-2">
          <p className="mb-3 font-semibold">Spend log</p>
          {canEdit && (
            <ActionForm action={addSpend} className="mb-3 flex flex-wrap gap-2">
              <input type="hidden" name="campaignId" value={c.id} />
              <input name="amount" inputMode="decimal" required placeholder="Amount" aria-label="Amount" className="input h-9 w-28" />
              <input type="date" name="date" aria-label="Date" className="input h-9 w-36" />
              <input name="note" placeholder="Note" aria-label="Note" className="input h-9 min-w-0 flex-1" />
              <SubmitButton className="h-9 px-3 text-xs">Add</SubmitButton>
            </ActionForm>
          )}
          {!spends.length ? <p className="text-sm text-muted">No spend added yet. Add what the Ads Manager shows as spent (weekly or at the end).</p> : (
            <ul className="divide-y divide-line text-sm">
              {spends.map((x) => (
                <li key={x.id} className="flex items-center gap-2 py-2">
                  <span className="w-24 shrink-0 text-xs text-muted">{fmt(x.date)}</span><span className="min-w-0 flex-1 truncate text-muted">{x.note}</span>
                  <span className="font-medium tabular-nums">{pkr(x.amount)}</span>
                  {canEdit && <form action={deleteSpend}><input type="hidden" name="id" value={x.id} /><ConfirmButton message="Remove this spend?" title="Remove" className="rounded p-1 text-muted hover:text-red-600"><Trash2 className="size-3.5" /></ConfirmButton></form>}
                </li>
              ))}
            </ul>
          )}
          {c.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-canvas p-3 text-sm text-muted">{c.notes}</p>}
        </Card>

        <Card className="overflow-hidden lg:col-span-3">
          <p className="px-5 pt-5 font-semibold">Leads <span className="font-normal text-muted">({s.leads}{s.leads > 40 ? ", newest 40" : ""})</span></p>
          {!leads.length ? <EmptyState title="No leads matched" description="Check the dates, source, project and words on the campaign." /> : (
            <ul className="mt-2 divide-y divide-line text-sm">
              {leads.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-5 py-2">
                  <Link href={`/crm/leads/${l.id}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{l.name}</Link>
                  <Badge>{l.status.name}</Badge>
                  <span className="hidden w-28 truncate text-xs text-muted sm:block">{l.owner?.name ?? "Unassigned"}</span>
                  <span className="w-16 text-right text-xs text-muted">{l.createdAt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {sp.edit && canEdit && (
        <Drawer title="Edit campaign" closeHref={`/marketing/campaigns/${c.id}`}>
          <CampaignForm c={c} {...await campaignFormOptions()} canDelete={can(user, "marketing", "delete")} />
        </Drawer>
      )}
    </>
  );
}

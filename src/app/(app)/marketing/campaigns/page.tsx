import { Download, Plus } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { CAMPAIGN_STATUS, campaignFormOptions, campaignStats, channelName, pkr } from "@/lib/marketing";
import { Badge, Card, Drawer, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { CampaignForm } from "@/components/marketing/campaign-form";

export const metadata = { title: "Campaigns · Marketing" };
const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const TONE = { planned: "neutral", active: "green", paused: "amber", done: "navy" } as const;

/** Marketing → Campaigns: every campaign with its real cost (tax and charges included), leads, visits, deals and return. */
export default async function CampaignsPage({ searchParams }: { searchParams: Promise<{ new?: string; status?: string }> }) {
  const user = await requirePermission("marketing");
  const sp = await searchParams;
  const campaigns = await db.mktCampaign.findMany({ where: sp.status ? { status: sp.status } : {}, orderBy: [{ startDate: "desc" }] });
  const [stats, platforms] = await Promise.all([campaignStats(campaigns), db.mktPlatform.findMany({ select: { id: true, name: true } })]);
  const sum = [...stats.values()].reduce((a, s) => ({ cost: a.cost + s.cost, leads: a.leads + s.leads, deals: a.deals + s.deals, commission: a.commission + s.commission }), { cost: 0, leads: 0, deals: 0, commission: 0 });

  return (
    <>
      <PageHeader eyebrow="Marketing" title="Campaigns" description="Cost per lead and return for every campaign, with the platform's tax and bank charges included in the cost."
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a file download, not a page */}
          <a href="/api/export/marketing" className="inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas"><Download className="size-4" /> Excel</a>
          {can(user, "marketing", "create") && <LinkButton href="?new=1"><Plus className="size-4" /> New campaign</LinkButton>}
        </>} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Real cost", pkr(sum.cost)], ["Leads", sum.leads.toLocaleString()], ["Cost per lead", sum.leads ? pkr(sum.cost / sum.leads) : "—"], ["Deals · return", `${sum.deals} · ${sum.cost ? `${Math.round(((sum.commission - sum.cost) / sum.cost) * 100)}%` : "—"}`]].map(([k, v]) => (
          <Card key={k} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p></Card>
        ))}
      </div>

      <div className="mb-3 flex flex-wrap gap-1.5 text-sm">
        {[["", "All"], ...CAMPAIGN_STATUS].map(([k, v]) => (
          <Link key={k} href={k ? `?status=${k}` : "/marketing/campaigns"} className={`rounded-full border px-3 py-1 ${(sp.status ?? "") === k ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-surface hover:bg-canvas"}`}>{v}</Link>
        ))}
      </div>

      <Card className="overflow-hidden">
        {!campaigns.length ? <EmptyState title="No campaigns yet" description="Add each ad campaign with its dates, source and project; AMS counts its leads, visits and deals from the CRM." /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="th border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Campaign</th><th className="px-3 py-2.5 text-right font-medium">Real cost</th><th className="px-3 py-2.5 text-right font-medium">Leads</th>
                <th className="px-3 py-2.5 text-right font-medium">Cost / lead</th><th className="px-3 py-2.5 text-right font-medium">Contacted</th><th className="px-3 py-2.5 text-right font-medium">Junk</th>
                <th className="px-3 py-2.5 text-right font-medium">Visits</th><th className="px-3 py-2.5 text-right font-medium">Deals</th><th className="px-3 py-2.5 text-right font-medium">Return</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {campaigns.map((c) => {
                  const s = stats.get(c.id)!;
                  const pct = (n: number) => (s.leads ? `${Math.round((n / s.leads) * 100)}%` : "—");
                  return (
                    <tr key={c.id} className="hover:bg-canvas/60">
                      <td className="px-4 py-2.5">
                        <Link href={`/marketing/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                          <Badge tone={TONE[c.status as keyof typeof TONE] ?? "neutral"}>{CAMPAIGN_STATUS.find(([k]) => k === c.status)?.[1] ?? c.status}</Badge>
                          {channelName(c.channel)} · {fmt(c.startDate)}{c.endDate ? ` – ${fmt(c.endDate)}` : " – now"}
                          {c.platformId && <> · {platforms.find((p) => p.id === c.platformId)?.name}</>}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        <span className="font-semibold">{pkr(s.cost)}</span>
                        {c.budget ? <span className="block text-xs text-muted">of {pkr(c.budget)}</span> : null}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{s.leads}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{pkr(s.cpl)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.contacted} <span className="text-xs text-muted">{pct(s.contacted)}</span></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.junk} <span className="text-xs text-muted">{pct(s.junk)}</span></td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.visits}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{s.deals}</td>
                      <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${s.roi == null ? "text-muted" : s.roi >= 0 ? "text-emerald-700" : "text-red-600"}`}>{s.roi == null ? "—" : `${Math.round(s.roi * 100)}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="mt-2 text-xs text-muted">Real cost = spend + the ad account&apos;s share of tax and bank charges. Return = (commission from won deals − real cost) ÷ real cost.</p>

      {sp.new && can(user, "marketing", "create") && (
        <Drawer title="New campaign" closeHref="/marketing/campaigns">
          <CampaignForm {...await campaignFormOptions()} />
        </Drawer>
      )}
    </>
  );
}

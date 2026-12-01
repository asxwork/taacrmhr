import { redirect } from "next/navigation";
import { ArrowRight, Images, Megaphone, Target, Wallet } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { campaignStats, channelName, pkr, platformBalances } from "@/lib/marketing";
import { Badge, Card, PageHeader } from "@/components/ui";

export const metadata = { title: "Marketing" };

/** Marketing dashboard: this month's real ad cost and cost per lead, ad account balances, campaigns, posts and library. */
export default async function MarketingHome() {
  const user = await requireUser();
  if (!can(user, "marketing")) redirect("/marketing/posts");
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1), to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
  const [running, wallets, posts, users, library, monthTops] = await Promise.all([
    db.mktCampaign.findMany({ where: { OR: [{ status: "active" }, { endDate: { gte: from } }, { endDate: null }] }, orderBy: { startDate: "desc" }, take: 30 }),
    platformBalances(),
    db.mktPost.findMany({ orderBy: { createdAt: "desc" }, take: 3 }),
    db.user.count({ where: { active: true } }),
    db.mktCreative.count({ where: { archived: false } }),
    db.mktTopUp.aggregate({ where: { date: { gte: from, lte: to } }, _sum: { total: true, tax: true, charges: true } }),
  ]);
  const [month, acks] = await Promise.all([
    campaignStats(running, { from, to }),
    posts.length ? db.mktPostAck.groupBy({ by: ["postId"], where: { postId: { in: posts.map((p) => p.id) } }, _count: { doneAt: true, seenAt: true } }) : [],
  ]);
  const m = [...month.values()].reduce((a, s) => ({ cost: a.cost + s.cost, leads: a.leads + s.leads, visits: a.visits + s.visits, deals: a.deals + s.deals }), { cost: 0, leads: 0, visits: 0, deals: 0 });
  const top = running.map((c) => ({ c, s: month.get(c.id)! })).filter((x) => x.s.leads || x.s.cost).sort((a, b) => b.s.leads - a.s.leads).slice(0, 6);
  const low = wallets.filter((w) => w.active && w.credit > 0 && w.balance < w.credit * 0.1);
  const monthName = now.toLocaleDateString("en-GB", { month: "long" });

  return (
    <>
      <PageHeader eyebrow="Marketing" title="Dashboard" description={`${monthName}: what the ads really cost, what they brought in, and what's next.`} />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[["Real ad cost", pkr(m.cost), "spend + tax + charges"], ["Leads from campaigns", m.leads.toLocaleString(), ""], ["Cost per lead", m.leads ? pkr(m.cost / m.leads) : "—", ""], ["Visits · deals", `${m.visits} · ${m.deals}`, ""], ["Paid to platforms", pkr(monthTops._sum.total ?? 0), `tax ${pkr(monthTops._sum.tax ?? 0)} · charges ${pkr(monthTops._sum.charges ?? 0)}`]].map(([k, v, h]) => (
          <Card key={k} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p>{h && <p className="mt-0.5 text-xs text-muted">{h}</p>}</Card>
        ))}
      </div>

      {low.length > 0 && (
        <Link href="/marketing/accounts" className="mb-4 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 hover:bg-red-100">
          <Wallet className="size-5 shrink-0" /><span className="flex-1">Low balance: {low.map((w) => `${w.name} (${pkr(w.balance)})`).join(", ")}. Top up before the ads stop.</span><ArrowRight className="size-4" />
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between"><p className="flex items-center gap-2 font-semibold"><Target className="size-4 text-pink-600" /> Campaigns this month</p><Link href="/marketing/campaigns" className="text-sm text-muted hover:text-ink">All →</Link></div>
          {!top.length ? <p className="py-6 text-center text-sm text-muted">No campaign results this month yet. <Link href="/marketing/campaigns?new=1" className="font-medium text-navy-900 hover:underline">Add a campaign</Link></p> : (
            <div className="divide-y divide-line">
              {top.map(({ c, s }) => (
                <Link key={c.id} href={`/marketing/campaigns/${c.id}`} className="flex items-center gap-3 py-2.5 text-sm hover:bg-canvas/50">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="text-xs text-muted">{channelName(c.channel)}</span></span>
                  <span className="w-16 text-right"><b className="tabular-nums">{s.leads}</b><span className="block text-[11px] text-muted">leads</span></span>
                  <span className="w-24 text-right"><b className="tabular-nums">{pkr(s.cpl)}</b><span className="block text-[11px] text-muted">per lead</span></span>
                  <span className="hidden w-24 text-right sm:block"><b className="tabular-nums">{pkr(s.cost)}</b><span className="block text-[11px] text-muted">real cost</span></span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between"><p className="flex items-center gap-2 font-semibold"><Wallet className="size-4 text-pink-600" /> Ad accounts</p><Link href="/marketing/accounts" className="text-sm text-muted hover:text-ink">Open →</Link></div>
          {!wallets.length ? <p className="text-sm text-muted">No ad accounts yet. <Link href="/marketing/accounts?account=new" className="font-medium text-navy-900 hover:underline">Add one</Link></p> : (
            <ul className="space-y-2.5 text-sm">
              {wallets.filter((w) => w.active).map((w) => (
                <li key={w.id} className="flex items-center justify-between gap-2"><span className="truncate">{w.name}</span><span className={`font-semibold tabular-nums ${w.balance < 0 ? "text-red-600" : ""}`}>{pkr(w.balance)}</span></li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between"><p className="flex items-center gap-2 font-semibold"><Megaphone className="size-4 text-pink-600" /> Latest posts</p><Link href="/marketing/posts" className="text-sm text-muted hover:text-ink">Post reminders →</Link></div>
          {!posts.length ? <p className="text-sm text-muted">Paste the link of your next post and everyone gets a reminder to like and share it.</p> : (
            <ul className="space-y-3">
              {posts.map((p) => {
                const a = acks.find((x) => x.postId === p.id)?._count;
                const pct = users ? Math.round(((a?.doneAt ?? 0) / users) * 100) : 0;
                return (
                  <li key={p.id} className="text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{p.title}</span><Badge tone={pct >= 50 ? "green" : "amber"}>{a?.doneAt ?? 0} shared · {a?.seenAt ?? 0} saw</Badge></div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Link href="/marketing/library" className="card flex items-center gap-4 rounded-xl border border-line bg-surface p-5 hover:bg-canvas/50">
          <span className="flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-pink-500 to-rose-700 text-white"><Images className="size-6" /></span>
          <span className="flex-1"><span className="block font-semibold">Creative library</span><span className="text-sm text-muted">{library} item{library === 1 ? "" : "s"} for everyone to download & share</span></span>
          <ArrowRight className="size-4 text-muted" />
        </Link>
      </div>
    </>
  );
}

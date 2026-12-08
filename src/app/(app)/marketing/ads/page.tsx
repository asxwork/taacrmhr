import Link from "@/components/link";
import { formatDistanceToNowStrict } from "date-fns";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { can, requirePermission } from "@/lib/permissions";
import { metaAdsReport, metaConfig, PERIODS, type Period } from "@/lib/meta-ads";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { disconnectMetaAds, refreshMetaAds, saveMetaAds } from "./actions";

export const metadata = { title: "Ads live · Marketing" };
export const dynamic = "force-dynamic";

const money = (n: number | null | undefined, cur = "PKR") => (n == null ? "—" : `${cur === "PKR" ? "Rs" : cur} ${Math.round(n).toLocaleString("en-PK")}`);
const STATUS: Record<string, [string, "green" | "amber" | "neutral" | "red"]> = {
  ACTIVE: ["Running", "green"], PAUSED: ["Paused", "neutral"], CAMPAIGN_PAUSED: ["Paused", "neutral"], ADSET_PAUSED: ["Ad sets paused", "neutral"],
  IN_PROCESS: ["Starting", "amber"], WITH_ISSUES: ["Has issues", "red"], PENDING_REVIEW: ["In review", "amber"], DISAPPROVED: ["Rejected", "red"], ARCHIVED: ["Archived", "neutral"], DELETED: ["Deleted", "neutral"],
};

/**
 * Marketing → Ads live: the connected Meta ad accounts like Ads Manager, as a report — what's running, spend,
 * leads, cost per lead (Meta's count and the leads that really reached AMS), CTR, CPC and the account balance.
 */
export default async function AdsLivePage({ searchParams }: { searchParams: Promise<{ p?: string; all?: string }> }) {
  const user = await requirePermission("marketing");
  const sp = await searchParams;
  const period = (PERIODS.some((p) => p.key === sp.p) ? sp.p : "today") as Period;
  const showAll = sp.all === "1";
  const cfg = await metaConfig();
  const report = await metaAdsReport(period).catch(() => null);
  const canEdit = can(user, "marketing", "edit");
  const totals = report ? report.accounts.reduce((a, r) => ({ spend: a.spend + r.spend, leads: a.leads + r.leads, ams: a.ams + r.amsLeads, running: a.running + r.activeCampaigns, clicks: a.clicks + r.clicks, impressions: a.impressions + r.impressions }), { spend: 0, leads: 0, ams: 0, running: 0, clicks: 0, impressions: 0 }) : null;
  const href = (p: Period, all = showAll) => `/marketing/ads?p=${p}${all ? "&all=1" : ""}`;

  return (
    <>
      <PageHeader eyebrow="Marketing" title="Ads live" description="Your Meta ad accounts as a report: what is running, spend, leads and cost per lead — Meta's count and the leads that actually reached AMS."
        actions={report && <form action={refreshMetaAds}><button className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas"><RefreshCw className="size-4" /> Refresh</button></form>} />

      {!report ? (
        <EmptyState title="Connect your Meta ad accounts" description="Paste a Meta System User access token with the ads_read permission below. AMS then reads your running ads, spend and leads every 10 minutes — nothing is changed in Meta." />
      ) : (<>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="flex overflow-x-auto rounded-lg bg-black/5 p-0.5">
            {PERIODS.map((p) => <Link key={p.key} href={href(p.key)} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", period === p.key ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{p.label}</Link>)}
          </div>
          <Link href={href(period, !showAll)} className="rounded-lg px-3 py-1.5 text-sm text-muted hover:bg-canvas hover:text-ink">{showAll ? "Running only" : "Show paused with spend too"}</Link>
          <span className="ml-auto text-xs text-muted">Updated {formatDistanceToNowStrict(report.at, { addSuffix: true })} · refreshes every 10 minutes</span>
        </div>

        {totals && (
          <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-6">
            {([
              ["Spend", money(totals.spend), `${report.accounts.length} account${report.accounts.length === 1 ? "" : "s"}`],
              ["Running campaigns", totals.running, "live now"],
              ["Leads (Meta)", totals.leads.toLocaleString(), totals.leads ? `${money(totals.spend / totals.leads)} per lead` : "—"],
              ["Leads in AMS", totals.ams.toLocaleString(), totals.ams ? `${money(totals.spend / totals.ams)} per lead` : "matched by campaign name"],
              ["Clicks", totals.clicks.toLocaleString(), totals.impressions ? `CTR ${((totals.clicks / totals.impressions) * 100).toFixed(2)}%` : "—"],
              ["Impressions", totals.impressions.toLocaleString(), totals.impressions ? `${money((totals.spend / totals.impressions) * 1000)} per 1,000` : "—"],
            ] as const).map(([k, v, sub]) => (
              <Card key={k} className="p-4"><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p><p className="mt-0.5 text-xs text-muted">{sub}</p></Card>
            ))}
          </div>
        )}

        <div className="space-y-5">
          {report.accounts.map((a) => (
            <Card key={a.id} className="overflow-hidden">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-3">
                <h2 className="font-semibold">{a.name}</h2>
                <Badge tone={a.status === "Active" ? "green" : "amber"}>{a.status}</Badge>
                <span className="text-xs text-muted">act_{a.id}</span>
                <span className="ml-auto text-sm text-muted">{a.balance != null && <>Balance due <b className="text-ink">{money(a.balance, a.currency)}</b> · </>}spend {money(a.spend, a.currency)} · {a.leads} leads{a.leads ? ` · ${money(a.spend / a.leads, a.currency)} CPL` : ""}</span>
              </div>
              {a.error ? <p className="flex items-start gap-2 px-4 py-3 text-sm text-red-700"><AlertTriangle className="mt-0.5 size-4 shrink-0" />{a.error}</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[980px] text-sm">
                    <thead><tr className="th text-left text-xs text-muted"><th className="px-4 py-2 font-medium">Campaign</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2 text-right font-medium">Budget</th><th className="px-3 py-2 text-right font-medium">Spend</th><th className="px-3 py-2 text-right font-medium">Leads</th><th className="px-3 py-2 text-right font-medium">CPL</th><th className="px-3 py-2 text-right font-medium">In AMS</th><th className="px-3 py-2 text-right font-medium">Real CPL</th><th className="px-3 py-2 text-right font-medium">CTR</th><th className="px-3 py-2 text-right font-medium">CPC</th><th className="px-3 py-2 text-right font-medium">Reach</th></tr></thead>
                    <tbody className="divide-y divide-line">
                      {a.campaigns.filter((c) => showAll || c.status === "ACTIVE").map((c) => {
                        const [label, tone] = STATUS[c.status] ?? [c.status.toLowerCase(), "neutral" as const];
                        return (
                          <tr key={c.id} className="hover:bg-canvas/60">
                            <td className="max-w-[22rem] px-4 py-2"><span className="line-clamp-2 font-medium">{c.name}</span>{c.objective && <span className="text-xs text-muted">{c.objective.replace(/^OUTCOME_/, "").toLowerCase()}</span>}</td>
                            <td className="px-3 py-2"><Badge tone={tone}>{label}</Badge></td>
                            <td className="px-3 py-2 text-right tabular-nums text-muted">{c.dailyBudget ? `${money(c.dailyBudget, a.currency)}/day` : c.lifetimeBudget ? `${money(c.lifetimeBudget, a.currency)} total` : "ad sets"}</td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(c.spend, a.currency)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{c.leads || "—"}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{money(c.cpl, a.currency)}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{c.amsLeads ? <Link href={`/crm/leads?campaign=${encodeURIComponent(c.name)}`} className="hover:underline">{c.amsLeads}</Link> : "—"}</td>
                            <td className={cn("px-3 py-2 text-right tabular-nums", c.amsCpl && c.cpl && c.amsCpl > c.cpl * 1.5 ? "font-semibold text-amber-700" : "")}>{money(c.amsCpl, a.currency)}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-muted">{c.ctr ? `${c.ctr.toFixed(2)}%` : "—"}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-muted">{c.cpc ? money(c.cpc, a.currency) : "—"}</td>
                            <td className="px-3 py-2 text-right tabular-nums text-muted">{c.reach ? c.reach.toLocaleString() : "—"}</td>
                          </tr>
                        );
                      })}
                      {!a.campaigns.some((c) => showAll || c.status === "ACTIVE") && <tr><td colSpan={11} className="px-4 py-6 text-center text-muted">Nothing running in this account.</td></tr>}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">“In AMS” counts leads whose campaign matches the Meta campaign name (set by the lead forms / API). “Real CPL” = spend ÷ leads in AMS; amber when it is much higher than Meta&apos;s CPL (leads lost on the way).</p>
      </>)}

      {canEdit && (
        <Card className="mt-6 p-4">
          <h2 className="font-medium">Meta connection</h2>
          <p className="mb-3 text-xs text-muted">In Meta Business Settings → Users → System users: add a system user, give it the ad accounts (View performance), then Generate token with <b>ads_read</b>. Paste it here; it is stored locked and never shown again.{cfg.fromServer && " A token is also set on the server (META_ADS_TOKEN) and is used."}</p>
          <ActionForm action={saveMetaAds} className="space-y-3">
            <input name="token" type="password" autoComplete="off" placeholder={cfg.token ? "Connected — paste a new token to replace it" : "Meta access token"} className="input" />
            <input name="accounts" defaultValue={cfg.accounts.join(", ")} placeholder="Ad account IDs (optional — empty shows every account the token can see)" className="input" />
            <div className="flex flex-wrap items-center gap-2">
              <SubmitButton>{cfg.token ? "Save" : "Connect"}</SubmitButton>
              {cfg.token && !cfg.fromServer && <button formAction={disconnectMetaAds} className="h-9 rounded-lg px-3 text-sm text-red-600 hover:bg-red-50">Disconnect</button>}
            </div>
          </ActionForm>
        </Card>
      )}
    </>
  );
}

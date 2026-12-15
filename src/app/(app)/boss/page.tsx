import Link from "@/components/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { requireUser } from "@/lib/auth";
import { PERIODS, resolvePeriod } from "@/lib/reports";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui";
import { hrefWith } from "@/components/crm/bits";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { bossLinks } from "./links";
import { disabledFeatures } from "@/lib/features";
import { BossOverview } from "./overview";
import { BossCrmReport } from "./crm-report";
import { BossHrReport } from "./hr-report";
import { BossAgentReport } from "./agent-report";
import { BossFinanceReport } from "./finance-report";
import { BossLive } from "./live";
import { BossReportsTab } from "./reports-tab";
import { can } from "@/lib/permissions";
import { Tv } from "lucide-react";
import { CopyLink } from "@/components/copy-link";
import { APP_URL } from "@/lib/notify";
import { renewTvLink } from "./tv-actions";

export const metadata = { title: "Boss dashboard" };

type SP = { tab?: string; period?: string; from?: string; to?: string; agent?: string };
const TABS = [["live", "Live"], ["overview", "Overview"], ["finance", "Finance"], ["crm", "CRM report"], ["agent", "Agent detail"], ["hr", "HR report"], ["reports", "Daily reports"]] as const;

/** The owner's view of the business: an overview, and separate detailed CRM and HR reports for any period. */
export default async function BossPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  if (!user.isBoss && !user.isSuperAdmin) redirect("/no-access");
  const sp = await searchParams;
  // Report tabs switched off in Settings → Apps & features (or whose whole app is off) disappear.
  const off = await disabledFeatures();
  const tabs = TABS.filter(([t]) => t === "overview" || t === "live" || !(off.has(`boss-${t}`) || off.has(t === "reports" ? "me-dayreport" : `app-${t === "agent" ? "crm" : t}`)))
    .filter(([t]) => t !== "finance" || can(user, "finance.boss") || user.isSuperAdmin);
  const tab = tabs.some(([t]) => t === sp.tab) ? sp.tab! : "live";
  const { from, to } = resolvePeriod(sp.period, sp.from, sp.to);
  const links = await bossLinks(from, to);
  const keep = { period: sp.period, from: sp.from, to: sp.to };
  const tvOn = !off.has("boss-tv");
  const tvUrl = tvOn ? `${APP_URL().replace(/\/$/, "")}/tv?key=${await (await import("@/lib/boss-tv")).tvKey(true)}` : null;

  return (
    <>
      <PageHeader title="Boss dashboard" description={tab === "live" ? "What's happening today" : `${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}`}
        actions={tvUrl ? (
          <div className="flex flex-wrap items-center gap-2">
            <a href="/tv" target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800"><Tv className="size-4" /> Boss TV</a>
            <CopyLink url={tvUrl} label="Copy TV link" />
            <form action={renewTvLink}><button className="h-9 rounded-lg px-2 text-xs text-muted hover:text-ink" title="Make a new TV link; the old one stops working">New link</button></form>
          </div>
        ) : undefined} />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
          {tabs.map(([t, label]) => (
            <Link key={t} href={hrefWith("/boss", keep, { tab: t === "live" ? undefined : t })} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", tab === t ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{label}</Link>
          ))}
        </div>
        {tab !== "live" && <AutoFilterForm className="flex flex-wrap items-end gap-2 sm:ml-auto">
          {sp.tab && <input type="hidden" name="tab" value={sp.tab} />}
          <select name="period" defaultValue={sp.period ?? "month"} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="Period">
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          {sp.period === "custom" && (<>
          <input type="date" name="from" defaultValue={sp.period === "custom" ? sp.from : ""} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="From (custom)" />
          <input type="date" name="to" defaultValue={sp.period === "custom" ? sp.to : ""} className="input h-9 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="To (custom)" />
          </>)}
        </AutoFilterForm>}
      </div>

      {tab === "live" ? <BossLive money={tabs.some(([t]) => t === "finance")} hr={!off.has("app-hr")} />
        : tab === "finance" ? <BossFinanceReport from={from} to={to} />
        : tab === "crm" ? <BossCrmReport user={user} from={from} to={to} links={links} />
        : tab === "agent" ? <BossAgentReport from={from} to={to} agentId={sp.agent} keep={keep} />
        : tab === "hr" ? <BossHrReport user={user} from={from} to={to} />
        : tab === "reports" ? <BossReportsTab from={from} to={to} />
        : <BossOverview user={user} from={from} to={to} links={links} money={tabs.some(([t]) => t === "finance")} />}
    </>
  );
}

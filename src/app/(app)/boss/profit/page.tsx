import Link from "@/components/link";
import { format, subDays } from "date-fns";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { agentProfit } from "@/lib/agent-profit";
import { fmtPKR } from "@/lib/crm-shared";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import { saveOverhead } from "./actions";

export const metadata = { title: "Profit per agent" };

export default async function ProfitPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const user = await requireUser();
  if (!user.isBoss && !user.isSuperAdmin) redirect("/no-access");
  if ((await disabledFeatures()).has("boss-profit")) redirect("/boss");
  const m = [1, 3, 6, 12].includes(Number((await searchParams).m)) ? Number((await searchParams).m) : 3;
  const p = await agentProfit(m);
  const money = (v: number) => fmtPKR(Math.round(v));
  return (
    <>
      <PageHeader title="Cost & profit per agent" description={`${format(p.from, "d MMM yyyy")} – ${format(subDays(p.to, 1), "d MMM yyyy")}. Commission on deals closed, against salary, their commission share, their share of ad spend (by leads they got) and a monthly overhead per seat.`} />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {[1, 3, 6, 12].map((x) => <Link key={x} href={`/boss/profit?m=${x}`} className={cn("rounded-full border px-3 py-1", m === x ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{x === 1 ? "This month" : `${x} months`}</Link>)}
        <ActionForm action={saveOverhead} review={false} className="ml-auto flex items-center gap-2">
          <span className="text-muted">Overhead per agent / month</span>
          <input name="overhead" defaultValue={p.overhead || ""} placeholder="phone, fuel, desk" className="input h-9 w-36" />
          <SubmitButton variant="secondary">Save</SubmitButton>
        </ActionForm>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted">Commission earned</p><p className="mt-1 text-xl font-semibold">{money(p.total.commission)}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Sales team cost</p><p className="mt-1 text-xl font-semibold">{money(p.total.cost)}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Profit from sales</p><p className={cn("mt-1 text-xl font-semibold", p.total.profit >= 0 ? "text-emerald-700" : "text-red-700")}>{money(p.total.profit)}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Ad spend counted</p><p className="mt-1 text-xl font-semibold">{money(p.adSpend)}</p><p className="text-xs text-muted">Finance expenses named ads / marketing / Meta / Google / Zameen</p></Card>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted"><tr>
            <th className="px-3 py-2">Agent</th><th className="px-3 py-2 text-right">Deals</th><th className="px-3 py-2 text-right">Commission</th><th className="px-3 py-2 text-right">Salary</th><th className="px-3 py-2 text-right">Their share</th><th className="px-3 py-2 text-right">Ads ({"leads"})</th><th className="px-3 py-2 text-right">Overhead</th><th className="px-3 py-2 text-right">Profit</th><th className="px-3 py-2 text-right">Return</th>
          </tr></thead>
          <tbody>{p.rows.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <td className="px-3 py-2">{r.name}{!r.active && <span className="ml-1 text-xs text-muted">(left)</span>}</td>
              <td className="px-3 py-2 text-right">{r.deals}</td>
              <td className="px-3 py-2 text-right font-medium">{money(r.commission)}</td>
              <td className="px-3 py-2 text-right">{money(r.salary)}</td>
              <td className="px-3 py-2 text-right">{money(r.payout)}</td>
              <td className="px-3 py-2 text-right">{money(r.ads)} <span className="text-xs text-muted">({r.leads})</span></td>
              <td className="px-3 py-2 text-right">{money(r.other)}</td>
              <td className={cn("px-3 py-2 text-right font-semibold", r.profit >= 0 ? "text-emerald-700" : "text-red-700")}>{money(r.profit)}</td>
              <td className="px-3 py-2 text-right text-muted">{r.roi == null ? "—" : `${r.roi.toFixed(1)}×`}</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
      <p className="mt-2 text-xs text-muted">Return = commission ÷ cost: above 1× the agent pays for themselves. Salary is from approved payroll runs in the period.</p>
    </>
  );
}

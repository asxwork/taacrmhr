import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { autoSalesIds, salesPeopleIds } from "@/lib/sales-people";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar, Badge, Card, PageHeader } from "@/components/ui";
import { saveSalesTeam } from "./actions";

export const metadata = { title: "Sales team in reports · Settings" };

/** Settings → CRM → Sales team in reports: tick who counts in the Boss dashboard, daily / weekly / monthly reports, agent performance and targets. */
export default async function SalesTeamPage() {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "settings.company", "edit")) redirect("/no-access");
  const [people, auto, now] = await Promise.all([
    db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, isSuperAdmin: true, title: true, branch: { select: { name: true } }, roles: { select: { role: { select: { name: true } } } } } }),
    autoSalesIds(), salesPeopleIds(),
  ]);
  const inN = people.filter((p) => now.has(p.id)).length;
  const row = (p: (typeof people)[number]) => (
    <label key={p.id} className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-canvas/60">
      <input type="hidden" name="shown" value={p.id} />
      <input type="checkbox" name="in" value={p.id} defaultChecked={now.has(p.id)} className="size-4 accent-navy-900" />
      <Avatar name={p.name} className="size-8" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-muted">{[p.roles.map((r) => r.role.name).join(", ") || "No role", p.branch?.name, p.title].filter(Boolean).join(" · ")}</span></span>
      {p.isSuperAdmin && <Badge tone="gold">Super Admin</Badge>}
      {auto.has(p.id) !== now.has(p.id) && <Badge tone="navy">{now.has(p.id) ? "Added by you" : "Left out by you"}</Badge>}
    </label>
  );
  return (
    <>
      <PageHeader eyebrow="Settings › CRM" title="Sales team in reports" description="Tick the people who are your sales team. Only they appear in the Boss dashboard's agents, the daily / weekly / monthly reports, agent performance, the agent report and targets. Others (Super Admins, HR, accounts, office staff) are left out. People who left never appear." />
      <ActionForm action={saveSalesTeam} className="max-w-3xl space-y-4">
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3 text-sm"><span><b>{inN}</b> of {people.length} active people count as sales</span><span className="text-xs text-muted">Ticked at first = AMS&apos;s guess (people whose role works leads)</span></div>
          <div className="divide-y divide-line">{people.map(row)}</div>
        </Card>
        <SubmitButton>Save</SubmitButton>
      </ActionForm>
    </>
  );
}

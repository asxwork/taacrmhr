import { redirect } from "next/navigation";
import { Globe } from "lucide-react";
import Link from "@/components/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { assignableUsers } from "@/lib/crm";
import { zameenConfig } from "@/lib/zameen";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { BookmarkMaker, OwnersForm } from "./zameen-client";
import { saveDefaultOwner, uploadZameenFile } from "./actions";

export const metadata = { title: "Zameen sync · Inventory" };

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <Card className="p-5">
    <div className="flex gap-4">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-sm font-bold text-white">{n}</span>
      <div className="min-w-0 flex-1 space-y-3"><p className="font-semibold">{title}</p>{children}</div>
    </div>
  </Card>
);

/** Inventory → Zameen sync: bring the agency's Zameen listings (with photos) into AMS, then give each to its real agent. */
export default async function ZameenSyncPage() {
  const user = await requireUser();
  const ok = user.isSuperAdmin || (can(user, "inventory.units", "create") && scopeFor(user, "inventory.units", "edit") === "all");
  if (!ok) redirect("/inventory");
  const [cfg, agents, counts] = await Promise.all([
    zameenConfig(), assignableUsers(user, "inventory.units"),
    db.unit.groupBy({ by: ["purpose"], where: { externalSource: "zameen", offPortalAt: null }, _count: true }),
  ]);
  const gone = await db.unit.count({ where: { externalSource: "zameen", offPortalAt: { not: null } } });
  const n = (p: string) => counts.find((c) => c.purpose === p)?._count ?? 0;

  return (
    <>
      <PageHeader eyebrow="Inventory" title="Zameen sync" description="Bring every listing on your Zameen agency profile into AMS with its photos and details, keep prices up to date, and give each listing to the agent who really owns it." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["For sale", n("sale"), "/inventory?src=zameen&purpose=sale"], ["For rent", n("rent"), "/inventory?src=zameen&purpose=rent"], ["Gone from Zameen", gone, "/inventory?src=offportal"], ["Last sync", cfg?.lastSync ? new Date(cfg.lastSync).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Never", null]].map(([k, v, href]) => {
          const inner = <><p className="text-xs font-medium uppercase tracking-wide text-muted">{k}</p><p className="mt-1 text-xl font-semibold tabular-nums">{v}</p></>;
          return href ? <Link key={k as string} href={href as string} className="card rounded-xl border border-line bg-surface p-4 hover:border-navy-900/20">{inner}</Link> : <Card key={k as string} className="p-4">{inner}{cfg?.last && <p className="text-xs text-muted">{cfg.last.added} new · {cfg.last.updated} updated · {cfg.last.gone} gone</p>}</Card>;
        })}
      </div>
      <div className="space-y-4">
        <Step n={1} title="Make the “Send to AMS” bookmark (once)"><BookmarkMaker hasKey={!!cfg} /></Step>
        <Step n={2} title="On Zameen, open your agency listings and click the bookmark">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink/85">
            <li>Open your agency page on Zameen — for sale: <a className="font-medium text-navy-900 underline" href="https://www.zameen.com/Homes/Pakistan-1521-1.html?agent_id=196347&types=all&property_status=available" target="_blank" rel="noreferrer">Homes</a>, for rent: <a className="font-medium text-navy-900 underline" href="https://www.zameen.com/Rentals/Pakistan-1521-1.html?agent_id=196347&types=all&property_status=available" target="_blank" rel="noreferrer">Rentals</a>.</li>
            <li>Click <b>Send to AMS</b> in your bookmarks bar. A box shows it reading every page of listings.</li>
            <li>It asks whether to read each listing&apos;s full description and all photos (slower, keep the tab open) or just the cover photo.</li>
            <li>Done: new listings are added, the ones already in AMS get their price and details updated (status, agent and notes in AMS are kept), and listings no longer on Zameen are marked.</li>
            <li>Do it again for Rentals, and whenever you want to refresh (e.g. once a week).</li>
          </ol>
          <form action={saveDefaultOwner} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">New listings go to</span>
            <select name="ownerId" defaultValue={cfg?.defaultOwnerId ?? ""} className="input h-9 w-56"><option value="">{cfg ? "The person who made the bookmark" : "Me"}</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            <SubmitButton variant="secondary" className="h-9 px-3 text-xs">Save</SubmitButton>
            <span className="text-xs text-muted">until step 3 gives them to their real agent.</span>
          </form>
          <details className="rounded-lg border border-line p-3 text-sm">
            <summary className="cursor-pointer font-medium">The bookmark saved a file instead?</summary>
            <p className="my-2 text-muted">If Zameen doesn&apos;t let its page talk to AMS, the bookmark downloads <b>zameen-listings-sale.json</b>. Upload it here:</p>
            <ActionForm action={uploadZameenFile} className="flex flex-wrap gap-2">
              <input type="file" name="file" accept=".json,application/json" required className="input h-9 flex-1 py-1 text-xs" />
              <SubmitButton className="h-9 px-3 text-xs" pendingText="Saving…">Upload</SubmitButton>
            </ActionForm>
          </details>
        </Step>
        <Step n={3} title="Give each listing to its real agent (your Google Sheet)">
          <p className="text-sm text-muted">On Zameen every listing sits under one account. Your sheet says who really owns each one: one row per listing with its <b>Zameen link or ID</b> and the <b>agent&apos;s name</b> (as in AMS). Sync first, then run this; run it again whenever the sheet changes.</p>
          <OwnersForm />
        </Step>
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted"><Globe className="size-3.5" /> AMS reads only what your own browser shows on Zameen, at a gentle pace, and only when you click the bookmark.</p>
    </>
  );
}

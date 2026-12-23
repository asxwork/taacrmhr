import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { MetaRecon } from "./meta-recon";

export const metadata = { title: "Meta ads reconciliation · Finance" };

/** Finance → Meta ads: Meta's invoices and campaigns against the bank statement, with the bank's charges split out. */
export default async function MetaAdsPage() {
  await requirePermission("finance", "create");
  const accounts = await db.finAccount.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  return (
    <>
      <PageHeader title="Meta ads reconciliation" description="Upload Meta's “Invoice and campaign” report (one or all 4 ad accounts) and your bank statement. AMS matches every Meta charge to the bank debit that paid it, shows what the bank added (FX, fees, tax), gives you spend per ad account and per campaign, and creates the Finance entries. Your files aren't stored." />
      <MetaRecon accounts={accounts} />
    </>
  );
}

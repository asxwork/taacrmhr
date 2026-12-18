import { requirePermission } from "@/lib/permissions";
import { PageHeader } from "@/components/ui";
import { SheetChecker } from "./checker";

export const metadata = { title: "Check against my sheet · Finance" };

/** Finance → Check against my sheet: what's missing in AMS, what's only in AMS, and balances side by side. */
export default async function ReconcilePage() {
  await requirePermission("finance.import", "import");
  return (
    <>
      <PageHeader title="Check against my sheet" description="Upload your expense workbook: AMS shows every row missing in AMS (tick and import them), entries in AMS that aren't in the sheet, and each holder's money in the sheet vs AMS. Nothing changes until you press Import." />
      <SheetChecker />
    </>
  );
}

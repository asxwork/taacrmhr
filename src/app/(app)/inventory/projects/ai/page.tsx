import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/permissions";
import { summaryAiOn } from "@/lib/project-summary";
import { PageHeader } from "@/components/ui";
import { AiProject } from "./ai-project";

export const metadata = { title: "AI mode · Projects" };

/** Inventory → Projects → AI mode (Super Admins only): upload the brochure and payment plans; AMS fills everything. */
export default async function AiProjectPage() {
  const user = await requirePermission("inventory.projects", "create");
  if (!user.isSuperAdmin) redirect("/inventory?tab=projects");
  return (
    <>
      <PageHeader eyebrow="Projects" title="AI mode" description="Drop in the brochure and payment plans. AMS reads them, fills in the whole project (details, prices, payment plan, amenities, nearby places, summary) and pulls the pictures out of the brochure. Check everything, untick what you don't want, then create the project." />
      {!summaryAiOn() && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">AI reading is off on this server (ANTHROPIC_API_KEY isn&apos;t set), so AMS reads the files&apos; text with simple rules — fewer details get filled. Pictures are still pulled out.</p>}
      <AiProject />
    </>
  );
}

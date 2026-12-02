import Link from "@/components/link";
import { Users } from "lucide-react";

/** "Sales team / Everyone" switch for reports, plus "Choose people" (Settings → CRM → Sales team in reports) for admins. */
export function SalesTeamSwitch({ base, everyone, canChoose }: { base: string; everyone: boolean; canChoose: boolean }) {
  const join = base.includes("?") ? "&" : "?";
  return (
    <div data-snap-hide className="flex items-center gap-2 text-sm">
      <div className="flex rounded-lg bg-black/5 p-0.5">
        <Link href={base} className={`rounded-md px-3 py-1.5 ${!everyone ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink"}`}>Sales team</Link>
        <Link href={`${base}${join}who=all`} className={`rounded-md px-3 py-1.5 ${everyone ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink"}`}>Everyone</Link>
      </div>
      {canChoose && <Link href="/settings/crm/sales-team" className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><Users className="size-3.5" /> Choose people</Link>}
    </div>
  );
}

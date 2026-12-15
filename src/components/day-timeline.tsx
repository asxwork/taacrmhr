import Link from "@/components/link";
import { format } from "date-fns";
import { Banknote, Hourglass, Briefcase, CheckCircle2, LogIn, LogOut, MapPin, MoveRight, Phone, Sparkles, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TimelineItem } from "@/lib/work-report";

const ICON = { in: LogIn, out: LogOut, call: Phone, stage: MoveRight, task: CheckCircle2, visit: MapPin, lead: UserPlus, deal: Briefcase, money: Banknote, other: Sparkles, gap: Hourglass } as const;
const TONE = { in: "bg-emerald-100 text-emerald-700", out: "bg-slate-200 text-slate-700", call: "bg-sky-100 text-sky-700", stage: "bg-violet-100 text-violet-700", task: "bg-emerald-50 text-emerald-700", visit: "bg-amber-100 text-amber-700", lead: "bg-navy-900/10 text-navy-900", deal: "bg-gold-400/25 text-gold-700", money: "bg-red-50 text-red-700", other: "bg-canvas text-muted", gap: "bg-red-50 text-red-600" } as const;

/** One person's day in time order, with the exact time of each thing they did. */
export function DayTimeline({ items, empty = "Nothing recorded in AMS this day." }: { items: TimelineItem[]; empty?: string }) {
  if (!items.length) return <p className="px-1 py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <ol className="relative space-y-1 before:absolute before:bottom-2 before:left-[5.1rem] before:top-2 before:w-px before:bg-line">
      {items.map((it, i) => {
        const Icon = ICON[it.kind];
        return (
          <li key={i} className="relative flex items-center gap-3 text-sm">
            <span className="w-16 shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-muted">{format(it.at, "h:mm a")}</span>
            <span className={cn("relative z-[1] grid size-7 shrink-0 place-items-center rounded-full ring-4 ring-surface", TONE[it.kind])}><Icon className="size-3.5" /></span>
            {it.kind === "gap" ? <span className="min-w-0 flex-1 rounded-md bg-red-50/70 px-2 py-1 text-xs font-medium text-red-700">{it.text}</span> : it.href ? <Link href={it.href} className="min-w-0 flex-1 truncate rounded-md px-1 py-1 hover:bg-canvas">{it.text}</Link> : <span className="min-w-0 flex-1 truncate px-1 py-1" title={it.text}>{it.text}</span>}
          </li>
        );
      })}
    </ol>
  );
}

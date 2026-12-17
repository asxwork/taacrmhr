"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { addSuggestedBill, dismissSuggestedBill } from "../actions";
import { cn } from "@/lib/utils";

type S = { key: string; name: string; months: number; amount: string; last: string; day: number; category: string | null; holder: string | null };

/** Monthly bills → Found in your entries: bills paid again and again, one click to add each. */
export function BillSuggestions({ items }: { items: S[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); router.refresh(); });
  return (
    <div className={cn("mb-6 rounded-xl border border-sky-200 bg-sky-50/60", pending && "opacity-70")}>
      <p className="flex items-center gap-2 border-b border-sky-200 px-4 py-3 text-sm"><Sparkles className="size-4 text-sky-600" /><b className="font-medium">Found in your entries</b><span className="text-muted">· paid in several months, not a monthly bill yet</span></p>
      <ul className="divide-y divide-sky-100">
        {items.map((s) => (
          <li key={s.key} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{s.name} <span className="font-normal text-muted">· about {s.amount}</span></p>
              <p className="text-xs text-muted">Paid in {s.months} months · usually around the {s.day}{[, "st", "nd", "rd"][s.day % 10 > 3 || (s.day > 10 && s.day < 14) ? 0 : s.day % 10] ?? "th"} · last {s.last}{s.category && ` · ${s.category}`}{s.holder && ` · paid by ${s.holder}`}</p>
            </div>
            <button disabled={pending} onClick={() => run(() => addSuggestedBill(s.key))} className="rounded-lg bg-navy-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-navy-800">Add as monthly bill</button>
            <button disabled={pending} onClick={() => run(() => dismissSuggestedBill(s.key))} className="rounded-lg px-2.5 py-1.5 text-sm text-muted hover:bg-white hover:text-ink">Not a bill</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

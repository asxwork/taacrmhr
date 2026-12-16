"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { addTodo, deleteTodo, toggleTodo } from "@/app/(app)/me/report/actions";
import { cn } from "@/lib/utils";

export type TodoItem = { id: string; text: string; due: string | null; when: string; done: boolean; late: boolean; /** A lead / deal follow-up (deleted from the lead, not here). */ lead?: string };

/** My to-do list inside the daily report: plan the day (or tomorrow) with times, tick off what's done. */
export function ReportTodos({ items, today, tomorrow }: { items: TodoItem[]; today: string; tomorrow: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [day, setDay] = useState(today);
  const [err, setErr] = useState("");
  const run = (fn: () => Promise<{ error?: string } | void>) => start(async () => { const r = await fn(); setErr((r && r.error) || ""); router.refresh(); });

  const groups: [string, TodoItem[]][] = [
    ["Overdue", items.filter((t) => t.late && !t.done)],
    ["Today", items.filter((t) => !t.late && t.due?.slice(0, 10) === today)],
    ["Tomorrow", items.filter((t) => !t.late && t.due?.slice(0, 10) === tomorrow)],
    ["Later", items.filter((t) => !t.late && t.due && t.due.slice(0, 10) > tomorrow)],
  ];
  return (
    <div className={cn("space-y-4", pending && "opacity-70")}>
      <form className="flex flex-wrap items-end gap-2" action={(fd) => run(() => addTodo(fd))} onSubmit={(e) => { const f = e.currentTarget; setTimeout(() => f.reset(), 0); }}>
        <label className="min-w-48 flex-1"><span className="sr-only">To-do</span><input name="text" required maxLength={200} placeholder="e.g. Call Mr. Ali about the 2-bed in Phase 8" className="input h-9" /></label>
        <select name="day" value={day} onChange={(e) => setDay(e.target.value)} className="input h-9 w-auto" aria-label="Day">
          <option value={today}>Today</option><option value={tomorrow}>Tomorrow</option>
          {![today, tomorrow].includes(day) && <option value={day}>{day}</option>}
        </select>
        <input type="date" min={today} onChange={(e) => e.target.value && setDay(e.target.value)} className="input h-9 w-10 px-1.5" aria-label="Pick another day" title="Pick another day" />
        <input name="time" type="time" className="input h-9 w-28" aria-label="Time (optional)" />
        <input type="hidden" name="date" value={day} />
        <button className="inline-flex h-9 items-center gap-1 rounded-lg bg-navy-900 px-3 text-sm font-medium text-white hover:bg-navy-800"><Plus className="size-4" /> Add</button>
      </form>
      {err && <p className="text-sm text-red-600">{err}</p>}
      {items.length === 0 && <p className="text-sm text-muted">Nothing planned yet. Add what you&apos;ll do today and tomorrow — they also show in your Tasks and calendar.</p>}
      {groups.filter(([, l]) => l.length).map(([g, l]) => (
        <div key={g}>
          <p className={cn("mb-1 text-[11px] font-semibold uppercase tracking-wide", g === "Overdue" ? "text-red-600" : "text-muted")}>{g}</p>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {l.map((t) => (
              <li key={t.id} className="group flex items-center gap-2.5 px-3 py-2">
                <input type="checkbox" checked={t.done} onChange={() => run(() => toggleTodo(t.id))} className="size-4 accent-emerald-600" aria-label={t.done ? "Mark not done" : "Mark done"} />
                <span className={cn("min-w-0 flex-1 text-sm", t.done && "text-muted line-through")}>{t.text}{t.lead && <span className="ml-1.5 text-xs text-muted">· {t.lead}</span>}</span>
                {t.when && <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs tabular-nums", t.late && !t.done ? "text-red-600" : "text-muted")}><CalendarClock className="size-3.5" />{t.when}</span>}
                {!t.lead && <button type="button" onClick={() => run(() => deleteTodo(t.id))} className="rounded p-1 text-muted opacity-0 hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 focus:opacity-100" aria-label="Delete"><Trash2 className="size-3.5" /></button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

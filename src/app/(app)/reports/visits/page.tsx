import Link from "@/components/link";
import { addDays, addMonths, endOfMonth, format, startOfMonth, startOfWeek } from "date-fns";
import { ChevronLeft, ChevronRight, MapPin, MessageCircle } from "lucide-react";
import { requirePermission, scopeWhere } from "@/lib/permissions";
import { pkStart, pkToday, visitsReport, visitsText } from "@/lib/visit-report";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { CopyReport } from "@/components/reports/copy-report";
import { CopyLink } from "@/components/copy-link";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Site visits report" };

/** Reports → Site visits: a day, week or month of visits — done, planned, missed — per agent; copy for WhatsApp. */
export default async function VisitsReportPage({ searchParams }: { searchParams: Promise<{ date?: string; span?: string }> }) {
  const user = await requirePermission("reports.crm");
  const sp = await searchParams;
  const span = sp.span === "week" || sp.span === "month" ? sp.span : "day";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : pkToday();
  const d0 = new Date(`${date}T12:00:00`);
  const start = span === "day" ? date : span === "week" ? format(startOfWeek(d0, { weekStartsOn: 1 }), "yyyy-MM-dd") : format(startOfMonth(d0), "yyyy-MM-dd");
  const end = span === "day" ? format(addDays(d0, 1), "yyyy-MM-dd") : span === "week" ? format(addDays(new Date(`${start}T12:00:00`), 7), "yyyy-MM-dd") : format(addDays(endOfMonth(d0), 1), "yyyy-MM-dd");
  const scope = ((await scopeWhere(user, "crm.visits")) ?? { id: "none" }) as Prisma.ActivityWhereInput;
  const r = await visitsReport(scope, pkStart(start), pkStart(end));
  const title = span === "day" ? format(d0, "EEEE d MMMM yyyy") : span === "week" ? `${format(new Date(`${start}T12:00:00`), "d MMM")} – ${format(addDays(new Date(`${end}T12:00:00`), -1), "d MMM yyyy")}` : format(d0, "MMMM yyyy");
  const text = visitsText(r, title, span !== "day");
  const move = (n: number) => format(span === "day" ? addDays(d0, n) : span === "week" ? addDays(d0, 7 * n) : addMonths(d0, n), "yyyy-MM-dd");
  const link = (p: Record<string, string>) => `/reports/visits?${new URLSearchParams({ span, date, ...p })}`;
  const tone = { done: "green", planned: "navy", missed: "amber" } as const;

  return (
    <>
      <PageHeader eyebrow="Reports" title="Site visits" description="Visits done, planned and missed, per agent. The copied text has client names only — never phone numbers."
        actions={<>
          <CopyReport target="report-snap" text={text} fileName={`Site visits ${start}`} />
          <CopyLink url={text} label="Copy text" />
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"><MessageCircle className="size-4" /> WhatsApp</a>
        </>} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-black/5 p-0.5 text-sm">
          {(["day", "week", "month"] as const).map((s) => <Link key={s} href={link({ span: s })} className={cn("rounded-md px-3 py-1.5 capitalize", span === s ? "bg-surface font-semibold shadow-sm" : "text-muted hover:text-ink")}>{s}</Link>)}
        </div>
        <AutoFilterForm className="flex items-center rounded-lg border border-line bg-surface">
          <input type="hidden" name="span" value={span} />
          <Link href={link({ date: move(-1) })} className="flex h-9 items-center px-2.5 text-muted hover:text-ink" aria-label="Before"><ChevronLeft className="size-4" /></Link>
          <input key={date} type="date" name="date" defaultValue={date} className="input h-9 w-40 rounded-none border-y-0" aria-label="Day" />
          <Link href={link({ date: move(1) })} className="flex h-9 items-center px-2.5 text-muted hover:text-ink" aria-label="After"><ChevronRight className="size-4" /></Link>
        </AutoFilterForm>
        {date !== pkToday() && <Link href={`/reports/visits?span=${span}`} className="rounded-lg px-2 py-1.5 text-sm text-navy-900 hover:bg-canvas">Today</Link>}
      </div>

      <div id="report-snap" className="space-y-4">
        <p className="hidden font-display text-xl font-semibold" data-snap-only="block">Site visits · {title}</p>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([["Done", r.done, "text-emerald-700"], ["Planned", r.planned, "text-navy-900"], ["Missed / not updated", r.missed, r.missed ? "text-amber-700" : "text-navy-900"], ["With GPS check-in", r.done ? `${Math.round((r.gps / r.done) * 100)}%` : "—", "text-navy-900"]] as const).map(([l, n, c]) => (
            <Card key={l} className="p-4"><p className={cn("font-display text-3xl font-semibold tabular-nums", c)}>{n}</p><p className="text-xs text-muted">{l}</p></Card>
          ))}
        </div>
        {r.visits.length === 0 ? <Card><EmptyState title="No site visits in this period" /></Card> : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <Card className="divide-y divide-line">
              {r.agents.map((a) => (
                <section key={a.id} className="p-4">
                  <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">{a.name}<span className="font-normal text-muted">{a.done} done{a.planned ? ` · ${a.planned} planned` : ""}{a.missed ? ` · ${a.missed} missed` : ""}</span></h3>
                  <ul className="space-y-1.5">
                    {a.visits.map((v) => (
                      <li key={v.id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="w-24 shrink-0 tabular-nums text-muted">{span !== "day" && v.at ? `${format(v.at, "d MMM")} ` : ""}{v.at ? format(v.at, "h:mm a") : ""}</span>
                        <Badge tone={tone[v.state]}>{v.state === "done" ? "Done" : v.state === "planned" ? "Planned" : "Missed"}</Badge>
                        <span className="font-medium">{v.client}</span>
                        {v.project && <span className="text-muted">· {v.project}</span>}
                        {v.place && <span className="inline-flex items-center gap-1 text-muted"><MapPin className="size-3.5" />{v.place}</span>}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </Card>
            <Card className="h-fit p-4">
              <h3 className="mb-2 text-sm font-semibold">Projects visited</h3>
              {r.projects.length ? <ul className="space-y-1 text-sm">{r.projects.slice(0, 12).map(([n, c]) => <li key={n} className="flex justify-between gap-2"><span className="truncate">{n}</span><b className="tabular-nums">{c}</b></li>)}</ul> : <p className="text-sm text-muted">—</p>}
            </Card>
          </div>
        )}
      </div>
    </>
  );
}

import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import {
  addDays, addMonths, eachDayOfInterval, endOfDay, endOfMonth, endOfWeek, format, isSameDay, isSameMonth, parse, startOfDay,
  startOfMonth, startOfWeek, subDays, subMonths,
} from "date-fns";
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, ListChecks, Plus } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { TIMELINE_INCLUDE, assignableUsers, editableActivityIds, usersInScope } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { Card, Drawer, LinkButton, PageHeader } from "@/components/ui";
import { hrefWith } from "@/components/crm/bits";
import { Composer } from "@/components/crm/composer";
import { Timeline, type TimelineItem } from "@/components/crm/timeline";
import { fieldAccess } from "@/lib/field-rules";
import { maskPhone } from "@/lib/field-defs";
import { fmtPhone, telHref } from "@/lib/crm-shared";

export const metadata = { title: "Tasks & Calendar" };

type SP = { view?: string; who?: string; month?: string; new?: string; all?: string; day?: string; week?: string };

const RELATED = {
  lead: { select: { id: true, name: true, phone: true } },
  deal: { select: { id: true, title: true } },
  contact: { select: { id: true, name: true, phone: true } },
  company: { select: { id: true, name: true } },
} as const;

type Related = { lead: { id: string; name: string; phone?: string | null } | null; deal: { id: string; title: string } | null; contact: { id: string; name: string; phone?: string | null } | null; company: { id: string; name: string } | null };
/** Phone shown on task cards: full (call + WhatsApp), masked, or not at all, by the viewer's field rules. */
type PhoneMode = "full" | "masked" | "hidden";
function phoneBits(phone: string | null | undefined, mode: PhoneMode) {
  if (!phone || mode === "hidden") return {};
  if (mode === "masked") return { phone: maskPhone(phone) };
  return { phone: fmtPhone(phone), tel: telHref(phone), wa: `https://wa.me/${fmtPhone(phone).replace(/\D/g, "")}` };
}
function context(a: Related, mode: PhoneMode = "full") {
  if (a.deal) return { label: a.deal.title, href: `/crm/deals/${a.deal.id}` };
  if (a.lead) return { label: a.lead.name, href: `/crm/leads/${a.lead.id}`, ...phoneBits(a.lead.phone, mode) };
  if (a.contact) return { label: a.contact.name, href: `/crm/contacts/${a.contact.id}`, ...phoneBits(a.contact.phone, mode) };
  if (a.company) return { label: a.company.name, href: `/crm/companies/${a.company.id}` };
  return null;
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.activities");
  const sp = await searchParams;
  const view = sp.view === "calendar" ? "calendar" : sp.view === "week" ? "week" : "day";
  const keep = { view: sp.view, who: sp.who, month: sp.month, week: sp.week };
  const path = "/crm/tasks";

  const [scope, people] = await Promise.all([scopeWhere(user, "crm.activities"), usersInScope(user, "crm.activities", "view")]);
  // Default to my own items; managers can switch to their whole scope or one person.
  const who = sp.who ?? user.id;
  const ownerFilter: Prisma.ActivityWhereInput = who === "all" ? {} : { ownerId: people.some((p) => p.id === who) ? who : user.id };
  const base: Prisma.ActivityWhereInput = { ...scope, ...ownerFilter, dueAt: { not: null } };

  const now = new Date();
  let body: React.ReactNode;

  if (view === "day") {
    const [open, done] = await Promise.all([
      db.activity.findMany({ where: { ...base, doneAt: null }, include: { ...TIMELINE_INCLUDE, ...RELATED }, orderBy: { dueAt: "asc" }, take: 300 }),
      db.activity.findMany({ where: { ...base, doneAt: { gte: subDays(now, 7) } }, include: { ...TIMELINE_INCLUDE, ...RELATED }, orderBy: { doneAt: "desc" }, take: 30 }),
    ]);
    const editable = await editableActivityIds(user, [...open, ...done].map((a) => a.id));
    const phoneMode = (await fieldAccess(user))["lead.phone"] as PhoneMode;
    const toItem = (a: (typeof open)[number]): TimelineItem => ({ ...a, context: context(a, phoneMode) });
    const groups: [string, TimelineItem[], string?][] = [
      ["Overdue", open.filter((a) => a.dueAt! < startOfDay(now)).map(toItem), "text-red-600"],
      ["Today", open.filter((a) => a.dueAt! >= startOfDay(now) && a.dueAt! <= endOfDay(now)).map(toItem)],
      ["Tomorrow", open.filter((a) => isSameDay(a.dueAt!, addDays(now, 1))).map(toItem)],
      ["Later", open.filter((a) => a.dueAt! > endOfDay(addDays(now, 1))).map(toItem)],
      ["Done in the last 7 days", done.map(toItem)],
    ];
    body = (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groups.map(([title, items, tone]) => (
          <Card key={title} className={cn("p-5", title === "Done in the last 7 days" && "lg:col-span-2")}>
            <h2 className={cn("mb-3 text-sm font-medium", tone)}>
              {title} <span className="text-muted">{items.length}{items.length === 300 ? "+" : ""}</span>
              {!sp.all && items.length > 30 && <Link href={hrefWith(path, { ...keep, all: "1" }, {})} className="ml-2 text-xs font-normal text-navy-900 hover:underline">Show all</Link>}
            </h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted">Nothing here.</p>
            ) : (
              // 30 per group keeps the page quick for people with many open tasks; Show all lists every one.
              <Timeline items={sp.all ? items : items.slice(0, 30)} path={path} editableIds={editable} canDelete={can(user, "crm.activities", "delete")} myId={user.id} />
            )}
          </Card>
        ))}
      </div>
    );
  } else {
    // Month or week: the grid, a colour per kind, overdue in red; pick a day to see its list on the side.
    const month = sp.month ? parse(sp.month, "yyyy-MM", now) : now;
    const weekOf = sp.week ? parse(sp.week, "yyyy-MM-dd", now) : now;
    const gridStart = view === "week" ? startOfWeek(weekOf, { weekStartsOn: 1 }) : startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
    const gridEnd = view === "week" ? endOfWeek(weekOf, { weekStartsOn: 1 }) : endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
    const phoneMode = (await fieldAccess(user))["lead.phone"] as PhoneMode;
    const items = await db.activity.findMany({ where: { ...base, dueAt: { gte: gridStart, lte: gridEnd } }, include: { ...TIMELINE_INCLUDE, ...RELATED }, orderBy: { dueAt: "asc" } });
    const days = eachDayOfInterval({ start: gridStart, end: gridEnd });
    const picked = sp.day ? parse(sp.day, "yyyy-MM-dd", now) : view === "week" ? null : now;
    const dayList = picked ? items.filter((a) => isSameDay(a.dueAt!, picked)) : [];
    const editable = dayList.length ? await editableActivityIds(user, dayList.map((a) => a.id)) : new Set<string>();
    const tone = (a: (typeof items)[number]) => a.doneAt ? "bg-canvas text-muted line-through" : a.dueAt! < now ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200" : a.type === "visit" ? "bg-teal-50 text-teal-800" : a.type === "meeting" ? "bg-violet-50 text-violet-800" : a.type === "call" ? "bg-sky-50 text-sky-800" : "bg-gold-100 text-gold-700";
    const prev = view === "week" ? { week: format(subDays(gridStart, 7), "yyyy-MM-dd") } : { month: format(subMonths(month, 1), "yyyy-MM") };
    const next = view === "week" ? { week: format(addDays(gridStart, 7), "yyyy-MM-dd") } : { month: format(addMonths(month, 1), "yyyy-MM") };
    const counts = { open: items.filter((a) => !a.doneAt).length, late: items.filter((a) => !a.doneAt && a.dueAt! < now).length, done: items.filter((a) => a.doneAt).length };
    body = (
      <div className={cn("grid grid-cols-1 gap-6", picked && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <div className="flex items-center gap-1">
              <Link href={hrefWith(path, keep, { ...prev, day: undefined })} aria-label="Previous" className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-canvas"><ChevronLeft className="size-4" /></Link>
              <Link href={hrefWith(path, keep, { ...next, day: undefined })} aria-label="Next" className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-canvas"><ChevronRight className="size-4" /></Link>
            </div>
            <span className="font-display text-lg font-semibold">{view === "week" ? `${format(gridStart, "d MMM")} – ${format(gridEnd, "d MMM yyyy")}` : format(month, "MMMM yyyy")}</span>
            <Link href={hrefWith(path, keep, { month: undefined, week: undefined, day: undefined })} className="rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-canvas">Today</Link>
            <span className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-muted">
              <span>{counts.open} open{counts.late ? <b className="ml-1 font-medium text-red-600">· {counts.late} overdue</b> : null} · {counts.done} done</span>
              {([["bg-gold-400", "Task"], ["bg-sky-400", "Call"], ["bg-violet-400", "Meeting"], ["bg-teal-400", "Site visit"], ["bg-red-400", "Overdue"]] as const).map(([c, l]) => <span key={l} className="flex items-center gap-1"><span className={cn("size-2 rounded-full", c)} />{l}</span>)}
            </span>
          </div>
          <div className="grid grid-cols-7 border-b border-line bg-canvas/60 text-center text-xs font-medium text-muted">
            {days.slice(0, 7).map((d) => <div key={d.toISOString()} className="py-2">{format(d, view === "week" ? "EEE d" : "EEE")}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const dayItems = items.filter((a) => isSameDay(a.dueAt!, day));
              const max = view === "week" ? 12 : 3, sel = picked && isSameDay(day, picked), weekend = [0, 6].includes(day.getDay());
              return (
                <div key={day.toISOString()} className={cn("group border-b border-r border-line p-1.5 text-xs [&:nth-child(7n)]:border-r-0", view === "week" ? "min-h-[26rem]" : "min-h-28", view === "calendar" && !isSameMonth(day, month) && "bg-canvas/50 text-muted", weekend && "bg-canvas/30", sel && "bg-navy-900/[0.04] ring-2 ring-inset ring-navy-900/30")}>
                  <Link href={hrefWith(path, keep, { day: format(day, "yyyy-MM-dd") })} scroll={false} className="mb-1 flex items-center justify-between rounded px-0.5 hover:bg-canvas">
                    <span className={cn("inline-flex size-6 items-center justify-center rounded-full", isSameDay(day, now) && "bg-navy-900 font-medium text-white")}>{format(day, "d")}</span>
                    {dayItems.length > 0 && <span className="text-[10px] text-muted">{dayItems.length}</span>}
                  </Link>
                  <ul className="space-y-1">
                    {dayItems.slice(0, max).map((a) => {
                      const ctx = context(a);
                      return (
                        <li key={a.id}>
                          <Link href={ctx?.href ?? hrefWith(path, keep, { day: format(day, "yyyy-MM-dd") })} title={`${format(a.dueAt!, "h:mm a")} · ${a.subject}${ctx ? ` · ${ctx.label}` : ""}`} className={cn("block truncate rounded-md px-1.5 py-1", tone(a))}>
                            <span className="font-medium tabular-nums">{format(a.dueAt!, "HH:mm")}</span> {view === "week" && ctx ? <><span className="font-medium">{ctx.label}</span> · </> : null}{a.subject}
                          </Link>
                        </li>
                      );
                    })}
                    {dayItems.length > max && <li><Link href={hrefWith(path, keep, { day: format(day, "yyyy-MM-dd") })} scroll={false} className="px-1.5 text-navy-900 hover:underline">+{dayItems.length - max} more</Link></li>}
                  </ul>
                </div>
              );
            })}
          </div>
        </Card>
        {picked && (
          <Card className="h-fit p-5 xl:sticky xl:top-4">
            <h2 className="mb-1 font-semibold">{isSameDay(picked, now) ? "Today" : format(picked, "EEEE d MMMM")}</h2>
            <p className="mb-3 text-xs text-muted">{dayList.length ? `${dayList.filter((a) => !a.doneAt).length} open · ${dayList.filter((a) => a.doneAt).length} done` : "Nothing planned this day."}</p>
            {dayList.length > 0 && <Timeline items={dayList.map((a) => ({ ...a, context: context(a, phoneMode) }))} path={path} editableIds={editable} canDelete={can(user, "crm.activities", "delete")} myId={user.id} />}
          </Card>
        )}
      </div>
    );
  }

  const actOwners = sp.new ? await assignableUsers(user, "crm.activities") : [];

  return (
    <>
      <PageHeader
        title="Tasks & Calendar"
        description="Follow-ups, meetings and site visits."
        actions={
          <>
            <div className="flex max-w-full overflow-x-auto rounded-lg bg-black/5 p-0.5">
              <Link href={hrefWith(path, keep, { view: undefined })} className={cn("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm", view === "day" ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>
                <ListChecks className="size-4" /> My day
              </Link>
              <Link href={hrefWith(path, keep, { view: "week", day: undefined })} className={cn("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm", view === "week" ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>
                <CalendarRange className="size-4" /> Week
              </Link>
              <Link href={hrefWith(path, keep, { view: "calendar", day: undefined })} className={cn("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm", view === "calendar" ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>
                <CalendarDays className="size-4" /> Month
              </Link>
            </div>
            {can(user, "crm.activities", "create") && (
              <LinkButton href={hrefWith(path, keep, { new: "1" })} scroll={false} prefetch>
                <Plus className="size-4" /> New task
              </LinkButton>
            )}
          </>
        }
      />

      {people.length > 1 && (
        <form className="mb-4 flex gap-2">
          {sp.view && <input type="hidden" name="view" value={sp.view} />}
          {sp.month && <input type="hidden" name="month" value={sp.month} />}
          <select name="who" defaultValue={who} className="input w-48">
            <option value={user.id}>Mine</option>
            <option value="all">Everyone I manage</option>
            {people.filter((p) => p.id !== user.id).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button className="h-9 rounded-md border border-line bg-surface px-3 text-sm hover:bg-canvas">Show</button>
        </form>
      )}

      {body}

      {sp.new && (
        <Drawer title="New task" closeHref={hrefWith(path, keep, {})}>
          <p className="mb-3 text-sm text-muted">A personal task. To link it to a client, add it from the lead or deal page instead.</p>
          <Composer entity={{}} path={path} users={actOwners} currentUserId={user.id} types={["task", "meeting", "visit"]} />
        </Drawer>
      )}
    </>
  );
}

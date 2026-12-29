import Link from "@/components/link";
import type { Prisma } from "@prisma/client";
import { endOfDay, format, startOfDay, startOfMonth } from "date-fns";
import { CheckCircle2, MapPin, Pencil, Plus, RotateCcw, Users } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission, scopeWhere } from "@/lib/permissions";
import { assignableUsers, usersInScope } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Drawer, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { meetingDone, saveMeeting } from "./actions";

export const metadata = { title: "Meetings" };

type SP = { who?: string; tab?: string; new?: string; edit?: string; done?: string };

/** Leads → Meetings: each agent adds their client meetings (planned or held); managers see their team's. */
export default async function MeetingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.activities");
  const sp = await searchParams;
  const path = "/crm/meetings";
  const [scope, people] = await Promise.all([scopeWhere(user, "crm.activities"), usersInScope(user, "crm.activities", "view")]);
  const who = sp.who && (sp.who === "all" || people.some((p) => p.id === sp.who)) ? sp.who : user.id;
  const tab = sp.tab === "held" ? "held" : sp.tab === "missed" ? "missed" : "upcoming";
  const now = new Date();
  const base: Prisma.ActivityWhereInput = { ...(scope ?? { id: "-" }), type: "meeting", ...(who !== "all" && { ownerId: who }) };
  const where: Prisma.ActivityWhereInput = tab === "held" ? { ...base, doneAt: { not: null } } : tab === "missed" ? { ...base, doneAt: null, dueAt: { lt: startOfDay(now) } } : { ...base, doneAt: null, dueAt: { gte: startOfDay(now) } };
  const monthStart = startOfMonth(now);
  const [rows, upcoming, missed, heldMonth, today, byAgent, owners] = await Promise.all([
    db.activity.findMany({
      where, orderBy: { dueAt: tab === "upcoming" ? "asc" : "desc" }, take: 200,
      select: { id: true, subject: true, body: true, dueAt: true, doneAt: true, meetPlace: true, clientName: true, ownerId: true, owner: { select: { name: true } }, lead: { select: { id: true, name: true, number: true, phone: true } } },
    }),
    db.activity.count({ where: { ...base, doneAt: null, dueAt: { gte: startOfDay(now) } } }),
    db.activity.count({ where: { ...base, doneAt: null, dueAt: { lt: startOfDay(now) } } }),
    db.activity.count({ where: { ...base, doneAt: { gte: monthStart } } }),
    db.activity.count({ where: { ...base, dueAt: { gte: startOfDay(now), lte: endOfDay(now) } } }),
    who === "all" ? db.activity.groupBy({ by: ["ownerId"], where: { ...base, doneAt: { gte: monthStart } }, _count: true }) : Promise.resolve([]),
    assignableUsers(user, "crm.activities"),
  ]);
  const editing = sp.edit ? await db.activity.findFirst({ where: { ...base, id: sp.edit, ownerId: undefined }, include: { lead: { select: { number: true, phone: true } } } }) : null;
  const keep = { who: sp.who, tab: sp.tab };
  const href = (extra: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][]).toString();
    return q ? `${path}?${q}` : path;
  };
  const canAdd = can(user, "crm.activities", "create");
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? "—";
  const local = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");
  const dayLabel = (d: Date) => (startOfDay(d).getTime() === startOfDay(now).getTime() ? "Today" : format(d, "EEE d MMM"));

  return (
    <>
      <PageHeader
        title="Meetings"
        description="Add your client meetings: planned ones get a reminder in Tasks & calendar, and held ones count in the agent report."
        actions={canAdd && <LinkButton href={href({ new: "1", edit: undefined })} scroll={false} prefetch><Plus className="size-4" /> New meeting</LinkButton>}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Today", today, "text-navy-900"], ["Coming up", upcoming, "text-sky-700"], ["Held this month", heldMonth, "text-emerald-700"], ["Not marked held", missed, missed ? "text-red-600" : "text-muted"]].map(([l, v, t]) => (
          <Card key={l as string} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 font-display text-2xl font-semibold tabular-nums", t as string)}>{v as number}</p></Card>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-canvas p-1">
          {([["upcoming", "Coming up"], ["held", "Held"], ["missed", "Not marked held"]] as const).map(([k, l]) => (
            <Link key={k} href={href({ tab: k === "upcoming" ? undefined : k })} className={cn("rounded-md px-3 py-1.5 text-sm", tab === k ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-ink")}>{l}</Link>
          ))}
        </div>
        {people.length > 1 && (
          <form className="ml-auto flex gap-2">
            {sp.tab && <input type="hidden" name="tab" value={sp.tab} />}
            <select name="who" defaultValue={who} className="input w-52">
              <option value={user.id}>My meetings</option>
              <option value="all">Everyone I manage</option>
              {people.filter((p) => p.id !== user.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="h-9 rounded-md border border-line bg-surface px-3 text-sm hover:bg-canvas">Show</button>
          </form>
        )}
      </div>

      {who === "all" && byAgent.length > 0 && (
        <Card className="mb-4 p-4">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-medium"><Users className="size-4 text-muted" /> Meetings held this month, by agent</h2>
          <div className="flex flex-wrap gap-2">
            {[...byAgent].sort((a, b) => b._count - a._count).map((r) => (
              <Link key={r.ownerId ?? "x"} href={href({ who: r.ownerId ?? undefined })} className="rounded-full border border-line px-3 py-1 text-sm hover:bg-canvas">{nameOf(r.ownerId)} <b className="tabular-nums">{r._count}</b></Link>
            ))}
          </div>
        </Card>
      )}

      {rows.length === 0 ? (
        <EmptyState title={tab === "held" ? "No meetings held yet" : tab === "missed" ? "Nothing to mark" : "No meetings coming up"} description={canAdd ? "Press New meeting to add one." : undefined} />
      ) : (
        <div className="space-y-2">
          {rows.map((m) => (
            <Card key={m.id} className="flex flex-wrap items-start gap-3 p-4">
              <div className={cn("w-20 shrink-0 rounded-lg px-2 py-1.5 text-center", m.doneAt ? "bg-emerald-50 text-emerald-800" : m.dueAt && m.dueAt < startOfDay(now) ? "bg-red-50 text-red-700" : "bg-sky-50 text-sky-800")}>
                <p className="text-xs">{m.dueAt ? dayLabel(m.dueAt) : "—"}</p>
                <p className="font-semibold tabular-nums">{m.dueAt ? format(m.dueAt, "h:mm a") : ""}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.subject}</p>
                <p className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-muted">
                  {m.lead ? <Link href={`/crm/leads/${m.lead.id}`} className="text-navy-900 hover:underline">{m.lead.name}{m.lead.number ? ` · #${m.lead.number}` : ""}</Link> : m.clientName && <span>{m.clientName}</span>}
                  {m.meetPlace && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{m.meetPlace}</span>}
                  {who === "all" && <span>{m.owner?.name}</span>}
                </p>
                {m.body && <p className="mt-1 whitespace-pre-line text-sm">{m.body}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {!m.doneAt ? (
                  <form action={meetingDone} className="flex gap-2">
                    <input type="hidden" name="id" value={m.id} />
                    <input name="outcome" className="input h-8 w-44 text-sm" placeholder="Outcome (optional)" />
                    <button className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-3 text-sm font-medium text-white hover:bg-emerald-700"><CheckCircle2 className="size-4" /> Held</button>
                  </form>
                ) : (
                  <form action={meetingDone}><input type="hidden" name="id" value={m.id} /><button className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-2.5 text-sm text-muted hover:bg-canvas"><RotateCcw className="size-3.5" /> Not held</button></form>
                )}
                <Link href={href({ edit: m.id, new: undefined })} scroll={false} aria-label="Edit" className="inline-flex size-8 items-center justify-center rounded-md border border-line hover:bg-canvas"><Pencil className="size-3.5" /></Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {(sp.new || editing) && canAdd && (
        <Drawer title={editing ? "Edit meeting" : "New meeting"} closeHref={href({ new: undefined, edit: undefined })}>
          <ActionForm action={saveMeeting} successHref={href({ new: undefined, edit: undefined })} className="space-y-4">
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <label className="block"><span className="mb-1 block text-xs font-medium">Title *</span>
              <input name="subject" required defaultValue={editing?.subject ?? ""} className="input" placeholder="e.g. Payment plan discussion" autoFocus /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-xs font-medium">When *</span>
                <input name="dueAt" type="datetime-local" required defaultValue={local(editing?.dueAt ?? new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000))} className="input" /></label>
              <label className="block"><span className="mb-1 block text-xs font-medium">Where</span>
                <input name="place" defaultValue={editing?.meetPlace ?? ""} className="input" placeholder="Office, client's home, project site…" /></label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block"><span className="mb-1 block text-xs font-medium">Lead <span className="font-normal text-muted">(phone or lead number)</span></span>
                <input name="lead" defaultValue={editing?.lead ? String(editing.lead.number ?? editing.lead.phone ?? "") : ""} className="input" placeholder="0300 1234567 or 1520" /></label>
              <label className="block"><span className="mb-1 block text-xs font-medium">Client name <span className="font-normal text-muted">(if not a lead)</span></span>
                <input name="clientName" defaultValue={editing?.clientName ?? ""} className="input" /></label>
            </div>
            {owners.length > 1 && (
              <label className="block"><span className="mb-1 block text-xs font-medium">Whose meeting</span>
                <select name="ownerId" defaultValue={editing?.ownerId ?? user.id} className="input">{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            )}
            <label className="block"><span className="mb-1 block text-xs font-medium">Notes</span>
              <textarea name="body" rows={3} defaultValue={editing?.body ?? ""} className="input resize-y" placeholder="What to discuss, what was agreed…" /></label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="done" defaultChecked={!!editing?.doneAt} className="size-4" /> Already held</label>
            <SubmitButton>{editing ? "Save meeting" : "Add meeting"}</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}

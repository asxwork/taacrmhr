// AMS Assistant tools. Each tool says who may have it (`allowed`) and runs AS the signed-in user: the same scope
// rules as the pages (scopeWhere / canAccessEntity / field rules), so the assistant can never show or change more
// than that person could themselves. Tools a person isn't allowed are not even offered to the model, so no
// wording in a question (or in data) can reach them. Never returned by any tool: salaries, CNIC, bank details,
// passwords, other people's payslips. Write tools never run here: they become a proposal the person confirms.
import { addDays, endOfDay, format, startOfDay, startOfMonth } from "date-fns";
import { db } from "../db";
import { can, isHrAdmin, scopeWhere } from "../permissions";
import { fieldAccess } from "../field-rules";
import { disabledFeatures } from "../features";
import type { SessionUser } from "../auth";

export type ToolCtx = { user: SessionUser; off: Set<string> };
export type ToolDef = {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  kind: "read" | "write";
  allowed: (c: ToolCtx) => boolean;
  /** Read tools: the answer (JSON-able). Write tools: checked + described, not done (see actions.ts). */
  run: (c: ToolCtx, input: Record<string, unknown>) => Promise<unknown>;
};

const S = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const N = (v: unknown, d: number, lo = 1, hi = 50) => Math.min(hi, Math.max(lo, Math.round(Number(v) || d)));
const day = (v: unknown, d: Date) => { const s = S(v, 10); const x = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : d; return Number.isNaN(+x) ? d : x; };
const mask = (p: string | null | undefined) => (p ? `${p.slice(0, 4)}•••${p.slice(-2)}` : null);

/** The signed-in person's own employee record (attendance, leave): never anyone else's. */
const myEmployee = async (user: SessionUser) => (await db.employee.findUnique({ where: { userId: user.id }, select: { id: true } }))?.id ?? null;

async function leadScope(user: SessionUser) { return (await scopeWhere(user, "crm.leads")) ?? null; }

export const TOOLS: ToolDef[] = [
  {
    name: "search_leads", kind: "read",
    description: "Find leads the user can see by name, phone, area or note text, optionally by status name. Returns up to `limit` leads with status, owner and last activity.",
    input_schema: { type: "object", properties: { query: { type: "string" }, status: { type: "string", description: "Status name, e.g. 'New Request', 'Follow up'" }, mine: { type: "boolean", description: "Only the user's own leads" }, limit: { type: "number" } } },
    allowed: ({ user }) => can(user, "crm.leads"),
    run: async ({ user }, i) => {
      const scope = await leadScope(user); if (!scope) return { leads: [] };
      const q = S(i.query, 80), st = S(i.status, 60);
      const phoneOk = (await fieldAccess(user))["lead.phone"] === "full";
      const rows = await db.lead.findMany({
        where: { AND: [scope, ...(i.mine ? [{ ownerId: user.id }] : []), ...(st ? [{ status: { name: { contains: st } } }] : []), ...(q ? [{ OR: [{ name: { contains: q } }, { phone: { contains: q.replace(/\D/g, "") || q } }, { location: { contains: q } }, { notes: { contains: q } }] }] : [])] },
        select: { id: true, name: true, phone: true, location: true, propertyType: true, budgetMax: true, createdAt: true, lastActivityAt: true, status: { select: { name: true } }, owner: { select: { name: true } } },
        orderBy: [{ lastActivityAt: "desc" }, { createdAt: "desc" }], take: N(i.limit, 10, 1, 25),
      });
      return { leads: rows.map((l) => ({ id: l.id, link: `/crm/leads/${l.id}`, name: l.name, phone: phoneOk ? l.phone : mask(l.phone), status: l.status.name, owner: l.owner?.name ?? null, wants: [l.propertyType, l.location].filter(Boolean).join(", ") || null, budget: l.budgetMax, added: format(l.createdAt, "d MMM yyyy"), lastActivity: l.lastActivityAt ? format(l.lastActivityAt, "d MMM yyyy") : null })) };
    },
  },
  {
    name: "lead_details", kind: "read",
    description: "One lead's details and its latest 10 activities (calls, notes, visits, tasks). Use the id from search_leads.",
    input_schema: { type: "object", properties: { leadId: { type: "string" } }, required: ["leadId"] },
    allowed: ({ user }) => can(user, "crm.leads"),
    run: async ({ user }, i) => {
      const scope = await leadScope(user); if (!scope) return { error: "not found" };
      const l = await db.lead.findFirst({ where: { AND: [scope, { id: S(i.leadId, 40) }] }, select: { id: true, name: true, phone: true, email: true, location: true, propertyType: true, interest: true, budgetMin: true, budgetMax: true, notes: true, createdAt: true, status: { select: { name: true } }, owner: { select: { name: true } }, source: { select: { name: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 10, select: { type: true, subject: true, body: true, dueAt: true, doneAt: true, createdAt: true } } } });
      if (!l) return { error: "Lead not found, or the user can't see it." };
      const f = await fieldAccess(user);
      return { id: l.id, link: `/crm/leads/${l.id}`, name: l.name, phone: f["lead.phone"] === "full" ? l.phone : mask(l.phone), email: f["lead.email"] === "full" ? l.email : null, status: l.status.name, owner: l.owner?.name, source: l.source?.name, wants: { type: l.propertyType, interest: l.interest, area: l.location, budget: f["lead.budget"] === "hidden" ? null : [l.budgetMin, l.budgetMax] }, notes: l.notes?.slice(0, 1500), added: format(l.createdAt, "d MMM yyyy"),
        activities: l.activities.map((a) => ({ type: a.type, subject: a.subject, body: a.body?.slice(0, 300), due: a.dueAt ? format(a.dueAt, "d MMM h:mm a") : null, done: !!a.doneAt, at: format(a.createdAt, "d MMM") })) };
    },
  },
  {
    name: "my_followups", kind: "read",
    description: "The user's own follow-ups, tasks, meetings and visits: overdue, today, tomorrow or this week.",
    input_schema: { type: "object", properties: { when: { type: "string", enum: ["overdue", "today", "tomorrow", "week"] } }, required: ["when"] },
    allowed: ({ user }) => can(user, "crm.activities") || can(user, "crm.leads"),
    run: async ({ user }, i) => {
      const t = startOfDay(new Date());
      const range = i.when === "overdue" ? { lt: t } : i.when === "tomorrow" ? { gte: addDays(t, 1), lt: addDays(t, 2) } : i.when === "week" ? { gte: t, lt: addDays(t, 7) } : { gte: t, lt: addDays(t, 1) };
      const rows = await db.activity.findMany({ where: { ownerId: user.id, doneAt: null, dueAt: range }, orderBy: { dueAt: "asc" }, take: 30, select: { type: true, subject: true, dueAt: true, lead: { select: { id: true, name: true } } } });
      return { count: rows.length, items: rows.map((a) => ({ type: a.type, subject: a.subject, due: a.dueAt ? format(a.dueAt, "EEE d MMM h:mm a") : null, lead: a.lead?.name, link: a.lead ? `/crm/leads/${a.lead.id}` : "/crm/tasks" })) };
    },
  },
  {
    name: "lead_stats", kind: "read",
    description: "Count leads the user can see, added between two dates (yyyy-MM-dd), grouped by status, source or agent.",
    input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, groupBy: { type: "string", enum: ["status", "source", "agent"] } }, required: ["groupBy"] },
    allowed: ({ user }) => can(user, "crm.leads"),
    run: async ({ user }, i) => {
      const scope = await leadScope(user); if (!scope) return { total: 0 };
      const from = day(i.from, startOfMonth(new Date())), to = endOfDay(day(i.to, new Date()));
      const where = { AND: [scope, { createdAt: { gte: from, lte: to } }] };
      const by = i.groupBy === "source" ? "sourceId" : i.groupBy === "agent" ? "ownerId" : "statusId";
      const g = await db.lead.groupBy({ by: [by], where, _count: true }) as unknown as { _count: number; [k: string]: unknown }[];
      const ids = g.map((x) => x[by] as string).filter(Boolean);
      const names = new Map<string, string>(by === "sourceId" ? (await db.leadSource.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]) : by === "ownerId" ? (await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]) : (await db.leadStatus.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
      return { from: format(from, "d MMM yyyy"), to: format(to, "d MMM yyyy"), total: g.reduce((s, x) => s + x._count, 0), groups: g.map((x) => ({ name: names.get(x[by] as string) ?? "Not set", leads: x._count })).sort((a, b) => b.leads - a.leads) };
    },
  },
  {
    name: "find_properties", kind: "read",
    description: "Find available listings and projects for a client's request written in any language (e.g. '10 marla house Bahria 2.5 crore tak'). Returns best and similar matches.",
    input_schema: { type: "object", properties: { request: { type: "string" } }, required: ["request"] },
    allowed: ({ user, off }) => (can(user, "crm.matches") || can(user, "inventory.units")) && !off.has("app-inventory"),
    run: async ({ user }, i) => {
      const { understand, aiSearch } = await import("../ai-matcher");
      const text = S(i.request, 600);
      const { want } = await understand(text);
      const r = await aiSearch(user, want, text);
      const one = (x: (typeof r.exact)[number]) => ({ title: x.u.title || x.u.unitNo, link: `/inventory/units/${x.u.id}`, price: x.u.price, size: x.u.size ? `${x.u.size} ${x.u.sizeUnit}` : null, beds: x.u.bedrooms, area: x.u.area || x.u.project?.name, score: x.score, differs: x.diffs });
      return { understood: want, best: r.exact.slice(0, 6).map(one), similar: r.similar.slice(0, 4).map(one), projects: r.projects.slice(0, 4).map(({ p }) => ({ name: p.name, link: `/inventory/projects/${p.id}`, location: p.location, from: p.launchPrice })), more: `/crm/matches/find?q=${encodeURIComponent(text)}` };
    },
  },
  {
    name: "deals_summary", kind: "read",
    description: "Deals the user can see booked or closed between two dates: counts, value, commission, and the list.",
    input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } },
    allowed: ({ user }) => can(user, "crm.deals"),
    run: async ({ user }, i) => {
      const scope = (await scopeWhere(user, "crm.deals")) ?? { id: "-" };
      const from = day(i.from, startOfMonth(new Date())), to = endOfDay(day(i.to, new Date()));
      const rows = await db.deal.findMany({ where: { AND: [scope, { OR: [{ createdAt: { gte: from, lte: to } }, { closedAt: { gte: from, lte: to } }] }] }, select: { id: true, title: true, value: true, commissionAmount: true, stage: { select: { name: true, kind: true } }, owner: { select: { name: true } } }, take: 40, orderBy: { createdAt: "desc" } });
      return { count: rows.length, value: rows.reduce((s, d) => s + (d.value ?? 0), 0), commission: rows.filter((d) => d.stage.kind === "won").reduce((s, d) => s + (d.commissionAmount ?? 0), 0), deals: rows.map((d) => ({ title: d.title, link: `/crm/deals/${d.id}`, stage: d.stage.name, value: d.value, agent: d.owner?.name })) };
    },
  },
  {
    name: "call_stats", kind: "read",
    description: "Calls made between two dates: total, connected, by outcome. Agents get their own; supervisors their team.",
    input_schema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } },
    allowed: ({ user, off }) => can(user, "calls.dialer") || can(user, "calls.assign") || (user.isSuperAdmin && !off.has("app-calls")),
    run: async ({ user }, i) => {
      const from = day(i.from, startOfDay(new Date())), to = endOfDay(day(i.to, new Date()));
      const agents = user.isSuperAdmin || can(user, "calls.assign") ? undefined : [user.id];
      const where = { startedAt: { gte: from, lte: to }, ...(agents && { agentId: { in: agents } }) };
      const [total, connected, outcomes] = await Promise.all([db.callLog.count({ where }), db.callLog.count({ where: { ...where, durationSec: { gt: 0 } } }), db.callLog.groupBy({ by: ["outcome"], where, _count: true })]);
      return { from: format(from, "d MMM"), to: format(to, "d MMM"), who: agents ? "you" : "the team", total, connected, outcomes: outcomes.map((o) => ({ outcome: o.outcome, calls: o._count })) };
    },
  },
  {
    name: "my_attendance", kind: "read",
    description: "The user's OWN attendance for a month (yyyy-MM): days present, late, absent, leave, and each day's times.",
    input_schema: { type: "object", properties: { month: { type: "string" } } },
    allowed: () => true,
    run: async ({ user }, i) => {
      const emp = await myEmployee(user); if (!emp) return { error: "No employee record is linked to this login." };
      const m = /^\d{4}-\d{2}$/.test(S(i.month, 7)) ? new Date(`${S(i.month, 7)}-01T00:00:00`) : startOfMonth(new Date());
      const to = new Date(m.getFullYear(), m.getMonth() + 1, 0);
      const { loadAttendance } = await import("../attendance");
      const att = await loadAttendance([emp], m, to < new Date() ? to : new Date());
      const days = att.get(emp) ?? [];
      const tally: Record<string, number> = {};
      for (const d of days) tally[d.status] = (tally[d.status] ?? 0) + 1;
      return { month: format(m, "MMMM yyyy"), totals: tally, days: days.slice(-31).map((d) => ({ date: format(d.date, "EEE d"), status: d.status, in: d.checkIn ? format(d.checkIn, "h:mm a") : null, out: d.checkOut ? format(d.checkOut, "h:mm a") : null })), link: "/me/attendance" };
    },
  },
  {
    name: "my_leave_balance", kind: "read",
    description: "The user's OWN leave balance per leave type this year, and their pending leave requests.",
    input_schema: { type: "object", properties: {} },
    allowed: () => true,
    run: async ({ user }) => {
      const emp = await myEmployee(user); if (!emp) return { error: "No employee record is linked to this login." };
      const { balancesFor } = await import("../leave");
      const b = (await balancesFor(emp)) as unknown as { type: { name: string }; [k: string]: unknown }[];
      return { balances: b.map(({ type, ...rest }) => ({ type: type.name, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v === "number")) })), link: "/me/leave" };
    },
  },
  {
    name: "find_colleague", kind: "read",
    description: "Find a colleague by name: department, designation, branch, work phone and manager. No private HR data.",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
    allowed: () => true,
    run: async ({ user }, i) => {
      const q = S(i.name, 60); if (q.length < 2) return { people: [] };
      // Phone numbers only for HR: for everyone else a colleague's mobile is private.
      const hr = isHrAdmin(user);
      const rows = await db.employee.findMany({ where: { status: { not: "left" }, fullName: { contains: q } }, take: 8, select: { fullName: true, code: true, phone: true, department: { select: { name: true } }, designation: { select: { name: true } }, branch: { select: { name: true } }, manager: { select: { fullName: true } } } });
      return { people: rows.map((e) => ({ name: e.fullName, code: e.code, department: e.department?.name, designation: e.designation?.name, branch: e.branch?.name, manager: e.manager?.fullName, ...(hr && { phone: e.phone }) })) };
    },
  },
  {
    name: "business_summary", kind: "read",
    description: "OWNER ONLY. Yesterday for the whole business: leads, calls, visits, deals, cash in/out, problems, top agents.",
    input_schema: { type: "object", properties: {} },
    allowed: ({ user }) => user.isSuperAdmin || user.isBoss,
    run: async () => { const { ceoBriefing } = await import("../ceo-briefing"); return ceoBriefing(); },
  },
  {
    name: "how_to", kind: "read",
    description: "How to do something in AMS: searches the tutorials the user can see and returns the steps.",
    input_schema: { type: "object", properties: { question: { type: "string" } }, required: ["question"] },
    allowed: () => true,
    run: async ({ user, off }, i) => {
      const { visibleTutorials } = await import("../tutorial-access");
      const words = S(i.question, 200).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
      const all = visibleTutorials(user, off);
      // Title words count most, then the summary, then the steps.
      const hits = all.map((t) => ({ t, s: words.reduce((n, w) => n + (t.title.toLowerCase().includes(w) ? 4 : 0) + (t.summary.toLowerCase().includes(w) ? 2 : 0) + (t.steps.join(" ").toLowerCase().includes(w) ? 1 : 0), 0) })).filter((x) => x.s).sort((a, b) => b.s - a.s).slice(0, 3);
      return { guides: hits.map(({ t }) => ({ title: t.title, steps: t.steps, tips: t.tips, open: t.href })) };
    },
  },

  // ─── Write tools (agent mode): proposals the user confirms; done by actions.ts with the normal checks ───
  {
    name: "add_lead", kind: "write",
    description: "Propose adding a new lead (the user confirms before it is saved).",
    input_schema: { type: "object", properties: { name: { type: "string" }, phone: { type: "string" }, notes: { type: "string", description: "What the client wants, in English" } }, required: ["name", "phone"] },
    allowed: ({ user }) => can(user, "crm.leads", "create"),
    run: async (_c, i) => ({ summary: `Add lead ${S(i.name, 80)} (${S(i.phone, 20)})${S(i.notes) ? `: ${S(i.notes, 160)}` : ""}` }),
  },
  {
    name: "add_followup", kind: "write",
    description: "Propose a follow-up (task, meeting or site visit) on a lead at a date and time (yyyy-MM-ddTHH:mm, Pakistan time). The user confirms.",
    input_schema: { type: "object", properties: { leadId: { type: "string" }, type: { type: "string", enum: ["task", "meeting", "visit"] }, subject: { type: "string" }, dueAt: { type: "string" } }, required: ["leadId", "type", "subject", "dueAt"] },
    allowed: ({ user }) => can(user, "crm.activities", "create"),
    run: async ({ user }, i) => {
      const scope = await leadScope(user);
      const l = scope ? await db.lead.findFirst({ where: { AND: [scope, { id: S(i.leadId, 40) }] }, select: { name: true } }) : null;
      if (!l) return { error: "Lead not found, or the user can't see it." };
      return { summary: `${S(i.type) === "visit" ? "Site visit" : S(i.type) === "meeting" ? "Meeting" : "Follow-up"} with ${l.name}: "${S(i.subject, 120)}" on ${S(i.dueAt, 16).replace("T", " at ")}` };
    },
  },
  {
    name: "add_note", kind: "write",
    description: "Propose adding a note to a lead's timeline. The user confirms.",
    input_schema: { type: "object", properties: { leadId: { type: "string" }, text: { type: "string" } }, required: ["leadId", "text"] },
    allowed: ({ user }) => can(user, "crm.activities", "create"),
    run: async ({ user }, i) => {
      const scope = await leadScope(user);
      const l = scope ? await db.lead.findFirst({ where: { AND: [scope, { id: S(i.leadId, 40) }] }, select: { name: true } }) : null;
      return l ? { summary: `Note on ${l.name}: "${S(i.text, 200)}"` } : { error: "Lead not found, or the user can't see it." };
    },
  },
  {
    name: "change_lead_status", kind: "write",
    description: "Propose moving a lead to another status (by status name). The user confirms.",
    input_schema: { type: "object", properties: { leadId: { type: "string" }, status: { type: "string" }, note: { type: "string" } }, required: ["leadId", "status"] },
    allowed: ({ user }) => can(user, "crm.leads", "edit"),
    run: async ({ user }, i) => {
      const scope = await leadScope(user);
      const l = scope ? await db.lead.findFirst({ where: { AND: [scope, { id: S(i.leadId, 40) }] }, select: { name: true, status: { select: { name: true } } } }) : null;
      const st = await db.leadStatus.findFirst({ where: { active: true, name: { contains: S(i.status, 60) } }, select: { name: true } });
      if (!l) return { error: "Lead not found, or the user can't see it." };
      if (!st) return { error: `No status called "${S(i.status, 60)}".` };
      return { summary: `Move ${l.name} from ${l.status.name} to ${st.name}${S(i.note) ? ` (note: ${S(i.note, 120)})` : ""}` };
    },
  },
];

/** The tools this person may use right now (write tools only in agent mode). */
export async function toolsFor(user: SessionUser, actions: boolean) {
  const off = await disabledFeatures();
  const c = { user, off };
  return { ctx: c, tools: TOOLS.filter((t) => (t.kind === "read" || actions) && t.allowed(c)) };
}

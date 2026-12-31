// Settings → Workflows (Super Admin only): "when this happens in AMS, do that". Leads have their own rules (CRM →
// Lead rules); these cover the rest — deals, client instalments, expenses, HR requests, late attendance. A workflow is
// one trigger, a few conditions and actions: tell people (in AMS and by email), add a task, write a note.
// Events are fired from the places that save those records; timed ones run with the daily jobs. Server only.
import { startOfMonth, subDays } from "date-fns";
import { db } from "./db";
import { disabledFeatures } from "./features";
import { fmtPKR } from "./crm-shared";

export const WF_TRIGGERS = [
  { key: "lead.created", label: "A new lead comes in", hint: "From any source: forms, Meta, Zameen, typed in." },
  { key: "deal.booked", label: "A deal is booked", hint: "When a deal is added (or a lead converted)." },
  { key: "deal.won", label: "A deal is closed (won)", hint: "When a deal moves to a won stage." },
  { key: "deal.lost", label: "A deal is cancelled", hint: "When a deal moves to a lost stage." },
  { key: "expense.added", label: "An expense is added", hint: "Finance: a new expense entry." },
  { key: "request.submitted", label: "An HR request is sent", hint: "Leave, WFH, attendance correction, loan, expense claim…" },
  { key: "request.decided", label: "An HR request is approved or rejected", hint: "After the last approval step." },
  { key: "installment.overdue", label: "A client instalment is overdue", hint: "Checked every morning; once per instalment." },
  { key: "late.repeat", label: "Someone is late again and again", hint: "Checked every morning; once per person per month." },
] as const;
export type WfTrigger = (typeof WF_TRIGGERS)[number]["key"];

export type WfConditions = { minAmount: number; branchId: string; words: string; types: string[]; decision: "" | "approved" | "rejected"; days: number; times: number };
export type WfActions = { notify: ("owner" | "manager" | "superadmins" | "boss")[]; userIds: string[]; roleIds: string[]; email: boolean; title: string; body: string; task: string; taskHours: number; note: string };
export type WfConfig = { conditions: WfConditions; actions: WfActions };
export const EMPTY_WF: WfConfig = {
  conditions: { minAmount: 0, branchId: "", words: "", types: [], decision: "", days: 3, times: 3 },
  actions: { notify: ["superadmins"], userIds: [], roleIds: [], email: false, title: "", body: "", task: "", taskHours: 24, note: "" },
};
export function wfConfig(raw: string): WfConfig {
  try { const j = JSON.parse(raw) as Partial<WfConfig>; return { conditions: { ...EMPTY_WF.conditions, ...j.conditions }, actions: { ...EMPTY_WF.actions, ...j.actions } }; } catch { return EMPTY_WF; }
}

/** What happened: the record, its people and the words the messages can use ({title}, {amount}, {owner}…). */
export type WfEvent = {
  entityId: string; title: string; link: string; amount?: number; branchId?: string | null; type?: string; decision?: string; text?: string;
  /** The record's person (lead/deal owner, requester, employee's user) and their line manager. */
  ownerId?: string | null; managerId?: string | null; leadId?: string | null; dealId?: string | null;
  vars?: Record<string, string>;
};

const fill = (tpl: string, ev: WfEvent) => tpl.replace(/\{(\w+)\}/g, (m, k: string) => {
  const v: Record<string, string> = { title: ev.title, amount: ev.amount ? fmtPKR(ev.amount) : "", type: ev.type ?? "", decision: ev.decision ?? "", ...ev.vars };
  return k in v ? v[k]! : m;
});

function matches(c: WfConditions, ev: WfEvent, trigger: WfTrigger) {
  if (c.minAmount > 0 && (ev.amount ?? 0) < c.minAmount) return false;
  if (c.branchId && ev.branchId !== c.branchId) return false;
  if (c.types.length && !c.types.includes(ev.type ?? "")) return false;
  if (trigger === "request.decided" && c.decision && ev.decision !== c.decision) return false;
  const words = c.words.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (words.length && !words.some((w) => `${ev.title} ${ev.text ?? ""}`.toLowerCase().includes(w))) return false;
  return true;
}

async function recipients(a: WfActions, ev: WfEvent) {
  const ids = new Set<string>(a.userIds);
  if (a.notify.includes("owner") && ev.ownerId) ids.add(ev.ownerId);
  if (a.notify.includes("manager") && ev.managerId) ids.add(ev.managerId);
  if (a.notify.includes("superadmins") || a.notify.includes("boss")) {
    const OR = [...(a.notify.includes("superadmins") ? [{ isSuperAdmin: true }] : []), ...(a.notify.includes("boss") ? [{ isBoss: true }] : [])];
    for (const u of await db.user.findMany({ where: { active: true, OR }, select: { id: true } })) ids.add(u.id);
  }
  if (a.roleIds.length) for (const u of await db.user.findMany({ where: { active: true, roles: { some: { roleId: { in: a.roleIds } } } }, select: { id: true } })) ids.add(u.id);
  return [...ids];
}

/** Runs one workflow's actions for an event. Returns what it did, in words. */
async function act(wf: { id: string; name: string }, cfg: WfConfig, ev: WfEvent, trigger: WfTrigger) {
  const a = cfg.actions;
  const label = WF_TRIGGERS.find((t) => t.key === trigger)!.label;
  const title = fill(a.title || `${label}: {title}`, ev);
  const body = fill(a.body || "", ev) || undefined;
  const to = await recipients(a, ev);
  const { notify } = await import("./notify");
  for (const id of to) await notify(id, title, { body, link: ev.link, email: a.email, watch: true }).catch(() => {});
  const done = [`told ${to.length}`];
  if (a.task.trim() && (ev.leadId || ev.dealId) && ev.ownerId) {
    await db.activity.create({ data: { type: "task", subject: fill(a.task, ev).slice(0, 180), dueAt: new Date(Date.now() + Math.max(0, a.taskHours) * 3600_000), ownerId: ev.ownerId, leadId: ev.leadId ?? null, dealId: ev.dealId ?? null, createdById: ev.ownerId, body: `Added by the workflow "${wf.name}".` } });
    done.push("task added");
  }
  if (a.note.trim() && (ev.leadId || ev.dealId)) {
    const { logSystem } = await import("./crm");
    await logSystem({ leadId: ev.leadId ?? undefined, dealId: ev.dealId ?? undefined }, fill(a.note, ev).slice(0, 1000), null);
    done.push("note added");
  }
  await db.workflowRun.create({ data: { workflowId: wf.id, entityId: ev.entityId, note: `${ev.title.slice(0, 120)}: ${done.join(", ")}` } });
  await db.workflow.update({ where: { id: wf.id }, data: { runs: { increment: 1 }, lastRunAt: new Date() } });
  return done.join(", ");
}

/** Fire the workflows for an event (never throws; nothing when Workflows is switched off). */
export async function fireWorkflows(trigger: WfTrigger, ev: WfEvent | (() => Promise<WfEvent | null>)) {
  try {
    if ((await disabledFeatures()).has("workflows")) return;
    const list = await db.workflow.findMany({ where: { active: true, trigger } });
    if (!list.length) return;
    const e = typeof ev === "function" ? await ev() : ev;
    if (!e) return;
    for (const wf of list) {
      const cfg = wfConfig(wf.config);
      if (matches(cfg.conditions, e, trigger)) await act(wf, cfg, e, trigger).catch((err) => console.error(`Workflow ${wf.name} failed:`, err));
    }
  } catch (err) { console.error("Workflows:", err); }
}

// ---- Events built from records (so the places that save them only pass an id) ----

export const dealEvent = (trigger: "deal.booked" | "deal.won" | "deal.lost", dealId: string) => fireWorkflows(trigger, async () => {
  const d = await db.deal.findUnique({ where: { id: dealId }, select: { id: true, title: true, value: true, branchId: true, ownerId: true, leadId: true, projectName: true, commissionAmount: true, lostReason: true, owner: { select: { name: true, managerId: true } }, contact: { select: { name: true } }, stage: { select: { name: true } } } });
  if (!d) return null;
  return {
    entityId: d.id, title: d.title, link: `/crm/deals/${d.id}`, amount: d.value ?? 0, branchId: d.branchId, ownerId: d.ownerId, managerId: d.owner?.managerId ?? null, dealId: d.id, leadId: d.leadId,
    text: [d.projectName, d.contact?.name, d.lostReason].filter(Boolean).join(" "),
    vars: { owner: d.owner?.name ?? "", client: d.contact?.name ?? "", project: d.projectName ?? "", stage: d.stage?.name ?? "", commission: d.commissionAmount ? fmtPKR(d.commissionAmount) : "", reason: d.lostReason ?? "" },
  };
});

export const leadCreatedEvent = (leadId: string) => fireWorkflows("lead.created", async () => {
  const l = await db.lead.findUnique({ where: { id: leadId }, select: { id: true, name: true, branchId: true, ownerId: true, budgetMax: true, projectName: true, notes: true, owner: { select: { name: true, managerId: true } }, source: { select: { name: true } }, project: { select: { name: true } } } });
  if (!l) return null;
  return {
    entityId: l.id, title: l.name, link: `/crm/leads/${l.id}`, amount: l.budgetMax ?? 0, branchId: l.branchId, ownerId: l.ownerId, managerId: l.owner?.managerId ?? null, leadId: l.id, type: l.source?.name ?? "",
    text: [l.project?.name, l.projectName, l.notes, l.source?.name].filter(Boolean).join(" "),
    vars: { owner: l.owner?.name ?? "", source: l.source?.name ?? "", project: l.project?.name ?? l.projectName ?? "" },
  };
});

export const expenseEvent = (entryId: string) => fireWorkflows("expense.added", async () => {
  const e = await db.finEntry.findUnique({ where: { id: entryId }, select: { id: true, kind: true, amount: true, description: true, createdById: true, account: { select: { name: true, branch: true } }, category: { select: { name: true } } } });
  if (!e || e.kind !== "out") return null;
  const by = e.createdById ? (await db.user.findUnique({ where: { id: e.createdById }, select: { name: true } }))?.name ?? "" : "";
  const branch = e.account?.branch ? await db.branch.findFirst({ where: { OR: [{ name: e.account.branch }, { code: e.account.branch }] }, select: { id: true } }) : null;
  return {
    entityId: e.id, title: e.description || e.category?.name || "Expense", link: `/finance/entries/${e.id}`, amount: e.amount, branchId: branch?.id ?? null, ownerId: e.createdById, type: e.category?.name ?? "",
    text: `${e.description ?? ""} ${e.category?.name ?? ""} ${e.account?.name ?? ""}`,
    vars: { by, category: e.category?.name ?? "", account: e.account?.name ?? "" },
  };
});

export const requestEvent = (trigger: "request.submitted" | "request.decided", requestId: string) => fireWorkflows(trigger, async () => {
  const r = await db.approvalRequest.findUnique({ where: { id: requestId }, select: { id: true, type: true, title: true, summary: true, status: true, requesterId: true, employee: { select: { fullName: true, userId: true, branchId: true, managerId: true, manager: { select: { userId: true } } } } } });
  if (!r) return null;
  return {
    entityId: r.id, title: r.title, link: `/approvals?open=${r.id}`, branchId: r.employee?.branchId ?? null, type: r.type, decision: r.status, text: r.summary ?? "",
    ownerId: r.employee?.userId ?? r.requesterId, managerId: r.employee?.manager?.userId ?? null,
    vars: { employee: r.employee?.fullName ?? "", status: r.status },
  };
});

/** Daily: overdue instalments and repeated lateness (each fires once per record). */
export async function runTimedWorkflows(now = new Date()) {
  if ((await disabledFeatures()).has("workflows")) return;
  const list = await db.workflow.findMany({ where: { active: true, trigger: { in: ["installment.overdue", "late.repeat"] } } });
  for (const wf of list) {
    const cfg = wfConfig(wf.config);
    const done = new Set((await db.workflowRun.findMany({ where: { workflowId: wf.id }, select: { entityId: true } })).map((r) => r.entityId));
    if (wf.trigger === "installment.overdue") {
      const due = await db.installment.findMany({
        where: { dueDate: { lt: subDays(now, Math.max(0, cfg.conditions.days)) } },
        select: { id: true, amount: true, paidAmount: true, dueDate: true, label: true, plan: { select: { deal: { select: { id: true, title: true, branchId: true, ownerId: true, leadId: true, owner: { select: { name: true, managerId: true } }, contact: { select: { name: true, phone: true } } } } } } },
        take: 500,
      });
      for (const i of due) {
        const left = i.amount - i.paidAmount, d = i.plan?.deal;
        if (left <= 0 || !d || done.has(i.id)) continue;
        const ev: WfEvent = {
          entityId: i.id, title: d.title, link: `/crm/deals/${d.id}`, amount: left, branchId: d.branchId, ownerId: d.ownerId, managerId: d.owner?.managerId ?? null, dealId: d.id, leadId: d.leadId,
          vars: { owner: d.owner?.name ?? "", client: d.contact?.name ?? "", due: i.dueDate.toLocaleDateString("en-GB", { day: "numeric", month: "short" }), days: String(Math.floor((+now - +i.dueDate) / 86400_000)), instalment: i.label ?? "" },
        };
        if (matches(cfg.conditions, ev, "installment.overdue")) await act(wf, cfg, ev, "installment.overdue").catch((e) => console.error("Workflow failed:", e));
      }
    } else {
      const month = startOfMonth(now);
      const emps = await db.employee.findMany({ where: { status: { not: "left" } }, select: { id: true, fullName: true, userId: true, branchId: true, manager: { select: { userId: true } } } });
      const { loadAttendance } = await import("./attendance");
      const att = await loadAttendance(emps.map((e) => e.id), month, now);
      const key = month.toISOString().slice(0, 7);
      for (const e of emps) {
        const late = (att.get(e.id) ?? []).filter((d) => d.lateMin > 0);
        const id = `${e.id}:${key}`;
        if (late.length < Math.max(1, cfg.conditions.times) || done.has(id)) continue;
        const ev: WfEvent = { entityId: id, title: e.fullName, link: `/hr/employees/${e.id}?tab=attendance`, branchId: e.branchId, ownerId: e.userId, managerId: e.manager?.userId ?? null, vars: { employee: e.fullName, times: String(late.length), minutes: String(late.reduce((s, d) => s + d.lateMin, 0)) } };
        if (matches(cfg.conditions, ev, "late.repeat")) await act(wf, cfg, ev, "late.repeat").catch((err) => console.error("Workflow failed:", err));
      }
    }
  }
}

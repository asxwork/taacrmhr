import { db } from "./db";
import { notify } from "./notify";
import { renderTemplate } from "./notify-templates";
import { deleteUpload } from "./files";
import { addEvent } from "./hr";
import { APPROVAL_TYPES } from "./hr-shared";
import type { SessionUser } from "./auth";

// Generic multi-step approvals. A flow (per request type) is an ordered list of steps; each step is
// approved by the employee's manager, by HR (anyone with company-wide HR edit access), or by a named user.
// When the last step approves, the type's handler applies the change.

export type Step = { kind: "manager" | "hr" | "user"; userId?: string };

/** Owner's rule (Dec 2026): every HR request is approved by HR and the Super Admins, not managers or named people.
 *  HR settings → Approvals → "Only HR and Super Admins approve" (on unless set to "0"). */
export const HR_ONLY_KEY = "hr.approvals.hrOnly";
export async function hrOnlyApprovals() {
  return (await db.setting.findUnique({ where: { key: HR_ONLY_KEY } }))?.value !== "0";
}

export async function flowSteps(type: string): Promise<Step[]> {
  if (await hrOnlyApprovals()) return [{ kind: "hr" }];
  const flow = await db.approvalFlow.findUnique({ where: { type } });
  try {
    const steps = flow?.active ? (JSON.parse(flow.steps) as Step[]) : [];
    return steps.length ? steps : [{ kind: "hr" }];
  } catch {
    return [{ kind: "hr" }];
  }
}

/** Users with company-wide HR edit rights, plus Super Admins. Worked out exactly like a signed-in user's access
 *  (roles + personal exceptions in Settings → Users), so whoever HR pages treat as HR admin also gets HR requests. */
export async function hrApproverIds() {
  const { loadUserById } = await import("./auth");
  const { isHrAdmin } = await import("./permissions");
  const perm = { module: "hr.employees", action: "edit", scope: "all" };
  const candidates = await db.user.findMany({
    where: {
      active: true,
      OR: [{ isSuperAdmin: true }, { roles: { some: { role: { permissions: { some: perm } } } } }, { permissionOverrides: { some: perm } }],
    },
    select: { id: true },
  });
  const out: string[] = [];
  for (const c of candidates) { const u = await loadUserById(c.id); if (u && isHrAdmin(u)) out.push(u.id); }
  return out;
}

type RequestCore = { type: string; step: number; employeeId: string; requesterId: string | null };

/** Who can act on the request's current step. A manager step with no manager falls through to HR. */
export async function approversFor(req: RequestCore) {
  // HR-only: whatever step an older request was on, HR and the Super Admins act on it.
  if (await hrOnlyApprovals()) return hrApproverIds();
  const step = (await flowSteps(req.type))[req.step];
  if (!step) return [];
  // A named approver or manager whose login is switched off (left, suspended) can't act: HR gets it instead.
  const active = async (id: string | null | undefined) => !!id && !!(await db.user.findFirst({ where: { id, active: true }, select: { id: true } }));
  if (step.kind === "user" && step.userId && (await active(step.userId))) return [step.userId];
  if (step.kind === "manager") {
    const emp = await db.employee.findUnique({ where: { id: req.employeeId }, select: { manager: { select: { userId: true } } } });
    if (await active(emp?.manager?.userId)) return [emp!.manager!.userId!];
  }
  return hrApproverIds();
}

export async function canAct(user: SessionUser, req: RequestCore & { status: string }) {
  if (req.status !== "pending") return false;
  if (user.isSuperAdmin) return true;
  const approvers = await approversFor(req);
  if (!approvers.includes(user.id)) return false;
  // HR admins may approve any request on their step: their own, and ones they sent for someone else (owner, Dec 2026).
  if ((await import("./permissions")).isHrAdmin(user)) return true;
  // Anyone else (e.g. a line manager) can't approve a request about themselves.
  return !(await db.employee.findFirst({ where: { id: req.employeeId, userId: user.id }, select: { id: true } }));
}

export async function submitRequest(input: { type: string; employeeId: string; requesterId: string; title: string; summary?: string; payload: unknown }) {
  const req = await db.approvalRequest.create({
    data: {
      type: input.type, employeeId: input.employeeId, requesterId: input.requesterId, title: input.title,
      summary: input.summary ?? null, payload: JSON.stringify(input.payload ?? {}),
      actions: { create: { step: 0, userId: input.requesterId, decision: "submitted" } },
    },
  });
  const msg = await renderTemplate("approval_needed", { title: input.title, type: APPROVAL_TYPES[input.type] ?? input.type });
  const self = (await db.employee.findUnique({ where: { id: input.employeeId }, select: { userId: true } }))?.userId;
  for (const id of await approversFor(req)) {
    if (id !== input.requesterId && id !== self) await notify(id, msg.title, { body: msg.body, link: `/approvals?open=${req.id}`, email: true });
  }
  void import("./workflows").then((w) => w.requestEvent("request.submitted", req.id));
  return req;
}

export async function decide(user: SessionUser, requestId: string, decision: "approved" | "rejected", comment?: string) {
  const req = await db.approvalRequest.findUnique({ where: { id: requestId } });
  if (!req || !(await canAct(user, req))) return { error: "You can't act on this request." };
  if (decision === "rejected" && !comment) return { error: "Add a reason when rejecting." };

  await db.approvalAction.create({ data: { requestId, step: req.step, userId: user.id, decision, comment: comment || null } });
  const steps = await flowSteps(req.type);

  if (decision === "rejected") {
    await db.approvalRequest.update({ where: { id: requestId }, data: { status: "rejected", decidedAt: new Date() } });
    await onRejected(req, "rejected");
    const msg = await renderTemplate("rejected", { title: req.title, actor: user.name, reason: comment ?? "" });
    await notify(req.requesterId, msg.title, { body: msg.body, link: `/approvals?open=${req.id}`, email: true });
    void import("./workflows").then((w) => w.requestEvent("request.decided", req.id));
    return { ok: true };
  }

  const next = req.step + 1;
  if (next < steps.length) {
    const advanced = await db.approvalRequest.update({ where: { id: requestId }, data: { step: next } });
    for (const id of await approversFor(advanced)) await notify(id, `Approval needed: ${req.title}`, { body: `Approved by ${user.name}, now with you`, link: `/approvals?open=${req.id}`, email: true });
    return { ok: true };
  }

  await db.approvalRequest.update({ where: { id: requestId }, data: { status: "approved", decidedAt: new Date() } });
  await onApproved(req, user.id);
  const msg = await renderTemplate("approved", { title: req.title, actor: user.name });
  await notify(req.requesterId, msg.title, { body: msg.body, link: `/approvals?open=${req.id}`, email: true });
  void import("./workflows").then((w) => w.requestEvent("request.decided", req.id));
  return { ok: true };
}

export async function cancelRequest(user: SessionUser, requestId: string) {
  const req = await db.approvalRequest.findUnique({ where: { id: requestId } });
  if (!req || req.status !== "pending" || req.requesterId !== user.id) return { error: "You can't cancel this request." };
  await db.approvalRequest.update({ where: { id: requestId }, data: { status: "cancelled", decidedAt: new Date() } });
  await db.approvalAction.create({ data: { requestId, step: req.step, userId: user.id, decision: "cancelled" } });
  await onRejected(req, "cancelled");
  return { ok: true };
}

// ─── Type handlers ───────────────────────────────────────────

const ID_KEYS = ["cnic", "cnicIssued", "cnicExpiry", "passportNo", "passportExpiry", "licenseNo", "licenseExpiry"];

type Req = { id: string; type: string; employeeId: string; payload: string; title: string; requesterId?: string | null };
const parse = <T,>(s: string) => { try { return JSON.parse(s) as T; } catch { return {} as T; } };

async function onApproved(req: Req, actorId: string) {
  switch (req.type) {
    case "profile_update": {
      const p = parse<import("./profile-requests").ProfilePayload>(req.payload);
      const { SELF_KEYS, selfFields } = await import("./profile-requests");
      const allowed = new Set<string>([...SELF_KEYS(), ...ID_KEYS]);
      const dates = new Set(selfFields().filter((f) => f.kind === "date").map((f) => f.key));
      const bools = new Set(selfFields().filter((f) => f.kind === "bool").map((f) => f.key));
      const data: Record<string, unknown> = Object.fromEntries(Object.entries(p.changes ?? {}).filter(([k]) => allowed.has(k))
        .map(([k, v]) => [k, v && (dates.has(k) || /Issued|Expiry$/.test(k)) ? new Date(`${v}T00:00:00`) : bools.has(k) ? v === "true" : v]));
      const emp = await db.employee.findUnique({ where: { id: req.employeeId } });
      if (!emp) break;
      if (["firstName", "middleName", "lastName"].some((k) => k in data)) {
        const pick = (k: "firstName" | "middleName" | "lastName") => (k in data ? (data[k] as string | null) : emp[k]);
        const fullName = [pick("firstName"), pick("middleName"), pick("lastName")].filter(Boolean).join(" ");
        if (fullName) data.fullName = fullName;
      }
      if (p.photo) {
        if (emp.photo && emp.photo !== p.photo) await deleteUpload(emp.photo).catch(() => {});
        data.photo = p.photo;
      }
      if (Object.keys(data).length) await db.employee.update({ where: { id: emp.id }, data: data as never });
      if (emp.userId && (data.fullName || "phone" in data)) {
        await db.user.update({ where: { id: emp.userId }, data: { ...(data.fullName ? { name: data.fullName as string } : {}), ...("phone" in data ? { phone: (data.phone as string | null) ?? null } : {}) } });
      }
      const day = (v?: string | null) => (v ? new Date(`${v}T00:00:00`) : null);
      for (const r of p.relatives ?? []) {
        await db.employeeRelative.create({ data: { employeeId: emp.id, name: r.name, relation: r.relation, dob: day(r.dob), cnic: r.cnic ?? null, phone: r.phone ?? null, dependent: !!r.dependent, emergency: !!r.emergency } });
        if (r.emergency) await db.employee.update({ where: { id: emp.id }, data: { emergencyName: r.name, emergencyRelation: r.relation, emergencyPhone: r.phone ?? null } });
      }
      for (const q of p.qualifications ?? []) {
        await db.employeeQualification.create({ data: { employeeId: emp.id, kind: q.kind, title: q.title, institution: q.institution ?? null, from: day(q.from), to: day(q.to), grade: q.grade ?? null, notes: q.notes ?? null } });
      }
      await addEvent(emp.id, "note", "Profile updated (approved request)", { details: [...Object.keys(data), ...(p.relatives?.length ? ["relatives"] : []), ...(p.qualifications?.length ? ["qualifications"] : [])].join(", "), byId: actorId });
      break;
    }
    case "leave": {
      const { leaveRequestId } = parse<{ leaveRequestId: string }>(req.payload);
      if (leaveRequestId) await (await import("./leave")).onLeaveDecision(leaveRequestId, "approved", actorId);
      break;
    }
    case "loan": {
      const { loanId } = parse<{ loanId: string }>(req.payload);
      if (loanId) await db.loan.updateMany({ where: { id: loanId, status: "pending" }, data: { status: "active" } });
      break;
    }
    case "expense": {
      const { expenseId } = parse<{ expenseId: string }>(req.payload);
      if (expenseId) await db.expense.updateMany({ where: { id: expenseId, status: "pending" }, data: { status: "approved" } });
      break;
    }
    case "attendance_correction": {
      await (await import("./attendance")).applyCorrection(req.employeeId, parse(req.payload), actorId);
      break;
    }
    case "document": {
      const { documentId } = parse<{ documentId: string }>(req.payload);
      if (documentId) await db.employeeDocument.updateMany({ where: { id: documentId, employeeId: req.employeeId }, data: { verified: true } });
      break;
    }
    case "salary_revision": {
      const { revisionIds } = parse<{ revisionIds: string[] }>(req.payload);
      if (revisionIds?.length) await (await import("./compensation")).applyRevisions(revisionIds, actorId);
      break;
    }
    case "leave_encashment": {
      const { encashmentId } = parse<{ encashmentId: string }>(req.payload);
      if (encashmentId) await (await import("./compensation")).approveEncashment(encashmentId, actorId);
      break;
    }
    case "device_change": {
      const { deviceId } = parse<{ deviceId: string }>(req.payload);
      if (deviceId) await (await import("./devices")).approveDevice(deviceId);
      break;
    }
    default:
      // WFH, travel, promotion, resignation… (lib/request-types.ts)
      await (await import("./requests")).applyTypedRequest(req, actorId);
  }
}

async function onRejected(req: Req, status: "rejected" | "cancelled") {
  if (req.type === "profile_update") {
    const { photo } = parse<{ photo?: string }>(req.payload);
    if (photo) await deleteUpload(photo).catch(() => {}); // the uploaded photo was never used
  }
  if (req.type === "loan" || req.type === "expense") {
    const p = parse<{ loanId?: string; expenseId?: string }>(req.payload);
    if (p.loanId) await db.loan.updateMany({ where: { id: p.loanId, status: "pending" }, data: { status } });
    if (p.expenseId) await db.expense.updateMany({ where: { id: p.expenseId, status: "pending" }, data: { status } });
  }
  if (req.type === "leave") {
    const { leaveRequestId } = parse<{ leaveRequestId: string }>(req.payload);
    if (leaveRequestId) await (await import("./leave")).onLeaveDecision(leaveRequestId, status);
  }
  if (req.type === "salary_revision") {
    const { revisionIds } = parse<{ revisionIds: string[] }>(req.payload);
    if (revisionIds?.length) await (await import("./compensation")).closeRevisions(revisionIds, status);
  }
  if (req.type === "leave_encashment") {
    const { encashmentId } = parse<{ encashmentId: string }>(req.payload);
    if (encashmentId) await (await import("./compensation")).closeEncashment(encashmentId, status);
  }
  if (req.type === "device_change") {
    const { deviceId } = parse<{ deviceId: string }>(req.payload);
    if (deviceId) await (await import("./devices")).rejectDevice(deviceId);
  }
  if (req.type === "document") {
    const { documentId } = parse<{ documentId: string }>(req.payload);
    const doc = documentId ? await db.employeeDocument.findFirst({ where: { id: documentId, employeeId: req.employeeId, verified: false } }) : null;
    if (doc) {
      await deleteUpload(doc.path);
      await db.employeeDocument.delete({ where: { id: doc.id } });
    }
  }
}

/** Pending requests the user can act on right now. */
export async function pendingForUser(user: SessionUser) {
  const pending = await db.approvalRequest.findMany({
    where: { status: "pending" },
    include: { employee: { select: { fullName: true, code: true } }, requester: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const out = [];
  for (const r of pending) if (await canAct(user, r)) out.push(r);
  return out;
}

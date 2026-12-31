// Undo approvals that were meant to be rejections. Until 31 Dec 2026, pressing Reject in Approvals saved the request
// as Approved (the pressed button never reached the server). This turns such a request into a rejection and reverses
// what the approval changed, as far as it can be reversed safely; anything else is listed for HR to fix by hand.

import { startOfDay } from "date-fns";
import { db } from "./db";
import { notify } from "./notify";
import { addEvent } from "./hr";
import { APPROVAL_TYPES } from "./hr-shared";
import type { SessionUser } from "./auth";

/** When the fixed Reject first ran (set by decideRequest). Approvals before it happened while the bug was live. */
export const REJECT_FIX_KEY = "approvals.rejectFixAt";
export async function markRejectFixLive() {
  await db.setting.upsert({ where: { key: REJECT_FIX_KEY }, update: {}, create: { key: REJECT_FIX_KEY, value: new Date().toISOString() } }).catch(() => {});
}
export async function rejectFixAt(): Promise<Date | null> {
  const v = (await db.setting.findUnique({ where: { key: REJECT_FIX_KEY } }))?.value;
  return v && !Number.isNaN(Date.parse(v)) ? new Date(v) : null;
}

type Req = { id: string; type: string; employeeId: string; payload: string; title: string; requesterId: string | null; decidedAt: Date | null };
const parse = <T,>(s: string): T => { try { return JSON.parse(s) as T; } catch { return {} as T; } };
const day = (v?: string | null) => (v && !Number.isNaN(Date.parse(v)) ? startOfDay(new Date(`${v.slice(0, 10)}T00:00:00`)) : null);

export type UndoPlan = {
  /** What Undo will put back by itself. */
  auto: string[];
  /** What HR has to check or fix by hand. */
  manual: string[];
  /** The month it touches (yyyy-MM), to warn when its payroll is already approved. */
  month: string | null;
  /** False when nothing can be reversed safely: Undo only marks it rejected. */
  reversible: boolean;
};

type P = { leaveRequestId?: string; loanId?: string; expenseId?: string; documentId?: string; deviceId?: string; date?: string; from?: string; to?: string; checkIn?: string; checkOut?: string; revisionIds?: string[]; encashmentId?: string };

/** What undoing this approval does, without changing anything. */
export async function undoPlan(req: Req): Promise<UndoPlan> {
  const p = parse<P>(req.payload);
  const plan: UndoPlan = { auto: [], manual: [], month: null, reversible: true };
  const monthOf = (d: Date | null | undefined) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : null);
  switch (req.type) {
    case "leave": {
      const l = p.leaveRequestId ? await db.leaveRequest.findUnique({ where: { id: p.leaveRequestId }, select: { status: true, days: true, from: true } }) : null;
      if (l?.status === "approved") plan.auto.push(`Leave marked rejected: ${l.days} day${l.days === 1 ? "" : "s"} go back to the balance, the days count as normal attendance again`);
      else plan.manual.push("The leave itself was already changed; nothing to put back");
      plan.month = monthOf(l?.from);
      break;
    }
    case "attendance_correction":
      plan.auto.push(`The corrected time${p.checkIn && p.checkOut ? "s" : ""}${p.checkIn ? ` (in ${p.checkIn})` : ""}${p.checkOut ? ` (out ${p.checkOut})` : ""} removed; the day goes back to the machine punches`);
      plan.month = monthOf(day(p.date));
      break;
    case "overtime":
      plan.auto.push("The overtime no longer counts on the timesheet or in payroll");
      plan.month = monthOf(day(p.date));
      break;
    case "wfh": case "travel": case "official_duty": case "relaxation":
      plan.auto.push(req.type === "relaxation" ? "The waived late / early exit counts again" : "The days marked present go back to what the punches say (absent if no punch)");
      plan.month = monthOf(day(p.from ?? p.date));
      break;
    case "shift_adjustment":
      plan.auto.push("The day's adjusted timing taken off the roster; the normal shift applies again");
      plan.month = monthOf(day(p.date));
      break;
    case "cpl":
      plan.auto.push("The extra leave day (CPL) taken back off the balance");
      break;
    case "loan": {
      const loan = p.loanId ? await db.loan.findUnique({ where: { id: p.loanId }, select: { status: true, _count: { select: { repayments: true } } } }) : null;
      if (loan?.status === "active" && !loan._count.repayments) plan.auto.push("Loan / advance cancelled before any instalment was taken");
      else { plan.manual.push("Instalments were already taken in payroll: settle the loan by hand (HR → Loans)"); plan.reversible = false; }
      break;
    }
    case "expense": {
      const e = p.expenseId ? await db.expense.findUnique({ where: { id: p.expenseId }, select: { status: true, date: true } }) : null;
      if (e?.status === "approved") plan.auto.push("Expense claim marked rejected, so it isn't paid in payroll");
      else { plan.manual.push("The expense was already paid: recover it by hand (deduction or adjustment)"); plan.reversible = false; }
      plan.month = monthOf(e?.date);
      break;
    }
    case "document": plan.auto.push("The document is marked not verified again (the file is kept)"); break;
    case "device_change": plan.auto.push("The new check-in device is blocked again"); break;
    case "ticket": plan.auto.push("Nothing else changed: only marked rejected"); break;
    default: {
      // Promotion, transfer, resignation, salary revision, leave encashment, profile update, job requisition…
      plan.reversible = false;
      plan.manual.push(`${APPROVAL_TYPES[req.type] ?? req.type}: AMS can't safely put this back by itself. Undo marks it rejected; change the employee's record back by hand.`);
    }
  }
  if (plan.month) {
    const run = await db.payrollRun.findUnique({ where: { month: plan.month }, select: { status: true } });
    if (run && run.status !== "draft") plan.manual.push(`Payroll for ${plan.month} is already ${run.status}: the payslip won't change by itself. Adjust it next month or re-open that payroll.`);
  }
  return plan;
}

/** Turn a wrongly approved request into a rejection and reverse what it changed (see undoPlan). */
export async function undoApproval(user: SessionUser, requestId: string, reason: string, tell: boolean) {
  const req = await db.approvalRequest.findUnique({ where: { id: requestId } });
  if (!req) return { error: "Request not found." };
  if (req.status !== "approved") return { error: "Only approved requests can be undone." };
  const p = parse<P>(req.payload);
  const plan = await undoPlan(req);
  const emp = await db.employee.findUnique({ where: { id: req.employeeId }, select: { id: true, shiftId: true } });

  // Reverse first, then mark rejected, so a failure halfway leaves it approved (and can be tried again).
  switch (req.type) {
    case "leave":
      if (p.leaveRequestId) await db.leaveRequest.updateMany({ where: { id: p.leaveRequestId, status: "approved" }, data: { status: "rejected", decidedAt: new Date() } });
      break;
    case "attendance_correction":
      if (p.date) await (await import("./attendance")).undoCorrection(req.employeeId, { date: p.date, checkIn: p.checkIn, checkOut: p.checkOut }, user.id);
      break;
    case "wfh": case "travel": case "official_duty": case "relaxation": {
      const from = day(p.from ?? p.date), to = day(p.to ?? p.date);
      const what = req.type === "wfh" ? "Work from home" : req.type === "travel" ? "Travel:" : req.type === "official_duty" ? "Official duty:" : "Relaxation:";
      if (from && to && emp) await db.attendanceDay.deleteMany({ where: { employeeId: emp.id, date: { gte: from, lte: to }, corrected: true, note: { startsWith: what } } });
      break;
    }
    case "shift_adjustment": {
      const d = day(p.date);
      if (d && emp) await db.rosterDay.deleteMany({ where: { employeeId: emp.id, date: d, note: "Approved shift adjustment" } });
      break;
    }
    case "cpl": {
      const b = await db.leaveBalance.findFirst({ where: { employeeId: req.employeeId, note: { startsWith: "CPL" }, adjusted: { gt: 0 } }, orderBy: { year: "desc" } });
      if (b) await db.leaveBalance.update({ where: { id: b.id }, data: { adjusted: { decrement: 1 }, note: `CPL undone (${new Date().toISOString().slice(0, 10)})` } });
      break;
    }
    case "loan":
      if (p.loanId && plan.reversible) await db.loan.updateMany({ where: { id: p.loanId, status: "active", repayments: { none: {} } }, data: { status: "rejected" } });
      break;
    case "expense":
      if (p.expenseId) await db.expense.updateMany({ where: { id: p.expenseId, status: "approved" }, data: { status: "rejected" } });
      break;
    case "document":
      if (p.documentId) await db.employeeDocument.updateMany({ where: { id: p.documentId, employeeId: req.employeeId }, data: { verified: false } });
      break;
    case "device_change":
      if (p.deviceId) await db.checkinDevice.updateMany({ where: { id: p.deviceId }, data: { status: "rejected" } });
      break;
  }

  const comment = `Undone: this was approved by mistake (the Reject button saved it as Approved).${reason ? ` ${reason}` : ""}`.slice(0, 1000);
  await db.approvalAction.create({ data: { requestId: req.id, step: req.step, userId: user.id, decision: "rejected", comment } });
  await db.approvalRequest.update({ where: { id: req.id }, data: { status: "rejected", decidedAt: new Date() } });
  await addEvent(req.employeeId, "note", `Approval undone: ${req.title}`, { details: comment, byId: user.id }).catch(() => {});
  if (tell && req.requesterId) {
    await notify(req.requesterId, `Correction: ${req.title} is rejected`, {
      body: `This request was shown as approved by mistake. It is rejected.${reason ? ` Reason: ${reason}` : ""}`, link: `/approvals?tab=mine&open=${req.id}`, email: true,
    }).catch(() => {});
  }
  return { ok: true as const, manual: plan.manual };
}

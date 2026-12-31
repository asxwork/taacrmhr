// A closed deal's closing date: only a Super Admin changes it. Anyone else asks, and a Super Admin approves (owner,
// Dec 2026). Every change is written on the deal's timeline.
import { db } from "./db";
import { notify } from "./notify";
import { audit } from "./audit";
import { logSystem } from "./crm";
import { fmtDate } from "./utils";
import type { SessionUser } from "./auth";

/** A Karachi calendar day from a yyyy-mm-dd input (midday, so no time zone moves it to another day). */
export const dayFromInput = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00+05:00`) : null);
const sameDay = (a: Date | null, b: Date) => !!a && fmtDate(a) === fmtDate(b);

async function superAdminIds() {
  return (await db.user.findMany({ where: { active: true, isSuperAdmin: true }, select: { id: true } })).map((u) => u.id);
}

/** Super Admin: change it now. Anyone else: a request to the Super Admins. */
export async function changeCloseDate(user: SessionUser, deal: { id: string; title: string; closedAt: Date | null }, to: Date, reason: string | null) {
  if (sameDay(deal.closedAt, to)) return { ok: true, message: "That is already the closing date." };
  if (to.getTime() > Date.now() + 86_400_000) return { error: "The closing date can't be in the future." };
  if (user.isSuperAdmin) {
    await db.deal.update({ where: { id: deal.id }, data: { closedAt: to } });
    await logSystem({ dealId: deal.id }, `Closing date changed: ${fmtDate(deal.closedAt)} → ${fmtDate(to)}${reason ? ` (${reason})` : ""}`, user.id);
    await audit(user.id, "update", "deal", deal.id, `Closing date of ${deal.title}: ${fmtDate(deal.closedAt)} → ${fmtDate(to)}`);
    return { ok: true, message: "Closing date changed." };
  }
  if (!reason) return { error: "Write why the date should change, so the Super Admin can decide." };
  // One open request per deal: a new one replaces the old.
  await db.dealDateRequest.updateMany({ where: { dealId: deal.id, status: "pending" }, data: { status: "rejected", note: "Replaced by a newer request", decidedAt: new Date() } });
  await db.dealDateRequest.create({ data: { dealId: deal.id, fromDate: deal.closedAt, toDate: to, reason, byId: user.id, byName: user.name } });
  await logSystem({ dealId: deal.id }, `${user.name} asked to change the closing date ${fmtDate(deal.closedAt)} → ${fmtDate(to)} (${reason})`, user.id);
  for (const id of await superAdminIds()) {
    await notify(id, `Approve a deal's closing date: ${deal.title}`, { body: `${user.name}: ${fmtDate(deal.closedAt)} → ${fmtDate(to)} · ${reason}`, link: `/crm/deals/${deal.id}`, watch: true });
  }
  return { ok: true, message: "Sent to the Super Admin to approve." };
}

/** Super Admin approves or rejects a pending request. */
export async function decideCloseDate(user: SessionUser, requestId: string, approve: boolean, note: string | null) {
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can approve closing dates." };
  const req = await db.dealDateRequest.findUnique({ where: { id: requestId } });
  if (!req || req.status !== "pending") return { error: "This request was already decided." };
  const deal = await db.deal.findUnique({ where: { id: req.dealId }, select: { id: true, title: true, closedAt: true } });
  if (!deal) return { error: "Deal not found." };
  await db.dealDateRequest.update({ where: { id: req.id }, data: { status: approve ? "approved" : "rejected", decidedById: user.id, decidedBy: user.name, decidedAt: new Date(), note } });
  if (approve) {
    await db.deal.update({ where: { id: deal.id }, data: { closedAt: req.toDate } });
    await audit(user.id, "update", "deal", deal.id, `Closing date of ${deal.title}: ${fmtDate(deal.closedAt)} → ${fmtDate(req.toDate)} (asked by ${req.byName})`);
  }
  await logSystem({ dealId: deal.id }, `${user.name} ${approve ? "approved" : "rejected"} the closing date ${fmtDate(req.toDate)}${note ? ` (${note})` : ""}`, user.id);
  if (req.byId) await notify(req.byId, `Closing date ${approve ? "approved" : "not approved"}: ${deal.title}`, { body: `${fmtDate(req.toDate)}${note ? ` · ${note}` : ""}`, link: `/crm/deals/${deal.id}` });
  return { ok: true, message: approve ? "Approved: the closing date is changed." : "Rejected." };
}

/** New closed deal from someone who isn't a Super Admin: the deal closes today; any other day goes for approval. */
export async function closeDateOnCreate(user: SessionUser, picked: Date | null) {
  const today = new Date();
  if (!picked || user.isSuperAdmin || sameDay(picked, today)) return { closedAt: picked ?? today, ask: null as Date | null };
  return { closedAt: today, ask: picked };
}

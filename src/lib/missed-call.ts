import { db } from "./db";
import { phoneKey } from "./crm-shared";

/**
 * A missed inbound call: whoever looks after that number gets a "call back" task due now — the lead's responsible
 * person when the number is a lead, the calling agent when it's in a campaign (the number comes back first in their
 * queue as a callback), else the agent whose phone rang. Not twice for the same number while one is still open.
 */
export async function missedCallFollowUp(phone: string, rangFor: string) {
  if ((await (await import("./features")).disabledFeatures()).has("calls-missedcb")) return;
  const key = phoneKey(phone);
  if (!key) return;
  const lead = await db.lead.findFirst({ where: { phoneKey: key, status: { kind: "open" } }, select: { id: true, name: true, ownerId: true, branchId: true }, orderBy: { createdAt: "desc" } });
  const owner = lead?.ownerId ?? rangFor;
  if (lead) {
    const open = await db.activity.findFirst({ where: { leadId: lead.id, doneAt: null, subject: { startsWith: "Call back: missed call" } } });
    if (!open) {
      await db.activity.create({ data: { type: "call", subject: `Call back: missed call from ${lead.name}`, body: `They called ${phone} and nobody answered.`, dueAt: new Date(), leadId: lead.id, ownerId: owner, branchId: lead.branchId } });
      await (await import("./notify")).notify(owner, `Missed call from ${lead.name}`, { body: "A call-back is on your list.", link: `/crm/leads/${lead.id}` }).catch(() => {});
    }
    return;
  }
  const target = await db.callTarget.findFirst({ where: { phoneKey: key, assigneeId: { not: null }, campaign: { status: "active" } }, orderBy: { lastCalledAt: { sort: "desc", nulls: "last" } } });
  if (target) {
    await db.callTarget.update({ where: { id: target.id }, data: { status: "callback", callbackAt: new Date(), notes: [target.notes, `Missed their call (${new Date().toLocaleString("en-GB", { timeZone: "Asia/Karachi" })})`].filter(Boolean).join("\n") } });
    if (target.assigneeId !== rangFor) await (await import("./notify")).notify(target.assigneeId, `Missed call from ${target.name ?? phone}`, { body: "It's first in your calling queue now.", link: "/calls" }).catch(() => {});
    return;
  }
  const open = await db.activity.findFirst({ where: { ownerId: rangFor, doneAt: null, subject: `Call back: missed call from ${phone}` } });
  if (!open) await db.activity.create({ data: { type: "call", subject: `Call back: missed call from ${phone}`, body: "An unknown number called and nobody answered.", dueAt: new Date(), ownerId: rangFor } });
}

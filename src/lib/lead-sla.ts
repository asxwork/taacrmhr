import { db } from "./db";

/**
 * Lead SLA (switched off by default: Settings → Apps & features → "Leads: response time (SLA)"). A new lead must
 * get its first call / message / meeting within the SLA minutes (Setting "crm.sla.minutes", default 15). When it's
 * late, the lead's agent and their manager are told once (LeadEvent kind "sla"); Reports → Response time lists it.
 */
export const SLA_KEY = "crm.sla.minutes";
export async function slaMinutes() {
  const v = Number((await db.setting.findUnique({ where: { key: SLA_KEY } }))?.value);
  return Number.isFinite(v) && v >= 5 && v <= 1440 ? v : 15;
}

const CONTACT = ["call", "meeting", "visit", "whatsapp", "email"];

export async function runSlaCheck(now = new Date()) {
  if ((await (await import("./features")).disabledFeatures()).has("crm-sla")) return 0;
  const mins = await slaMinutes();
  const late = await db.lead.findMany({
    where: {
      createdAt: { gte: new Date(+now - 24 * 3_600_000), lte: new Date(+now - mins * 60_000) },
      ownerId: { not: null }, status: { kind: "open" },
      activities: { none: { type: { in: CONTACT }, doneAt: { not: null } } },
    },
    select: { id: true, name: true, createdAt: true, ownerId: true, owner: { select: { name: true, managerId: true } } },
    take: 200,
  });
  const told = new Set((await db.leadEvent.findMany({ where: { kind: "sla", leadId: { in: late.map((l) => l.id) } }, select: { leadId: true } })).map((e) => e.leadId));
  const { notify } = await import("./notify");
  for (const l of late.filter((x) => !told.has(x.id))) {
    await db.leadEvent.create({ data: { leadId: l.id, kind: "sla", toId: l.ownerId, toName: l.owner?.name ?? null } });
    const body = `New lead not contacted within ${mins} minutes.`;
    await notify(l.ownerId, `Call now: ${l.name}`, { body, link: `/crm/leads/${l.id}` }).catch(() => {});
    if (l.owner?.managerId) await notify(l.owner.managerId, `${l.owner.name} missed the ${mins}-minute target: ${l.name}`, { body, link: `/crm/leads/${l.id}`, watch: true }).catch(() => {});
  }
  return late.filter((x) => !told.has(x.id)).length;
}

/** First response per lead (minutes from created to the first call / message / meeting), for the SLA report. */
export async function responseTimes(from: Date, to: Date) {
  const leads = await db.lead.findMany({
    where: { createdAt: { gte: from, lte: to }, ownerId: { not: null } },
    select: { id: true, name: true, createdAt: true, ownerId: true, owner: { select: { name: true } }, activities: { where: { type: { in: CONTACT }, doneAt: { not: null } }, orderBy: { doneAt: "asc" }, take: 1, select: { doneAt: true } } },
    take: 5000,
  });
  const lateIds = new Set((await db.leadEvent.findMany({ where: { kind: "sla", leadId: { in: leads.map((l) => l.id) } }, select: { leadId: true } })).map((e) => e.leadId));
  return leads.map((l) => ({ id: l.id, name: l.name, createdAt: l.createdAt, agentId: l.ownerId!, agent: l.owner?.name ?? "—", late: lateIds.has(l.id), minutes: l.activities[0]?.doneAt ? Math.round((+l.activities[0].doneAt - +l.createdAt) / 60_000) : null }));
}

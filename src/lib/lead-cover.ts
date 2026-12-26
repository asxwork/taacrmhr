import { db } from "./db";

/**
 * Leave cover (Settings → CRM → Leave cover, switched off by default): while an agent is on leave, their open leads
 * (and planned calls on them) go to a colleague. With "give back", the leads still with the colleague return to
 * the agent the day after the leave ends (daily job). Kept in one setting; the lead history shows each move.
 */
export const COVER_KEY = "crm.leadCovers";
export type LeadCover = { id: string; fromId: string; fromName: string; toId: string; toName: string; until: string; giveBack: boolean; leadIds: string[]; at: string; byName: string; returnedAt?: string; returned?: number };

export async function leadCovers(): Promise<LeadCover[]> {
  const row = await db.setting.findUnique({ where: { key: COVER_KEY } });
  try { return row ? (JSON.parse(row.value) as LeadCover[]) : []; } catch { return []; }
}
async function saveCovers(list: LeadCover[]) {
  const value = JSON.stringify(list.slice(0, 200));
  await db.setting.upsert({ where: { key: COVER_KEY }, create: { key: COVER_KEY, value }, update: { value } });
}

export async function startCover(by: { id: string; name: string }, fromId: string, toId: string, until: string, giveBack: boolean) {
  if (fromId === toId) return { error: "Choose two different people." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) return { error: "Choose the last day of the leave." };
  const [from, to] = await Promise.all([db.user.findUnique({ where: { id: fromId }, select: { id: true, name: true } }), db.user.findUnique({ where: { id: toId }, select: { id: true, name: true, active: true, branchId: true } })]);
  if (!from || !to?.active) return { error: "Choose the agent on leave and an active colleague." };
  const leads = await db.lead.findMany({ where: { ownerId: from.id, convertedAt: null, status: { kind: "open" } }, select: { id: true }, take: 5000 });
  const ids = leads.map((l) => l.id);
  // One by one, so each move is written to the lead's history ("Responsible person changed").
  for (const id of ids) await db.lead.update({ where: { id }, data: { ownerId: to.id, branchId: to.branchId } });
  await db.activity.updateMany({ where: { leadId: { in: ids }, ownerId: from.id, doneAt: null }, data: { ownerId: to.id } });
  const list = await leadCovers();
  list.unshift({ id: `c${Date.now().toString(36)}`, fromId: from.id, fromName: from.name, toId: to.id, toName: to.name, until, giveBack, leadIds: ids, at: new Date().toISOString(), byName: by.name });
  await saveCovers(list);
  const { notify } = await import("./notify");
  await notify(to.id, `${ids.length} lead(s) from ${from.name} while they're on leave`, { body: `Until ${until}${giveBack ? ". They go back afterwards." : "."}`, link: "/crm/leads", email: true }).catch(() => {});
  return { ok: true, message: `${ids.length} open lead(s) moved from ${from.name} to ${to.name}${giveBack ? `; they go back after ${until}` : ""}.` };
}

/** Give leads back now (button) or when the leave is over (daily job). */
export async function endCover(id: string) {
  const list = await leadCovers();
  const c = list.find((x) => x.id === id);
  if (!c || c.returnedAt) return 0;
  const from = await db.user.findUnique({ where: { id: c.fromId }, select: { id: true, active: true, branchId: true } });
  let n = 0;
  if (from?.active) {
    const still = (await db.lead.findMany({ where: { id: { in: c.leadIds }, ownerId: c.toId }, select: { id: true } })).map((l) => l.id);
    for (const lid of still) await db.lead.update({ where: { id: lid }, data: { ownerId: from.id, branchId: from.branchId } });
    await db.activity.updateMany({ where: { leadId: { in: still }, ownerId: c.toId, doneAt: null }, data: { ownerId: from.id } });
    n = still.length;
    const { notify } = await import("./notify");
    await notify(from.id, `Welcome back: ${n} lead(s) returned to you`, { body: `${c.toName} covered them while you were on leave.`, link: "/crm/leads" }).catch(() => {});
  }
  c.returnedAt = new Date().toISOString(); c.returned = n;
  await saveCovers(list);
  return n;
}

export async function returnFinishedCovers() {
  if ((await (await import("./features")).disabledFeatures()).has("crm-leave-cover")) return 0;
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  let n = 0;
  for (const c of await leadCovers()) if (c.giveBack && !c.returnedAt && c.until < today) n += await endCover(c.id);
  return n;
}


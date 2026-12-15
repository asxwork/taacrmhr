"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { logSystem } from "@/lib/crm";
import { notify } from "@/lib/notify";
import { AREA_KEY, SKIP_KEY, areaAgents, areaSuggestions, skippedLeads } from "@/lib/area-assign";
import type { FormState } from "@/lib/utils";

async function admin() {
  const user = await requireUser();
  return user.isSuperAdmin ? user : null;
}
async function saveMap(map: Record<string, string[]>, userId: string, what: string) {
  for (const k of Object.keys(map)) if (!map[k]!.length) delete map[k];
  const value = JSON.stringify(map);
  await db.setting.upsert({ where: { key: AREA_KEY }, update: { value }, create: { key: AREA_KEY, value } });
  await audit(userId, "update", "setting", AREA_KEY, what);
  revalidatePath("/crm/area-assign");
}

/** One area's cover from the drawer: branches (branch:<id>) and agents. A new area can be named here too. */
export async function saveArea(_: FormState, fd: FormData): Promise<FormState> {
  const user = await admin();
  if (!user) return { error: "Only a Super Admin can change this." };
  const old = String(fd.get("area") ?? "");
  const name = (String(fd.get("name") ?? "").trim() || old).slice(0, 80);
  if (name.length < 2) return { error: "Write the area's name." };
  const map = await areaAgents();
  if (old && old !== name) delete map[old];
  map[name] = [...new Set(fd.getAll("cover").map(String).filter(Boolean))];
  await saveMap(map, user.id, `Area ${name}: ${map[name].length} cover(s)`);
  redirect(`/crm/area-assign?tab=areas&saved=${encodeURIComponent(name)}`);
}

/** Bulk on ticked areas: add / remove an agent or a branch, or clear them. */
export async function bulkAreas(_: FormState, fd: FormData): Promise<FormState> {
  const user = await admin();
  if (!user) return { error: "Only a Super Admin can change this." };
  const areas = fd.getAll("ids").map(String);
  const op = String(fd.get("op") ?? ""), value = String(fd.get("value") ?? "");
  if (!areas.length) return { error: "Tick at least one area." };
  if (op !== "clear" && !value) return { error: "Choose who." };
  const map = await areaAgents();
  for (const a of areas) {
    const cur = new Set(map[a] ?? []);
    if (op === "add") cur.add(value); else if (op === "remove") cur.delete(value); else if (op === "only") { cur.clear(); cur.add(value); } else if (op === "clear") cur.clear();
    map[a] = [...cur];
  }
  await saveMap(map, user.id, `Bulk ${op} on ${areas.length} area(s)`);
  return { ok: true, message: `${areas.length} area${areas.length === 1 ? "" : "s"} updated.` };
}

/** Ticked suggestions: approve (to the suggested agent, the one picked on the row, or a chosen agent) or skip. */
export async function bulkSuggestions(_: FormState, fd: FormData): Promise<FormState> {
  const user = await admin();
  if (!user) return { error: "Only a Super Admin can approve." };
  const ticked = new Set(fd.getAll("ids").map(String));
  const op = String(fd.get("op") ?? "");
  if (!ticked.size) return { error: "Tick at least one lead." };
  if (op === "skip") {
    const skipped = await skippedLeads();
    for (const id of ticked) skipped.add(id);
    const value = JSON.stringify([...skipped].slice(-3000));
    await db.setting.upsert({ where: { key: SKIP_KEY }, update: { value }, create: { key: SKIP_KEY, value } });
    revalidatePath("/crm/area-assign");
    return { ok: true, message: `${ticked.size} suggestion${ticked.size === 1 ? "" : "s"} skipped.` };
  }
  const sugg = (await areaSuggestions()).filter((s) => ticked.has(s.leadId));
  const target = (s: (typeof sugg)[number]) => (op === "to" && String(fd.get("value") ?? "")) || (s.options.includes(String(fd.get(`to:${s.leadId}`) ?? "")) ? String(fd.get(`to:${s.leadId}`)) : s.toId);
  const ids = [...new Set(sugg.map(target))];
  const agents = new Map((await db.user.findMany({ where: { id: { in: ids }, active: true }, select: { id: true, name: true, branchId: true } })).map((u) => [u.id, u]));
  const per = new Map<string, number>();
  for (const s of sugg) {
    const to = agents.get(target(s));
    if (!to) continue;
    await db.lead.update({ where: { id: s.leadId }, data: { ownerId: to.id, branchId: to.branchId ?? undefined } });
    await logSystem({ leadId: s.leadId }, `Assigned to ${to.name} (area ${s.area}; approved by ${user.name})`, user.id);
    per.set(to.id, (per.get(to.id) ?? 0) + 1);
  }
  for (const [id, n] of per) await notify(id, `${n} lead${n === 1 ? "" : "s"} in your area assigned to you`, { body: "Approved by a Super Admin.", link: "/crm/leads?owner=me" }).catch(() => {});
  const n = [...per.values()].reduce((a, b) => a + b, 0);
  await audit(user.id, "update", "lead", null, `Area assignment approved for ${n} lead(s)`);
  revalidatePath("/crm/area-assign"); revalidatePath("/crm/leads");
  return { ok: true, message: `${n} lead${n === 1 ? "" : "s"} reassigned.` };
}

/** Bring skipped suggestions back. */
export async function unskipAll() {
  const user = await admin();
  if (!user) return;
  await db.setting.deleteMany({ where: { key: SKIP_KEY } });
  revalidatePath("/crm/area-assign");
}

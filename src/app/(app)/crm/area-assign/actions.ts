"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { logSystem } from "@/lib/crm";
import { notify } from "@/lib/notify";
import { AREA_KEY, areaSuggestions } from "@/lib/area-assign";
import type { FormState } from "@/lib/utils";

/** Saves which agents cover which areas (posted as area:<name> = userId, several values each). */
export async function saveAreaAgents(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can change this." };
  const map: Record<string, string[]> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("area:") && String(v)) (map[k.slice(5)] ??= []).push(String(v));
  const extra = String(fd.get("newArea") ?? "").trim().slice(0, 80);
  const extraAgents = fd.getAll("newAgents").map(String).filter(Boolean);
  if (extra && extraAgents.length) map[extra] = extraAgents;
  const value = JSON.stringify(map);
  await db.setting.upsert({ where: { key: AREA_KEY }, update: { value }, create: { key: AREA_KEY, value } });
  await audit(user.id, "update", "setting", AREA_KEY, `Area agents: ${Object.keys(map).length} area(s)`);
  revalidatePath("/crm/area-assign");
  return { ok: true, message: `Saved ${Object.keys(map).length} area(s). Suggestions below are updated.` };
}

/** Super Admin approves the ticked suggestions: those leads go to the suggested area agent. */
export async function approveAreaAssign(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can approve." };
  const ticked = new Set(fd.getAll("lead").map(String));
  if (!ticked.size) return { error: "Tick at least one lead." };
  const sugg = (await areaSuggestions()).filter((s) => ticked.has(s.leadId));
  const agents = new Map((await db.user.findMany({ where: { id: { in: [...new Set(sugg.map((s) => s.toId))] } }, select: { id: true, branchId: true } })).map((u) => [u.id, u.branchId]));
  const per = new Map<string, number>();
  for (const s of sugg) {
    await db.lead.update({ where: { id: s.leadId }, data: { ownerId: s.toId, branchId: agents.get(s.toId) ?? undefined } });
    await logSystem({ leadId: s.leadId }, `Assigned to ${s.to} (knows ${s.area}; approved by ${user.name})`, user.id);
    per.set(s.toId, (per.get(s.toId) ?? 0) + 1);
  }
  for (const [id, n] of per) await notify(id, `${n} lead${n === 1 ? "" : "s"} in your area assigned to you`, { body: "Approved by a Super Admin.", link: "/crm/leads?owner=me" }).catch(() => {});
  await audit(user.id, "update", "lead", null, `Area assignment approved for ${sugg.length} lead(s)`);
  revalidatePath("/crm/area-assign"); revalidatePath("/crm/leads");
  return { ok: true, message: `${sugg.length} lead(s) reassigned.` };
}

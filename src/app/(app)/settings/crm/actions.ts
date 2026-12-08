"use server";

import { HOLD_DAYS_KEY } from "@/lib/unit-holds";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { COLOR_NAMES } from "@/lib/crm-shared";
import { str, type FormState } from "@/lib/utils";
import { HOLD_KEYS } from "@/lib/lead-hold";
import { HOLD_PAUSED } from "@/lib/lead-hold-core";

const done = (message?: string): FormState => {
  revalidatePath("/settings/crm");
  revalidatePath("/crm", "layout");
  return { ok: true, message };
};
const colorOf = (fd: FormData) => (COLOR_NAMES.includes(str(fd, "color")) ? str(fd, "color") : "slate");
const orderOf = (fd: FormData) => Number(str(fd, "sortOrder")) || 0;

export async function saveLeadSource(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const id = str(fd, "id");
  const name = str(fd, "name");
  if (!name) return { error: "Source name is required." };
  const clash = await db.leadSource.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: `“${name}” already exists.` };

  if (id) await db.leadSource.update({ where: { id }, data: { name, active: fd.get("active") === "on", sortOrder: orderOf(fd) } });
  else {
    const last = await db.leadSource.aggregate({ _max: { sortOrder: true } });
    await db.leadSource.create({ data: { name, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  }
  await audit(user.id, id ? "update" : "create", "leadSource", id || null, `${id ? "Updated" : "Added"} lead source ${name}`);
  return done();
}

export async function saveLeadStatus(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const id = str(fd, "id");
  const name = str(fd, "name");
  const kind = ["open", "converted", "junk"].includes(str(fd, "kind")) ? str(fd, "kind") : "open";
  if (!name) return { error: "Status name is required." };
  const clash = await db.leadStatus.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: `“${name}” already exists.` };

  const data = { name, kind, color: colorOf(fd), active: id ? fd.get("active") === "on" : true };
  if (id) {
    const system = (await db.leadStatus.findUnique({ where: { id }, select: { systemKey: true } }))?.systemKey;
    if (system && (kind !== "open" || !data.active)) return { error: "The On-hold rules use this stage, so it must stay Open and Active. You can rename it." };
    if (kind !== "open" || !data.active) {
      const remainingOpen = await db.leadStatus.count({ where: { kind: "open", active: true, NOT: { id } } });
      if (!remainingOpen) return { error: "Keep at least one active open status — new leads start there." };
    }
    await db.leadStatus.update({ where: { id }, data });
  } else {
    // A new stage goes at the end of the sequence; move it with the arrows.
    const last = await db.leadStatus.aggregate({ _max: { sortOrder: true } });
    await db.leadStatus.create({ data: { ...data, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
  }
  await renumberLeadStatuses();
  await audit(user.id, id ? "update" : "create", "leadStatus", id || null, `${id ? "Updated" : "Added"} lead status ${name}`);
  return done();
}

/** Keeps lead stages in one clean sequence: 1, 2, 3… in their current order. */
async function renumberLeadStatuses(ids?: string[]) {
  const order = ids ?? (await db.leadStatus.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } })).map((s) => s.id);
  await db.$transaction(order.map((id, i) => db.leadStatus.update({ where: { id }, data: { sortOrder: i + 1 } })));
}

/** Settings → CRM: move a lead stage one step up or down in the sequence. */
export async function moveLeadStatus(fd: FormData) {
  const user = await requirePermission("settings.company", "edit");
  const id = str(fd, "id");
  const up = str(fd, "dir") === "up";
  const ids = (await db.leadStatus.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true } })).map((s) => s.id);
  const i = ids.indexOf(id);
  const j = up ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  await renumberLeadStatuses(ids);
  await audit(user.id, "update", "leadStatus", id, `Moved a lead stage ${up ? "up" : "down"}`);
  done();
}

export async function savePipeline(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const id = str(fd, "id");
  const name = str(fd, "name");
  if (!name) return { error: "Pipeline name is required." };
  const clash = await db.pipeline.findUnique({ where: { name } });
  if (clash && clash.id !== id) return { error: `“${name}” already exists.` };

  const isDefault = fd.get("isDefault") === "on";
  if (isDefault) await db.pipeline.updateMany({ data: { isDefault: false } });
  if (id) await db.pipeline.update({ where: { id }, data: { name, sortOrder: orderOf(fd), ...(isDefault && { isDefault }) } });
  else {
    await db.pipeline.create({
      data: {
        name, isDefault, sortOrder: orderOf(fd),
        stages: { create: [
          { name: "New", color: "blue", kind: "open", probability: 10, sortOrder: 0 },
          { name: "Won", color: "green", kind: "won", probability: 100, sortOrder: 90 },
          { name: "Lost", color: "red", kind: "lost", probability: 0, sortOrder: 99 },
        ] },
      },
    });
  }
  await audit(user.id, id ? "update" : "create", "pipeline", id || null, `${id ? "Updated" : "Added"} pipeline ${name}`);
  return done();
}

export async function saveStage(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const id = str(fd, "id");
  const pipelineId = str(fd, "pipelineId");
  const name = str(fd, "name");
  if (!name) return { error: "Stage name is required." };
  const probability = Math.min(100, Math.max(0, Number(str(fd, "probability")) || 0));
  const unitStatus = ["hold", "booked", "sold", "rented"].includes(str(fd, "unitStatus")) ? str(fd, "unitStatus") : null;
  const data = { name, color: colorOf(fd), probability, sortOrder: orderOf(fd), unitStatus };

  if (id) await db.stage.update({ where: { id }, data });
  else await db.stage.create({ data: { ...data, pipelineId, kind: "open" } });
  await audit(user.id, id ? "update" : "create", "stage", id || null, `${id ? "Updated" : "Added"} stage ${name}`);
  return done();
}

export async function deleteStage(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const stage = await db.stage.findUnique({ where: { id: str(fd, "id") }, include: { _count: { select: { deals: true } } } });
  if (!stage) return { error: "Stage not found." };
  if (stage.kind !== "open") return { error: "Won and Lost stages can be renamed but not removed." };
  if (stage._count.deals) return { error: `Move the ${stage._count.deals} deal(s) out of “${stage.name}” first.` };
  const openLeft = await db.stage.count({ where: { pipelineId: stage.pipelineId, kind: "open", NOT: { id: stage.id } } });
  if (!openLeft) return { error: "A pipeline needs at least one open stage." };
  await db.stage.delete({ where: { id: stage.id } });
  await audit(user.id, "delete", "stage", stage.id, `Removed stage ${stage.name}`);
  return done(`Removed “${stage.name}”.`);
}

/** Settings → CRM → On-hold rules. */
export async function saveHoldRules(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const toHold = Math.round(Number(str(fd, "toHoldHours")));
  const reassign = Math.round(Number(str(fd, "reassignHours")));
  if (!(toHold >= 1 && toHold <= 720) || !(reassign >= 1 && reassign <= 720)) return { error: "Hours must be between 1 and 720." };
  const holdingUserId = str(fd, "holdingUserId");
  if (holdingUserId && !(await db.user.findUnique({ where: { id: holdingUserId }, select: { id: true } }))) return { error: "Choose who held leads go to." };
  const values: [string, string][] = [
    // While the rules are paused the On box is greyed out (not sent): keep the earlier on/off choice.
    ...(HOLD_PAUSED ? [] : [[HOLD_KEYS.enabled, fd.get("enabled") === "on" ? "true" : "false"] as [string, string]]),
    [HOLD_KEYS.toHoldHours, String(toHold)],
    [HOLD_KEYS.reassignHours, String(reassign)],
    [HOLD_KEYS.holdingUserId, holdingUserId],
  ];
  for (const [key, value] of values) await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  await audit(user.id, "update", "setting", null, `On-hold rules: ${fd.get("enabled") === "on" ? "on" : "off"}, ${toHold}h → On-hold, ${reassign}h → reassign`);
  return done("On-hold rules saved.");
}

/** Settings → CRM → Unit holds: days a manual "On hold" lasts (0 = never expires). */
export async function saveUnitHoldDays(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const days = Math.max(0, Math.min(365, Math.round(Number(str(fd, "days")) || 0)));
  await db.setting.upsert({ where: { key: HOLD_DAYS_KEY }, update: { value: String(days) }, create: { key: HOLD_DAYS_KEY, value: String(days) } });
  await audit(user.id, "update", "settings", null, `Unit holds now last ${days ? `${days} days` : "until changed by hand"}`);
  revalidatePath("/settings/crm");
  return { ok: true, message: days ? `Holds now end after ${days} days.` : "Holds no longer expire." };
}

/** Settings → CRM → Deal & inventory types: one per line (Off-plan, Sale, Rental…). */
export async function saveDealTypes(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const types = [...new Set(str(fd, "types").split(/\r?\n/).map((t) => t.trim().slice(0, 60)).filter(Boolean))].slice(0, 40);
  if (!types.length) return { error: "Keep at least one type." };
  const { DEAL_TYPES_SETTING } = await import("@/lib/deal-types");
  const value = JSON.stringify(types);
  await db.setting.upsert({ where: { key: DEAL_TYPES_SETTING }, update: { value }, create: { key: DEAL_TYPES_SETTING, value } });
  await audit(user.id, "update", "settings", null, `Deal & inventory types: ${types.join(", ")}`);
  revalidatePath("/settings/crm");
  return { ok: true, message: `Saved ${types.length} types.` };
}

/** Settings → CRM → Lead statuses → "Use Bitrix colours": each stage gets Bitrix's colour by its name; optionally Bitrix's order too. */
export async function applyBitrixStageColors(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const { BITRIX_STAGE_COLORS } = await import("@/lib/crm-shared");
  const ORDER = ["new request", "in progress", "appointment", "site visit", "not answered", "not valid", "follow-up cycle", "follow up cycle", "follow-up", "on-hold", "on hold", "finalizing", "not interested", "complete lead"];
  const statuses = await db.leadStatus.findMany({ orderBy: { sortOrder: "asc" } });
  const reorder = fd.get("order") === "on";
  let colored = 0;
  const known = statuses.filter((s) => ORDER.includes(s.name.trim().toLowerCase())).sort((a, b) => ORDER.indexOf(a.name.trim().toLowerCase()) - ORDER.indexOf(b.name.trim().toLowerCase()));
  for (const s of statuses) {
    const c = BITRIX_STAGE_COLORS[s.name.trim().toLowerCase()];
    const pos = known.indexOf(s);
    const data = { ...(c && c !== s.color && { color: c }), ...(reorder && pos >= 0 && { sortOrder: (pos + 1) * 10 }) };
    if (Object.keys(data).length) { await db.leadStatus.update({ where: { id: s.id }, data }); if (c && c !== s.color) colored++; }
  }
  // Stages Bitrix doesn't have go after Bitrix's ones, in their current order.
  if (reorder) { let n = (known.length + 1) * 10; for (const s of statuses.filter((x) => !known.includes(x))) await db.leadStatus.update({ where: { id: s.id }, data: { sortOrder: n += 10 } }); }
  await audit(user.id, "update", "settings", null, `Lead stages: Bitrix colours${reorder ? " and order" : ""}`);
  revalidatePath("/settings/crm"); revalidatePath("/crm/leads");
  return { ok: true, message: `${colored} stage colour(s) changed${reorder ? ", stages put in Bitrix's order" : ""}.` };
}

/** Settings → CRM → "Apply this order": the suggested stage sequence, merges and new stages (Super Admin). */
export async function applyLeadStagePlan(): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  if (!user.isSuperAdmin) return { error: "Only a Super Admin can change the stage order." };
  const { applyStagePlan } = await import("@/lib/lead-stage-plan");
  const r = await applyStagePlan();
  await audit(user.id, "update", "settings", null, `Applied the suggested lead stage order (${r.merged} stage(s) merged, ${r.moved} lead(s) moved, ${r.created} new)`);
  return done(`Stages are now in order.${r.merged ? ` ${r.merged} similar stage(s) merged, ${r.moved} lead(s) moved.` : ""}${r.created ? ` ${r.created} new stage(s) added.` : ""}`);
}

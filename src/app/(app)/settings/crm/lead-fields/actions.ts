"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { LEAD_FIELD_KINDS, LEAD_FIELD_SECTIONS } from "@/lib/lead-fields";
import { str, type FormState } from "@/lib/utils";

const refresh = () => { revalidatePath("/settings/crm/lead-fields"); revalidatePath("/crm", "layout"); };

/** Add or change a lead field: its type, choices, section, and which roles see / change it. */
export async function saveLeadField(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("settings.company", "edit");
  const id = str(fd, "id");
  const label = str(fd, "label").slice(0, 80);
  if (label.length < 2) return { error: "Give the field a name, e.g. Nationality." };
  const kind = LEAD_FIELD_KINDS.some(([k]) => k === str(fd, "kind")) ? str(fd, "kind") : "text";
  const options = str(fd, "options").split(/\n|,/).map((s) => s.trim()).filter(Boolean).slice(0, 100);
  if ((kind === "select" || kind === "multiselect") && options.length < 2) return { error: "A dropdown or tick-box field needs at least two choices (one per line)." };
  const roles = (n: string) => { const v = fd.getAll(n).map(String).filter(Boolean); return v.length ? JSON.stringify(v) : null; };
  const data = {
    label, kind, options: options.length ? options.join("\n") : null,
    section: LEAD_FIELD_SECTIONS.some(([k]) => k === str(fd, "section")) ? str(fd, "section") : "more",
    hint: str(fd, "hint").slice(0, 190) || null,
    required: fd.get("required") === "on", showInList: fd.get("showInList") === "on", active: id ? fd.get("active") === "on" : true,
    viewRoles: fd.get("viewAll") === "on" ? null : roles("viewRoles"), editRoles: fd.get("editAll") === "on" ? null : roles("editRoles"),
  };
  if (id) await db.leadField.update({ where: { id }, data });
  else await db.leadField.create({ data: { ...data, sortOrder: ((await db.leadField.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0) + 1 } });
  await audit(user.id, id ? "update" : "create", "leadField", id || null, `Lead field ${label}`);
  refresh();
  return { ok: true, message: `“${label}” saved.` };
}

export async function moveLeadField(fd: FormData) {
  await requirePermission("settings.company", "edit");
  const all = await db.leadField.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true } });
  const i = all.findIndex((f) => f.id === str(fd, "id")), j = i + (str(fd, "dir") === "up" ? -1 : 1);
  if (i < 0 || j < 0 || j >= all.length) return;
  [all[i], all[j]] = [all[j]!, all[i]!];
  await db.$transaction(all.map((f, k) => db.leadField.update({ where: { id: f.id }, data: { sortOrder: k + 1 } })));
  refresh();
}

/** Removes the field (switch it off instead to keep showing saved values later). */
export async function deleteLeadField(fd: FormData) {
  const user = await requirePermission("settings.company", "edit");
  const f = await db.leadField.delete({ where: { id: str(fd, "id") } }).catch(() => null);
  if (f) await audit(user.id, "delete", "leadField", f.id, `Deleted lead field ${f.label}`);
  refresh();
}

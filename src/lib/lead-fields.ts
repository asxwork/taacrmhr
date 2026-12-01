// The company's own lead fields (Settings → CRM → Lead fields): what they are, who may see / change each one, and
// reading / saving their values (Lead.customData = JSON { fieldId: value }).
import type { LeadField } from "@prisma/client";
import type { SessionUser } from "./auth";
import { db } from "./db";
import { memo } from "./memo";

export const LEAD_FIELD_KINDS = [
  ["text", "Short text"], ["textarea", "Long text"], ["number", "Number"], ["money", "Amount (PKR)"], ["date", "Date"],
  ["select", "Dropdown (one choice)"], ["multiselect", "Tick boxes (several choices)"], ["checkbox", "Yes / No"],
  ["url", "Link"], ["phone", "Phone number"],
] as const;
export const LEAD_FIELD_SECTIONS = [["lead", "Lead (contact)"], ["source", "Where it came from"], ["requirement", "Requirement"], ["more", "More details"]] as const;

export type LeadFieldDef = LeadField & { opts: string[]; view: string[]; edit: string[] };

const ids = (v: string | null) => { try { const a = JSON.parse(v ?? "[]"); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
export const optionList = (v: string | null) => (v ?? "").split(/\n|,/).map((s) => s.trim()).filter(Boolean);

/** Every active field in order (cached for a minute; saving fields clears it). */
export function leadFields(includeInactive = false): Promise<LeadFieldDef[]> {
  return memo(`leadFields:${includeInactive}`, 60_000, async () =>
    (await db.leadField.findMany({ where: includeInactive ? {} : { active: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }))
      .map((f) => ({ ...f, opts: optionList(f.options), view: ids(f.viewRoles), edit: ids(f.editRoles) })));
}

const inRoles = (user: Pick<SessionUser, "isSuperAdmin" | "roleIds">, list: string[]) => user.isSuperAdmin || !list.length || list.some((r) => user.roleIds?.includes(r));
export const canSeeField = (user: Pick<SessionUser, "isSuperAdmin" | "roleIds">, f: LeadFieldDef) => inRoles(user, f.view);
export const canEditField = (user: Pick<SessionUser, "isSuperAdmin" | "roleIds">, f: LeadFieldDef) => canSeeField(user, f) && inRoles(user, f.edit);

export function readCustom(json: string | null | undefined): Record<string, string | string[] | boolean> {
  try { const v = JSON.parse(json ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

/** The value as text for the lead page and lists. */
export function showValue(f: LeadFieldDef, v: unknown): string | null {
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return null;
  if (f.kind === "checkbox") return v === true || v === "yes" ? "Yes" : "No";
  if (Array.isArray(v)) return v.join(", ");
  if (f.kind === "money") { const n = Number(v); return Number.isFinite(n) ? `PKR ${n.toLocaleString("en-PK")}` : String(v); }
  if (f.kind === "date") { const d = new Date(`${v}T12:00:00`); return Number.isNaN(+d) ? String(v) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); }
  return String(v);
}

/**
 * Values posted by the lead form (cf_<id>), merged into the stored ones: fields the user can't see or change keep
 * their stored value. Returns an error when a required field the user can change is left empty.
 */
export async function customFromForm(user: SessionUser, fd: FormData, stored: string | null | undefined): Promise<{ json: string | null } | { error: string }> {
  const fields = await leadFields();
  if (!fields.length) return { json: stored ?? null };
  const out = readCustom(stored);
  for (const f of fields) {
    if (!canEditField(user, f) || !fd.has(`cf_present_${f.id}`)) continue;
    const key = `cf_${f.id}`;
    let v: string | string[] | boolean;
    if (f.kind === "checkbox") v = fd.get(key) === "on";
    else if (f.kind === "multiselect") v = fd.getAll(key).map(String).filter((x) => f.opts.includes(x));
    else {
      v = String(fd.get(key) ?? "").trim().slice(0, 2000);
      if (f.kind === "number" || f.kind === "money") v = v.replace(/[^\d.-]/g, "");
      if (f.kind === "select" && v && !f.opts.includes(v)) v = "";
      if (f.kind === "url" && v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
    }
    const empty = v === "" || (Array.isArray(v) && !v.length) || v === false;
    if (f.required && empty && f.kind !== "checkbox") return { error: `${f.label} is required.` };
    if (empty) delete out[f.id]; else out[f.id] = v;
  }
  return { json: Object.keys(out).length ? JSON.stringify(out) : null };
}

/** The fields this person may see, with the lead's values, ready for the form. */
export async function customInputs(user: SessionUser, json: string | null | undefined) {
  const vals = readCustom(json);
  return (await leadFields()).filter((f) => canSeeField(user, f)).map((f) => ({ id: f.id, label: f.label, kind: f.kind, opts: f.opts, hint: f.hint, required: f.required, section: f.section, value: vals[f.id] ?? null, editable: canEditField(user, f) }));
}

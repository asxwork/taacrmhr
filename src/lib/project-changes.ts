// Project edits with approval: a Super Admin's edit applies straight away; anyone else's is kept as a pending change
// until a Super Admin approves it (Inventory → project page). Either way the change is the project's history.
import { db } from "./db";
import { notify } from "./notify";

const LABELS: Record<string, string> = {
  name: "Name", code: "Code", developer: "Developer", location: "Location", city: "City", kind: "Category", status: "Stage",
  description: "About", planDownPct: "Down payment %", planInstallments: "Installments", planFrequency: "Installment frequency",
  planPossessionPct: "On possession %", possession: "Delivery", launchPrice: "Price from", priceTo: "Price to", propertyTypes: "Property types",
  totalUnits: "Total units", floors: "Floors", buildings: "Buildings", landArea: "Land area", amenities: "Amenities", nearby: "Nearby",
  mapUrl: "Map link", videoUrl: "Video link", launchDate: "Launch date", constructionStart: "Construction start", handover: "Handover",
};
const MONEY = new Set(["launchPrice", "priceTo"]);
const money = (n: number) => (n >= 1e7 ? `PKR ${(n / 1e7).toFixed(2).replace(/\.?0+$/, "")} Cr` : n >= 1e5 ? `PKR ${(n / 1e5).toFixed(1).replace(/\.0$/, "")} Lac` : `PKR ${n.toLocaleString("en-PK")}`);
const show = (v: unknown, k = "") => (v == null || v === "" ? "—" : MONEY.has(k) && typeof v === "number" ? money(v) : typeof v === "string" ? (v.length > 300 ? `${v.slice(0, 300)}…` : v) : String(v));

/** The fields that differ between the project now and the form, as [{ field, label, from, to }]. */
export function diffProject(cur: Record<string, unknown>, next: Record<string, unknown>) {
  return Object.keys(next).filter((k) => k in LABELS && String(cur[k] ?? "") !== String(next[k] ?? ""))
    .map((k) => ({ field: k, label: LABELS[k]!, from: show(cur[k], k), to: show(next[k], k) }));
}

/** Saves an edit: applied (Super Admin) or pending for approval. Returns what happened. */
export async function recordProjectEdit(projectId: string, projectName: string, cur: Record<string, unknown>, next: Record<string, unknown>, user: { id: string; name: string; isSuperAdmin: boolean }) {
  const changes = diffProject(cur, next);
  if (!changes.length) return { kind: "none" as const };
  const data = Object.fromEntries(changes.map((c) => [c.field, next[c.field] ?? null]));
  if (user.isSuperAdmin) {
    await db.project.update({ where: { id: projectId }, data });
    await db.projectChange.create({ data: { projectId, byId: user.id, byName: user.name, status: "applied", changes: JSON.stringify(changes), data: JSON.stringify(data) } });
    return { kind: "applied" as const, n: changes.length };
  }
  const ch = await db.projectChange.create({ data: { projectId, byId: user.id, byName: user.name, status: "pending", changes: JSON.stringify(changes), data: JSON.stringify(data) } });
  const admins = await db.user.findMany({ where: { isSuperAdmin: true, active: true }, select: { id: true } });
  for (const a of admins) await notify(a.id, `${user.name} wants to change ${projectName}`, { body: changes.slice(0, 5).map((c) => `${c.label}: ${c.from} → ${c.to}`).join("\n"), link: `/inventory/projects/${projectId}#changes`, email: true }).catch(() => {});
  return { kind: "pending" as const, n: changes.length, id: ch.id };
}

/** Approve or reject a pending change (Super Admin). */
export async function decideProjectChange(id: string, approve: boolean, by: { id: string; name: string }, note?: string) {
  const ch = await db.projectChange.findUnique({ where: { id } });
  if (!ch || ch.status !== "pending") return null;
  if (approve) {
    const data = JSON.parse(ch.data) as Record<string, unknown>;
    if (typeof data.name === "string") {
      const clash = await db.project.findFirst({ where: { name: data.name, NOT: { id: ch.projectId } }, select: { id: true } });
      if (clash) return { error: "Another project already has that name." };
    }
    await db.project.update({ where: { id: ch.projectId }, data });
  }
  await db.projectChange.update({ where: { id }, data: { status: approve ? "approved" : "rejected", decidedById: by.id, decidedBy: by.name, decidedAt: new Date(), note: note || null } });
  if (ch.byId && ch.byId !== by.id) await notify(ch.byId, `Your project change was ${approve ? "approved" : "rejected"}`, { body: note || undefined, link: `/inventory/projects/${ch.projectId}#changes` }).catch(() => {});
  return { ok: true };
}

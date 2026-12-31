"use server";

// Actions for the in-place lead list (components/crm/leads-workspace.tsx). They return data instead of
// revalidating, so filters, stage changes and bulk actions update the list without re-rendering the page.
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { loadLeadList, nextActivity, type LeadListData, type LeadRow } from "@/lib/lead-list";
import { applyLeadStatus, runBulkLeads } from "@/lib/lead-ops";
import { createActivity } from "@/lib/activity-ops";
import type { LeadFilters } from "@/lib/lead-filters";
import type { FormState } from "@/lib/utils";

export async function fetchLeadList(query: string, view: "list" | "board", page: number, size?: number): Promise<LeadListData> {
  const user = await requirePermission("crm.leads");
  const filters = Object.fromEntries(new URLSearchParams(query)) as LeadFilters;
  const data = await loadLeadList(user, filters, view === "board" ? "board" : "list", Math.max(1, Math.floor(page) || 1), size);
  if (data.rows.length) void (await import("@/lib/leak-guard")).recordLeak(user, "list", null, `${data.rows.length} leads, page ${page}${query ? ` (${query.slice(0, 80)})` : ""}`);
  return data;
}

export async function changeLeadStage(id: string, statusId: string, note?: string): Promise<{ error?: string }> {
  const user = await requirePermission("crm.leads", "edit");
  return applyLeadStatus(user, id, statusId, note);
}

/** Bottom bar actions (stage, responsible person, task, automation, delete) on selected leads or "for all". */
export async function bulkLeadAction(fd: FormData): Promise<FormState> {
  const op = String(fd.get("op") ?? "");
  const user = await requirePermission("crm.leads", op === "delete" ? "delete" : "edit");
  return runBulkLeads(user, fd);
}

/** "+ Add activity" on a row. Returns the lead's next planned activity for the Activity column. */
export async function quickLeadActivity(fd: FormData): Promise<{ error?: string; next?: LeadRow["next"] }> {
  const user = await requirePermission("crm.activities", "create");
  const res = await createActivity(user, fd);
  if (res?.error) return { error: res.error };
  const leadId = String(fd.get("leadId") ?? "");
  const a = await db.activity.findFirst({
    where: { leadId, doneAt: null, dueAt: { not: null } },
    select: { subject: true, dueAt: true, owner: { select: { name: true } } },
    orderBy: { dueAt: "asc" },
  });
  return { next: a ? nextActivity(a) : null };
}

/** Saves the leads table columns (order matters) for me, or as everyone's default (Super Admin). */
export async function saveLeadColumns(cols: string[], scope: "me" | "everyone" | "reset"): Promise<{ error?: string; cols?: string[] }> {
  const user = await requirePermission("crm.leads");
  const { cleanColumns, DEFAULT_LEAD_COLUMNS } = await import("@/lib/lead-columns");
  const { db } = await import("@/lib/db");
  if (scope === "reset") {
    await db.setting.deleteMany({ where: { key: `leadcols:user:${user.id}` } });
    const d = await db.setting.findUnique({ where: { key: "leadcols:default" } });
    return { cols: d ? cleanColumns(JSON.parse(d.value)) : DEFAULT_LEAD_COLUMNS };
  }
  const list = cleanColumns(cols);
  if (scope === "everyone") {
    if (!user.isSuperAdmin) return { error: "Only a Super Admin can set everyone's columns." };
    await db.setting.upsert({ where: { key: "leadcols:default" }, update: { value: JSON.stringify(list) }, create: { key: "leadcols:default", value: JSON.stringify(list) } });
    await db.setting.deleteMany({ where: { key: { startsWith: "leadcols:user:" } } });
  } else {
    const key = `leadcols:user:${user.id}`;
    await db.setting.upsert({ where: { key }, update: { value: JSON.stringify(list) }, create: { key, value: JSON.stringify(list) } });
  }
  return { cols: list };
}

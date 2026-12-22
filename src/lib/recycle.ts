// Recycle bin: before an important record is deleted (anywhere: a form, bulk action, import, API) a full copy is kept,
// together with the lists attached to it that the database removes along with it (one level: an employee's
// documents, bank, salary history…). Super Admins restore from Settings → Recycle bin for 90 days.
// Called from the database client (lib/db.ts) with the plain client, so it never triggers itself.
import { Prisma, type PrismaClient } from "@prisma/client";

/** Models worth a copy. Leads have their own Trash (CRM → Leads → Trash); logs and caches are left out. */
export const RECYCLED: Record<string, string> = {
  Employee: "Employee", Department: "Department", Designation: "Designation", Shift: "Shift", Holiday: "Holiday",
  LeaveRequest: "Leave request", LeaveBalance: "Leave balance", LeaveType: "Leave type", SalaryProfile: "Salary", SalaryRevision: "Salary revision",
  PayrollRun: "Payroll month", Payslip: "Payslip", Loan: "Loan / advance", Expense: "Expense claim", FinalSettlement: "Final settlement",
  EmployeeDocument: "Employee document", EmployeeBank: "Employee bank", EmployeeAccountEntry: "Employee account entry", Asset: "Asset",
  JobOpening: "Job opening", Candidate: "Candidate", AttendanceDay: "Attendance day (HR edit)",
  Company: "Company", Contact: "Contact", Deal: "Deal", DealDocument: "Deal document", Activity: "Activity / task",
  Project: "Project", Block: "Block", Unit: "Listing / unit", Developer: "Developer", InventoryArea: "Area",
  CallTarget: "Call number", FinEntry: "Finance entry", FinAccount: "Finance account", FinCategory: "Finance category", FinPayable: "Supplier bill", FinRecurring: "Recurring bill", FinCard: "Company card",
  Invoice: "Invoice", CallCampaign: "Call campaign", User: "User", Role: "Role", MktCampaign: "Marketing campaign",
};
const KEEP_DAYS = 90;
const MAX_ROWS = 20000;
const lower = (m: string) => m[0]!.toLowerCase() + m.slice(1);
const models = () => Prisma.dmmf.datamodel.models;
const modelDef = (name: string) => models().find((m) => m.name === name);
/** List relations the database deletes with the parent (onDelete: Cascade on the child side). */
function cascadeLists(name: string) {
  const def = modelDef(name);
  if (!def) return [];
  return def.fields.filter((f) => f.kind === "object" && f.isList).filter((f) => {
    const child = modelDef(f.type);
    const back = child?.fields.find((x) => x.relationName === f.relationName && !x.isList);
    return back?.relationOnDelete === "Cascade";
  }).map((f) => f.name);
}
const labelOf = (r: Record<string, unknown>) => String(r.name ?? r.title ?? r.fullName ?? r.description ?? r.label ?? r.code ?? r.number ?? r.month ?? r.email ?? r.id ?? "").slice(0, 190);

async function whoIsDeleting(): Promise<{ id: string; name: string } | null> {
  try {
    const { getCurrentUser } = await import("./auth");
    const u = await getCurrentUser();
    return u ? { id: u.id, name: u.name } : null;
  } catch { return null; } // background jobs and the API have no signed-in user
}

/**
 * Big deletes are for Super Admins only (Dec 2026 lesson): someone else removing more than 50 important records at once
 * (finance entries, contacts, deals, numbers, employees…) is stopped with a message. Background jobs aren't limited.
 */
const GUARDED = new Set(["FinEntry", "Contact", "Company", "Deal", "Unit", "Project", "CallTarget", "CallCampaign", "Employee", "Invoice", "FinCategory", "FinAccount"]);
export const BULK_DELETE_LIMIT = 50;
export async function guardBigDelete(base: PrismaClient, model: string, args: { where?: unknown }) {
  if (!GUARDED.has(model)) return;
  const repo = (base as unknown as Record<string, { count: (a: unknown) => Promise<number> }>)[lower(model)];
  if (!repo) return;
  const n = await repo.count({ where: args.where });
  if (n <= BULK_DELETE_LIMIT) return;
  let user: { isSuperAdmin: boolean } | null = null;
  try { user = await (await import("./auth")).getCurrentUser(); } catch { return; }
  if (!user || user.isSuperAdmin) return;
  throw new Error(`Only a Super Admin can delete more than ${BULK_DELETE_LIMIT} ${RECYCLED[model] ?? model} records at once (this would delete ${n.toLocaleString()}). Ask a Super Admin.`);
}

/** Copy the rows a delete / deleteMany is about to remove. Never blocks the delete if copying fails. */
export async function keepBeforeDelete(base: PrismaClient, model: string, args: { where?: unknown }) {
  if (!RECYCLED[model]) return;
  try {
    const repo = (base as unknown as Record<string, { findMany: (a: unknown) => Promise<Record<string, unknown>[]> }>)[lower(model)];
    if (!repo) return;
    const lists = cascadeLists(model);
    const include = lists.length ? Object.fromEntries(lists.map((l) => [l, { take: model === "CallCampaign" ? 20000 : 500 }])) : undefined;
    let rows = await repo.findMany({ where: args.where, take: MAX_ROWS, ...(include ? { include } : {}) });
    // A draft payroll's payslips are rebuilt on every Recalculate: that isn't a deletion worth an Undo bar.
    if (model === "Payslip" && rows.length) {
      const drafts = new Set((await base.payrollRun.findMany({ where: { id: { in: [...new Set(rows.map((r) => String(r.runId)))] }, status: "draft" }, select: { id: true } })).map((r) => r.id));
      rows = rows.filter((r) => !drafts.has(String(r.runId)));
    }
    if (!rows.length) return;
    const who = await whoIsDeleting();
    // One batch per bulk delete; single deletes by the same person in the same minute (a loop) share one too.
    const batchId = rows.length > 1 ? `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` : `s${who?.id ?? "sys"}-${Math.floor(Date.now() / 60_000)}-${model}`;
    const data = rows.map((r) => ({
      model, recordId: String(r.id ?? ""), label: labelOf(r) || model, data: JSON.stringify(r), batchId,
      children: lists.reduce((s, l) => s + (Array.isArray(r[l]) ? (r[l] as unknown[]).length : 0), 0), deletedById: who?.id ?? null, deletedByName: who?.name ?? null,
    }));
    for (let i = 0; i < data.length; i += 500) await base.recycleItem.createMany({ data: data.slice(i, i + 500) });
  } catch (e) {
    console.error("[recycle] copy failed", model, e);
  }
}

/** JSON back into what Prisma accepts: dates as Date, relations removed (children are restored separately). */
function scalarsOf(model: string, row: Record<string, unknown>) {
  const def = modelDef(model);
  const out: Record<string, unknown> = {};
  for (const f of def?.fields ?? []) {
    if (f.kind === "object" || !(f.name in row)) continue;
    const v = row[f.name];
    out[f.name] = v != null && f.type === "DateTime" ? new Date(v as string) : v != null && f.type === "Bytes" ? undefined : v;
  }
  return out;
}

/** Put a deleted record (and the lists removed with it) back, with the same ids. */
export async function restoreItem(base: PrismaClient, id: string, by: string) {
  const item = await base.recycleItem.findUnique({ where: { id } });
  if (!item || item.restoredAt) return { error: "Already restored or not found." };
  const row = JSON.parse(item.data) as Record<string, unknown>;
  const repo = (m: string) => (base as unknown as Record<string, { create: (a: unknown) => Promise<unknown> }>)[lower(m)]!;
  try {
    await repo(item.model).create({ data: scalarsOf(item.model, row) });
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    return { error: /Unique constraint|unique/i.test(msg) ? "Something with the same name / number exists now. Rename or remove it, then restore." : /Foreign key|foreign/i.test(msg) ? "It belonged to something that is also deleted (e.g. its employee or project). Restore that first." : msg.slice(0, 200) };
  }
  let back = 0, skipped = 0;
  const def = modelDef(item.model);
  for (const l of cascadeLists(item.model)) {
    const childModel = def!.fields.find((f) => f.name === l)!.type;
    for (const c of (row[l] as Record<string, unknown>[] | undefined) ?? []) {
      try { await repo(childModel).create({ data: scalarsOf(childModel, c) }); back++; } catch { skipped++; }
    }
  }
  await base.recycleItem.update({ where: { id }, data: { restoredAt: new Date(), restoredById: by } });
  return { ok: true, back, skipped };
}

/** Daily: forget copies older than 90 days (the Google Drive backups keep going further back). */
export async function purgeRecycle(base: PrismaClient) {
  return base.recycleItem.deleteMany({ where: { deletedAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } });
}
export const RECYCLE_KEEP_DAYS = KEEP_DAYS;

/** Undo one delete action: puts back every record of the batch (skips ones that are back already). */
export async function restoreBatch(base: PrismaClient, batchId: string, by: string) {
  const items = await base.recycleItem.findMany({ where: { batchId, restoredAt: null }, select: { id: true }, orderBy: { deletedAt: "asc" } });
  let ok = 0, failed = 0, firstError = "";
  for (const it of items) {
    const r = await restoreItem(base, it.id, by);
    if ("error" in r) { failed++; firstError ||= String(r.error); } else ok++;
  }
  return { ok, failed, firstError };
}

"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { amount, col, employeeFinder, parseDay, rowsFrom } from "@/lib/hr-history-import";
import type { FormState } from "@/lib/utils";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
async function manager() {
  const u = await requirePermission("hr.payroll");
  return u.isSuperAdmin || scopeFor(u, "hr.payroll", "edit") === "all" ? u : null;
}

/** Opening balance or adjustment on one employee's account. */
export async function addAccountEntry(_: FormState, fd: FormData): Promise<FormState> {
  const u = await manager();
  if (!u) return { error: "Only payroll managers can change employee accounts." };
  const emp = await db.employee.findUnique({ where: { id: str(fd, "employeeId") }, select: { id: true, fullName: true } });
  if (!emp) return { error: "Choose the employee." };
  const raw = parseFloat(str(fd, "amount").replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(raw) || raw === 0) return { error: "Enter the amount." };
  const signed = str(fd, "direction") === "company_owes" ? -Math.abs(raw) : Math.abs(raw);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(str(fd, "date")) ? new Date(`${str(fd, "date")}T12:00:00`) : new Date();
  const kind = str(fd, "kind") === "opening" ? "opening" : "adjustment";
  // One opening balance per employee: a new one replaces the old one instead of adding to it.
  if (kind === "opening") await db.employeeAccountEntry.deleteMany({ where: { employeeId: emp.id, kind: "opening" } });
  await db.employeeAccountEntry.create({ data: { employeeId: emp.id, date, kind, amount: signed, note: str(fd, "note").slice(0, 300) || null, createdById: u.id } });
  await audit(u.id, "create", "employeeAccount", emp.id, `${kind === "opening" ? "Opening balance" : "Adjustment"} ${signed.toLocaleString()} for ${emp.fullName}`);
  revalidatePath("/hr/payroll/accounts", "layout");
  return { ok: true, message: "Saved." };
}

export async function deleteAccountEntry(fd: FormData) {
  const u = await manager();
  if (!u) return;
  const e = await db.employeeAccountEntry.findUnique({ where: { id: str(fd, "id") } });
  if (!e) return;
  await db.employeeAccountEntry.delete({ where: { id: e.id } });
  await audit(u.id, "delete", "employeeAccount", e.employeeId, `Removed account entry ${e.amount.toLocaleString()}`);
  revalidatePath("/hr/payroll/accounts", "layout");
}

/** Opening balances from a sheet or pasted table: employee code / name, amount (+ owed by employee), date, note. */
export async function importOpeningBalances(_: FormState, fd: FormData): Promise<FormState> {
  const u = await manager();
  if (!u) return { error: "Only payroll managers can import balances." };
  let rows;
  try { rows = await rowsFrom(fd); } catch (e) { return { error: (e as Error).message }; }
  if (!rows.length) return { error: "Upload the sheet or paste the table (first line = headings)." };
  const find = await employeeFinder();
  let added = 0; const missing: string[] = [];
  for (const r of rows) {
    const emp = find(col(r, "code", "employee code", "emp code", "id"), col(r, "name", "employee"), r);
    const amt = amount(col(r, "balance", "amount", "net", "opening"));
    if (!emp) { const n = col(r, "name", "employee", "code"); if (n) missing.push(n); continue; }
    if (!Number.isFinite(amt) || !amt) continue;
    const neg = /^-|\(|cr\b|payable/i.test(col(r, "balance", "amount", "net", "opening", "type"));
    await db.employeeAccountEntry.deleteMany({ where: { employeeId: emp.id, kind: "opening" } }); // importing again replaces, never doubles
    await db.employeeAccountEntry.create({ data: { employeeId: emp.id, date: parseDay(col(r, "date", "as of")) ?? new Date(), kind: "opening", amount: neg ? -amt : amt, note: col(r, "note", "remarks", "description") || "Opening balance (imported)", createdById: u.id } });
    added++;
  }
  await audit(u.id, "create", "employeeAccount", null, `Imported ${added} opening balance(s)`);
  revalidatePath("/hr/payroll/accounts", "layout");
  return { ok: true, message: `${added} opening balance(s) saved (an earlier opening balance is replaced).${missing.length ? ` Not found: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? "…" : ""}.` : ""}` };
}

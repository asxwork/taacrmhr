"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { str, type FormState } from "@/lib/utils";

/** Employee rules: set one or more attendance rules for the ticked people (fields left on "No change" stay as they are). */
export async function saveEmployeeRules(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!(user.isSuperAdmin || scopeFor(user, "hr.employees", "edit") === "all")) return { error: "Only HR admins can change attendance rules." };
  const ids = str(fd, "ids").split(",").filter(Boolean);
  if (!ids.length) return { error: "Tick at least one person first." };
  const data: Record<string, unknown> = {};
  const said: string[] = [];
  const ot = str(fd, "overtimeRule");
  if (ot) { data.overtimeRule = ot === "shift" ? null : ot; said.push(`overtime: ${ot === "shift" ? "follow shift" : ot}`); }
  const mins = (k: string, max: number, label: string) => {
    const v = str(fd, k).trim();
    if (!v) return true;
    if (v === "-") { data[k] = null; said.push(`${label}: shift default`); return true; }
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > max) return false;
    data[k] = n; said.push(`${label}: ${n} min`); return true;
  };
  const cap = str(fd, "capHours").trim();
  if (cap) {
    if (cap === "-") { data.overtimeCapMin = null; said.push("overtime cap: none"); }
    else { const h = Number(cap); if (!Number.isFinite(h) || h <= 0 || h > 16) return { error: "Overtime cap: 0.5 – 16 hours." }; data.overtimeCapMin = Math.round(h * 60); said.push(`overtime cap: ${h}h a day`); }
  }
  if (!mins("graceMin", 240, "grace")) return { error: "Grace: 0 – 240 minutes." };
  for (const [k, label] of [["lateDeduct", "lates cut salary"], ["absentDeduct", "absent cuts salary"], ["attendanceExempt", "attendance exempt"]] as const) {
    const v = str(fd, k);
    if (v === "on" || v === "off") { data[k] = v === "on"; said.push(`${label}: ${v === "on" ? "yes" : "no"}`); }
  }
  if (!said.length) return { error: "Choose at least one rule to change." };
  const n = (await db.employee.updateMany({ where: { id: { in: ids } }, data })).count;
  await audit(user.id, "update", "employee", ids.length === 1 ? ids[0]! : null, `Attendance rules for ${n} ${n === 1 ? "person" : "people"}: ${said.join(", ")}`);
  revalidatePath("/hr/attendance/rules");
  revalidatePath("/hr/attendance");
  return { ok: true, message: `Saved for ${n} ${n === 1 ? "person" : "people"}. Attendance and the next payroll use it.` };
}

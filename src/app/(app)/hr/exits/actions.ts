"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { exitReasons } from "@/lib/exit-reasons";
import { str, type FormState } from "@/lib/utils";

/** Add or remove a reason for leaving. */
export async function saveExitReason(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("hr.employees", "edit");
  const list = await exitReasons();
  const name = str(fd, "name").replace(/\s+/g, " ").replace(/—/g, "-").slice(0, 60);
  let next = list;
  if (str(fd, "op") === "remove") next = list.filter((r) => r !== str(fd, "old"));
  else {
    if (name.length < 2) return { error: "Type a reason." };
    if (list.some((r) => r.toLowerCase() === name.toLowerCase())) return { error: `“${name}” is already there.` };
    next = [...list, name];
  }
  if (!next.length) return { error: "Keep at least one reason." };
  const value = JSON.stringify(next);
  await db.setting.upsert({ where: { key: "hr.exitReasons" }, update: { value }, create: { key: "hr.exitReasons", value } });
  await audit(user.id, "update", "setting", "hr.exitReasons", "Exit reasons changed");
  revalidatePath("/hr/exits");
  return { ok: true, message: "Saved." };
}

/**
 * End of employment imported from the old HR system (ResourceInn's End Of Employment export, or the table copied from
 * it): Closed / Completed = left on the completion date (login switched off); Pending / Settlement pending = serving
 * notice. History only: no checklist, exit interview or notifications. Running it again updates the same people.
 */
export async function importExits(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("hr.employees", "edit");
  const { rowsFrom, col, parseDay, employeeFinder } = await import("@/lib/hr-history-import");
  const { addEvent } = await import("@/lib/hr");
  let rows;
  try { rows = await rowsFrom(fd); } catch (e) { return { error: e instanceof Error ? e.message : "Couldn't read the file." }; }
  if (!rows.length) return { error: "Choose the End of Employment file (Excel or CSV), or paste the table." };
  const find = await employeeFinder();
  let left = 0, notice = 0;
  const problems: string[] = [];
  for (const r of rows) {
    const nameCell = col(r, "employee name", "employee", "name"), codeCell = col(r, "employee code", "emp code", "employee id", /^code$/, "code");
    const emp = find(codeCell, nameCell, r);
    const label = nameCell || codeCell || Object.values(r).slice(0, 2).join(" ");
    if (!emp) { if (label.trim()) problems.push(`${label.trim()}: employee not found`); continue; }
    const status = col(r, "status").toLowerCase();
    const resignDay = parseDay(col(r, "resignation date", "notice date", "exit date", /^date$/, "date"));
    const done = parseDay(col(r, "completion date", "completed", "left on", "leaving date"));
    const lastDay = parseDay(col(r, "last working", "lwd")) ?? done ?? resignDay;
    if (!resignDay && !lastDay) { problems.push(`${emp.fullName}: no date`); continue; }
    const pending = /pending|notice|settlement/.test(status) && !/closed|complete/.test(status);
    const reason = col(r, "reason", "remarks") || null;
    const typeText = `${col(r, "type", "exit type", "mode")} ${reason ?? ""}`.toLowerCase();
    const exitType = /terminat|fired|dismiss/.test(typeText) ? "terminated" : /resign/.test(typeText) || !typeText.trim() ? "resigned" : "other";
    const leftDay = done ?? lastDay ?? resignDay!;
    await db.employee.update({ where: { id: emp.id }, data: {
      status: pending ? "notice" : "left", exitType, noticeDate: resignDay ?? lastDay, lastWorkingDay: lastDay ?? resignDay,
      leftAt: pending ? null : leftDay, ...(reason ? { exitReason: reason.slice(0, 190) } : {}),
    } });
    if (!pending && emp.userId) {
      await db.user.update({ where: { id: emp.userId }, data: { active: false } });
      await db.session.deleteMany({ where: { userId: emp.userId } });
    }
    // One history line per person (re-importing doesn't repeat it).
    if (!(await db.employeeEvent.findFirst({ where: { employeeId: emp.id, type: pending ? "resigned" : "exited" } }))) {
      await addEvent(emp.id, pending ? "resigned" : "exited", pending ? (exitType === "terminated" ? "Termination notice" : "Resigned") : exitType === "terminated" ? "Terminated" : "Left the company",
        { date: pending ? resignDay ?? lastDay! : leftDay, details: ["Imported from the old HR system", reason].filter(Boolean).join("\n"), byId: user.id });
    }
    if (pending) notice++; else left++;
  }
  await audit(user.id, "update", "employee", null, `Imported end of employment: ${left} left, ${notice} serving notice`);
  revalidatePath("/hr/exits"); revalidatePath("/hr/employees");
  if (!left && !notice) return { error: problems.length ? problems.slice(0, 12).join(" · ") : "No rows could be read. The file needs an employee (name or code) and a date column." };
  return { ok: true, message: `Imported ${left + notice}: ${left} left, ${notice} serving notice (Pending).${problems.length ? ` Not imported: ${problems.slice(0, 10).join(" · ")}${problems.length > 10 ? ` +${problems.length - 10} more` : ""}` : ""}` };
}

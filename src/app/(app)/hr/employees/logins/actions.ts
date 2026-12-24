"use server";

import { isHrAdmin } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser, type SessionUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { addEvent, nextEmployeeCode, syncUserFromEmployee } from "@/lib/hr";
import { IGNORED_KEY } from "@/lib/login-links";

const PATH = "/hr/employees/logins";
/** Joining up HR and logins changes who sees what, so it takes HR edit + user management (or Super Admin). */
const allowed = (u: SessionUser) => isHrAdmin(u) || (can(u, "hr.employees", "edit") && can(u, "settings.users", "edit"));
type R = { error?: string; message?: string };

/** Join an HR profile to a login: from now on they're one person (My Space, attendance, payslips, team scope). */
export async function linkLogin(employeeId: string, userId: string): Promise<R> {
  const me = await requireUser();
  if (!allowed(me)) return { error: "Only Super Admin, or HR with user management, can link logins." };
  const [emp, user] = await Promise.all([
    db.employee.findUnique({ where: { id: employeeId }, select: { id: true, fullName: true, userId: true } }),
    db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, employee: { select: { id: true } } } }),
  ]);
  if (!emp || !user) return { error: "Not found." };
  if (emp.userId) return { error: `${emp.fullName} already has a login.` };
  if (user.employee) return { error: `${user.email} is already linked to another HR profile.` };
  await db.employee.update({ where: { id: emp.id }, data: { userId: user.id } });
  await syncUserFromEmployee(emp.id);
  await audit(me.id, "update", "employee", emp.id, `Linked HR profile ${emp.fullName} to login ${user.email}`);
  revalidatePath(PATH); revalidatePath("/hr/employees"); revalidatePath("/settings/users");
  return { message: `${emp.fullName} is now linked to ${user.email}.` };
}

/** Separate a login from an HR profile (when they were joined by mistake). Nothing is deleted. */
export async function unlinkLogin(employeeId: string): Promise<R> {
  const me = await requireUser();
  if (!allowed(me)) return { error: "Only Super Admin, or HR with user management, can unlink logins." };
  const emp = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, fullName: true, user: { select: { email: true } } } });
  if (!emp?.user) return { error: "Not linked." };
  await db.employee.update({ where: { id: emp.id }, data: { userId: null } });
  await audit(me.id, "update", "employee", emp.id, `Unlinked login ${emp.user.email} from HR profile ${emp.fullName}`);
  revalidatePath(PATH);
  return { message: `${emp.fullName} and ${emp.user.email} are separate now.` };
}

/** A login with no HR profile: make the HR profile from it (name, email, phone, branch), already linked. */
export async function createHrProfile(userId: string): Promise<R & { href?: string }> {
  const me = await requireUser();
  if (!me.isSuperAdmin && !can(me, "hr.employees", "create")) return { error: "You can't add employees." };
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, phone: true, branchId: true, createdAt: true, employee: { select: { id: true } } } });
  if (!u) return { error: "Not found." };
  if (u.employee) return { error: "This login already has an HR profile." };
  const emp = await db.employee.create({
    data: { code: await nextEmployeeCode(), fullName: u.name, officialEmail: u.email, phone: u.phone, branchId: u.branchId, joiningDate: u.createdAt, status: "active", confirmedAt: u.createdAt, userId: u.id },
  });
  await addEvent(emp.id, "joined", "HR profile made from their AMS login", { date: u.createdAt, byId: me.id });
  await syncUserFromEmployee(emp.id);
  await audit(me.id, "create", "employee", emp.id, `Made HR profile ${emp.fullName} (${emp.code}) from login ${u.email}`);
  revalidatePath(PATH); revalidatePath("/hr/employees");
  return { message: `HR profile ${emp.code} made for ${u.name}. Add their department, designation and joining date.`, href: `/hr/employees/${emp.id}` };
}

/** Shared / system logins (e.g. a reception account) that will never be a person in HR: hide them from the list. */
export async function ignoreLogin(userId: string, hide: boolean): Promise<R> {
  const me = await requireUser();
  if (!allowed(me)) return { error: "Not allowed." };
  const row = await db.setting.findUnique({ where: { key: IGNORED_KEY } });
  const set = new Set<string>(JSON.parse(row?.value || "[]"));
  if (hide) set.add(userId); else set.delete(userId);
  const value = JSON.stringify([...set]);
  await db.setting.upsert({ where: { key: IGNORED_KEY }, update: { value }, create: { key: IGNORED_KEY, value } });
  revalidatePath(PATH);
  return {};
}

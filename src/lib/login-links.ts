// HR profile ↔ AMS login: people who have only one of the two, or both but not joined up, with the likely match for
// each (same email, then same phone, then same name) so HR can link them in one click.
import { db } from "./db";

export const IGNORED_KEY = "hr.loginLinks.ignored";

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const phone10 = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-10);
const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 1 && !["muhammad", "mohammad", "syed", "m", "md"].includes(w)));

type Emp = { id: string; code: string; fullName: string; officialEmail: string | null; personalEmail: string | null; phone: string | null };
type Usr = { id: string; name: string; email: string; phone: string | null };

/** How sure we are that this login is this person: 100 = same email … 0 = no reason to think so. */
export function matchScore(e: Emp, u: Usr): { score: number; why: string } {
  const ue = u.email.toLowerCase();
  if ([e.officialEmail, e.personalEmail].some((m) => m && m.toLowerCase() === ue)) return { score: 100, why: "same email" };
  if (phone10(e.phone).length === 10 && phone10(e.phone) === phone10(u.phone)) return { score: 90, why: "same phone" };
  if (norm(e.fullName) && norm(e.fullName) === norm(u.name)) return { score: 80, why: "same name" };
  const local = ue.split("@")[0]!.replace(/[^a-z]/g, "");
  const ew = words(e.fullName), uw = words(u.name);
  const shared = [...ew].filter((w) => uw.has(w)).length;
  if (shared >= 2) return { score: 70, why: "name matches" };
  if (local.length > 3 && [...ew].some((w) => w.length > 3 && local.includes(w))) return { score: 50, why: "email looks like the name" };
  if (shared === 1 && Math.min(ew.size, uw.size) === 1) return { score: 40, why: "first name matches" };
  return { score: 0, why: "" };
}

export async function loginLinkReport() {
  const ignored = new Set<string>(JSON.parse((await db.setting.findUnique({ where: { key: IGNORED_KEY } }))?.value || "[]"));
  const [emps, users, linked] = await Promise.all([
    db.employee.findMany({ where: { userId: null, status: { not: "left" } }, orderBy: { fullName: "asc" }, select: { id: true, code: true, fullName: true, officialEmail: true, personalEmail: true, phone: true, department: { select: { name: true } }, designation: { select: { name: true } } } }),
    db.user.findMany({ where: { active: true, employee: null }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, phone: true, isSuperAdmin: true, lastSeenAt: true, lastLoginAt: true, roles: { select: { role: { select: { name: true } } } } } }),
    db.employee.findMany({ where: { userId: { not: null }, status: { not: "left" } }, select: { id: true, code: true, fullName: true, officialEmail: true, personalEmail: true, phone: true, user: { select: { id: true, name: true, email: true, phone: true, active: true } } } }),
  ]);
  const people = users.filter((u) => !ignored.has(u.id));
  const best = <T,>(list: T[], score: (x: T) => { score: number; why: string }) =>
    list.map((x) => ({ x, ...score(x) })).filter((m) => m.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);

  const hrOnly = emps.map((e) => ({ emp: e, matches: best(people, (u) => matchScore(e, u)).map((m) => ({ user: m.x, score: m.score, why: m.why })) }));
  const loginOnly = people.map((u) => ({ user: u, matches: best(emps, (e) => matchScore(e, u)).map((m) => ({ emp: m.x, score: m.score, why: m.why })) }));
  // Linked, but the login looks like someone else (different name and email) — worth a look.
  const doubtful = linked.filter((e) => e.user && matchScore(e, e.user).score === 0);
  return { hrOnly, loginOnly, doubtful, ignored: users.filter((u) => ignored.has(u.id)), freeLogins: people, freeEmployees: emps };
}

import { db } from "./db";
import { KNOWN_AREAS } from "./inventory-shared";

/**
 * Area-based assignment (with approval): a Super Admin says who covers which areas (Setting "crm.areaAgents":
 * { "Scheme 33": [userId, "branch:<branchId>", …] }). A "branch:" entry means every sales agent in that branch.
 * Open leads asking about an area whose agent doesn't cover it are suggested for the area's agent with the fewest
 * open leads; nothing moves until a Super Admin approves. Skipped suggestions stay hidden ("crm.areaSkipped").
 */
export const AREA_KEY = "crm.areaAgents";
export const SKIP_KEY = "crm.areaSkipped";
export const isBranchToken = (t: string) => t.startsWith("branch:");

export async function areaAgents(): Promise<Record<string, string[]>> {
  const raw = (await db.setting.findUnique({ where: { key: AREA_KEY } }))?.value;
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
export async function skippedLeads(): Promise<Set<string>> {
  const raw = (await db.setting.findUnique({ where: { key: SKIP_KEY } }))?.value;
  try { return new Set(raw ? (JSON.parse(raw) as string[]) : []); } catch { return new Set(); }
}

/** Areas to offer: the known Karachi areas plus the most asked-for locations on leads. */
export async function areaChoices() {
  const asked = await db.lead.groupBy({ by: ["location"], where: { location: { not: null } }, _count: true, orderBy: { _count: { location: "desc" } }, take: 30 });
  return [...new Set([...KNOWN_AREAS, ...asked.map((a) => a.location!.trim()).filter((x) => x.length > 2)])].sort((a, b) => a.localeCompare(b));
}

/** Active sales agents by branch, for turning "branch:<id>" into people. */
export async function salesByBranch() {
  const { salesPeopleIds } = await import("./sales-people");
  const users = await db.user.findMany({ where: { id: { in: [...(await salesPeopleIds())] }, active: true }, select: { id: true, name: true, branchId: true }, orderBy: { name: "asc" } });
  const byBranch = new Map<string, string[]>();
  for (const u of users) if (u.branchId) byBranch.set(u.branchId, [...(byBranch.get(u.branchId) ?? []), u.id]);
  return { users, byBranch };
}
export const expand = (tokens: string[], byBranch: Map<string, string[]>) =>
  [...new Set(tokens.flatMap((t) => (isBranchToken(t) ? byBranch.get(t.slice(7)) ?? [] : [t])))];

/** The suggestions, plus how many open leads (last 30 days) ask about each area. */
export async function areaOverview() {
  const [map, skipped, { users, byBranch }] = await Promise.all([areaAgents(), skippedLeads(), salesByBranch()]);
  const leads = await db.lead.findMany({
    where: { status: { kind: "open" }, location: { not: null }, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    select: { id: true, name: true, location: true, ownerId: true, owner: { select: { name: true } }, createdAt: true }, orderBy: { createdAt: "desc" }, take: 3000,
  });
  const areas = Object.entries(map).map(([a, t]) => [a, expand(t, byBranch)] as const);
  const allNames = [...new Set([...Object.keys(map)])];
  const demand = new Map<string, number>();
  const allAgents = [...new Set(areas.flatMap(([, ids]) => ids))];
  const load = await db.lead.groupBy({ by: ["ownerId"], where: { ownerId: { in: allAgents }, status: { kind: "open" } }, _count: true });
  const open = new Map(load.map((l) => [l.ownerId!, l._count]));
  const name = new Map(users.map((u) => [u.id, u.name]));
  const suggestions: { leadId: string; lead: string; location: string; area: string; from: string | null; fromId: string | null; toId: string; to: string; options: string[]; createdAt: Date }[] = [];
  for (const l of leads) {
    const loc = l.location!.toLowerCase();
    // The longest area name the lead's location mentions.
    const hit = areas.filter(([a]) => loc.includes(a.toLowerCase())).sort((a, b) => b[0].length - a[0].length)[0];
    const anyArea = hit?.[0] ?? allNames.filter((a) => loc.includes(a.toLowerCase())).sort((a, b) => b.length - a.length)[0];
    if (anyArea) demand.set(anyArea, (demand.get(anyArea) ?? 0) + 1);
    if (!hit || skipped.has(l.id)) continue;
    const [area, ids] = hit;
    const active = ids.filter((id) => name.has(id));
    if (!active.length || (l.ownerId && active.includes(l.ownerId))) continue;
    const to = [...active].sort((a, b) => (open.get(a) ?? 0) - (open.get(b) ?? 0))[0]!;
    open.set(to, (open.get(to) ?? 0) + 1);
    suggestions.push({ leadId: l.id, lead: l.name, location: l.location!, area, from: l.owner?.name ?? null, fromId: l.ownerId, toId: to, to: name.get(to)!, options: active, createdAt: l.createdAt });
  }
  return { suggestions, demand, open };
}

export async function areaSuggestions() {
  return (await areaOverview()).suggestions;
}

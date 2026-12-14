import { db } from "./db";
import { KNOWN_AREAS } from "./inventory-shared";

/**
 * Area-based assignment (with approval): a Super Admin says which agents know which areas (Setting
 * "crm.areaAgents": { "Scheme 33": [userId, …] }). Open leads asking about an area whose agent doesn't cover it are
 * suggested for the area's agent with the fewest open leads; nothing moves until a Super Admin approves.
 */
export const AREA_KEY = "crm.areaAgents";

export async function areaAgents(): Promise<Record<string, string[]>> {
  const raw = (await db.setting.findUnique({ where: { key: AREA_KEY } }))?.value;
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

/** Areas to offer: the known Karachi areas plus the most asked-for locations on leads. */
export async function areaChoices() {
  const asked = await db.lead.groupBy({ by: ["location"], where: { location: { not: null } }, _count: true, orderBy: { _count: { location: "desc" } }, take: 30 });
  return [...new Set([...KNOWN_AREAS, ...asked.map((a) => a.location!.trim()).filter((x) => x.length > 2)])].sort((a, b) => a.localeCompare(b));
}

export async function areaSuggestions() {
  const map = await areaAgents();
  const areas = Object.entries(map).filter(([, ids]) => ids.length);
  if (!areas.length) return [];
  const leads = await db.lead.findMany({
    where: { status: { kind: "open" }, location: { not: null }, createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    select: { id: true, name: true, location: true, ownerId: true, owner: { select: { name: true } }, createdAt: true }, orderBy: { createdAt: "desc" }, take: 2000,
  });
  const allAgents = [...new Set(areas.flatMap(([, ids]) => ids))];
  const [load, names] = await Promise.all([
    db.lead.groupBy({ by: ["ownerId"], where: { ownerId: { in: allAgents }, status: { kind: "open" } }, _count: true }),
    db.user.findMany({ where: { id: { in: allAgents }, active: true }, select: { id: true, name: true } }),
  ]);
  const open = new Map(load.map((l) => [l.ownerId!, l._count]));
  const name = new Map(names.map((u) => [u.id, u.name]));
  const out: { leadId: string; lead: string; location: string; area: string; from: string | null; toId: string; to: string; createdAt: Date }[] = [];
  for (const l of leads) {
    const loc = l.location!.toLowerCase();
    // The longest area name the lead's location mentions.
    const hit = areas.filter(([a]) => loc.includes(a.toLowerCase())).sort((a, b) => b[0].length - a[0].length)[0];
    if (!hit) continue;
    const [area, ids] = hit;
    const active = ids.filter((id) => name.has(id));
    if (!active.length || (l.ownerId && active.includes(l.ownerId))) continue;
    const to = [...active].sort((a, b) => (open.get(a) ?? 0) - (open.get(b) ?? 0))[0]!;
    open.set(to, (open.get(to) ?? 0) + 1);
    out.push({ leadId: l.id, lead: l.name, location: l.location!, area, from: l.owner?.name ?? null, toId: to, to: name.get(to)!, createdAt: l.createdAt });
  }
  return out;
}

import { db } from "./db";
import { zameenIdOf } from "./zameen";

/**
 * Inventory → Duplicates: listings that are the same property saved more than once.
 * Two listings are the same when they share any of:
 *  - the same Zameen number,
 *  - the same title + purpose + size + price,
 *  - the same owner phone + purpose + size (+ same area when both have one),
 *  - the same address + purpose + size + price.
 * Groups the user marked "not duplicates" are skipped (Setting "inventory.notDuplicates", JSON list of id-sets).
 */
const IGNORE_KEY = "inventory.notDuplicates";

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const phone = (s: string | null | undefined) => { const d = (s ?? "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const num = (n: number | null | undefined) => (n == null ? "" : String(Math.round(n * 100) / 100));

const ALIAS_KEY = "inventory.mergedListingIds";
async function aliases(): Promise<Record<string, string>> {
  const raw = (await db.setting.findUnique({ where: { key: ALIAS_KEY } }))?.value;
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
/** The listing a portal id was merged into, so the next sync updates it instead of adding the copy back. */
export async function mergedInto(src: string, externalId: string) {
  const id = (await aliases())[`${src}|${src === "zameen" ? zameenIdOf(externalId) ?? externalId : externalId}`];
  return id && (await db.unit.findUnique({ where: { id }, select: { id: true } })) ? id : null;
}
async function addAliases(pairs: [string, string][]) {
  if (!pairs.length) return;
  const map = await aliases();
  for (const [k, v] of pairs) map[k] = v;
  const value = JSON.stringify(Object.fromEntries(Object.entries(map).slice(-20000)));
  await db.setting.upsert({ where: { key: ALIAS_KEY }, update: { value }, create: { key: ALIAS_KEY, value } });
}

export const groupKey = (ids: string[]) => [...ids].sort().join(",");

export async function ignoredGroups() {
  const raw = (await db.setting.findUnique({ where: { key: IGNORE_KEY } }))?.value;
  try { return new Set<string>(raw ? JSON.parse(raw) : []); } catch { return new Set<string>(); }
}
export async function ignoreGroups(keys: string[]) {
  const set = await ignoredGroups();
  for (const k of keys) set.add(k);
  const value = JSON.stringify([...set].slice(-2000));
  await db.setting.upsert({ where: { key: IGNORE_KEY }, update: { value }, create: { key: IGNORE_KEY, value } });
}

const select = {
  id: true, title: true, unitNo: true, type: true, purpose: true, size: true, sizeUnit: true, price: true, area: true, address: true,
  status: true, propertyOwner: true, propertyOwnerPhone: true, externalSource: true, externalId: true, externalUrl: true, createdAt: true,
  owner: { select: { name: true } },
  images: { select: { path: true }, orderBy: { sortOrder: "asc" as const }, take: 1 },
  _count: { select: { deals: true, leads: true, matches: true, images: true } },
};
export type DupListing = Awaited<ReturnType<typeof loadListings>>[number] & { reason?: string };

const loadListings = () => db.unit.findMany({ where: { projectId: null, listingType: { not: "project" } }, select, orderBy: { createdAt: "asc" } });

/** The copy worth keeping: deals, then leads, then matches, sold/booked, photos, then the oldest. */
export const keepScore = (r: { status: string; _count: { deals: number; leads: number; matches: number; images: number } }) =>
  r._count.deals * 1000 + r._count.leads * 100 + r._count.matches * 10 + (r.status !== "available" ? 5 : 0) + Math.min(r._count.images, 4);

export async function findDuplicates() {
  const [rows, ignored] = await Promise.all([loadListings(), ignoredGroups()]);
  // Union–find over the matching rules.
  const parent = new Map(rows.map((r) => [r.id, r.id]));
  const find = (x: string): string => { const p = parent.get(x)!; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const reason = new Map<string, Set<string>>();
  const byKey = new Map<string, string>();
  const link = (key: string, id: string, why: string) => {
    const other = byKey.get(key);
    if (!other) { byKey.set(key, id); return; }
    const a = find(other), b = find(id);
    if (a !== b) parent.set(b, a);
    for (const x of [other, id]) reason.set(x, (reason.get(x) ?? new Set()).add(why));
  };
  for (const r of rows) {
    const z = r.externalSource === "zameen" ? zameenIdOf(r.externalId ?? "") ?? zameenIdOf(r.externalUrl ?? "") : null;
    if (z) link(`z|${z}`, r.id, "Same Zameen number");
    const t = norm(r.title);
    if (t.length >= 8 && r.size) link(`t|${t}|${r.purpose}|${num(r.size)}${r.sizeUnit}|${num(r.price)}`, r.id, "Same title, size and price");
    const ph = phone(r.propertyOwnerPhone);
    if (ph && r.size) link(`p|${ph}|${r.purpose}|${num(r.size)}${r.sizeUnit}|${norm(r.area)}|${r.type}`, r.id, "Same owner phone and size");
    const ad = norm(r.address);
    if (ad.length >= 8 && r.size && r.price) link(`a|${ad}|${r.purpose}|${num(r.size)}${r.sizeUnit}|${num(r.price)}`, r.id, "Same address, size and price");
  }
  const groups = new Map<string, DupListing[]>();
  for (const r of rows) if (reason.has(r.id)) { const g = find(r.id); groups.set(g, [...(groups.get(g) ?? []), { ...r, reason: [...reason.get(r.id)!].join(" · ") }]); }
  return [...groups.values()]
    .filter((g) => g.length > 1 && !ignored.has(groupKey(g.map((r) => r.id))))
    .map((g) => {
      const sorted = [...g].sort((a, b) => keepScore(b) - keepScore(a) || +a.createdAt - +b.createdAt);
      return { key: groupKey(g.map((r) => r.id)), keepId: sorted[0]!.id, listings: sorted };
    })
    .sort((a, b) => b.listings.length - a.listings.length);
}

/**
 * Merges the extra copies into the one kept: leads and matches move to it, photos too when it has none, the owner's
 * phone/name and Zameen link fill its blanks. A copy with a deal is set off-market (deals keep their history);
 * the rest are deleted (photos to the recycle bin).
 */
export async function mergeDuplicates(keepId: string, dropIds: string[]) {
  const keep = await db.unit.findUnique({ where: { id: keepId }, select: { ...select, notes: true } });
  if (!keep) return 0;
  const { deleteUpload } = await import("./files");
  let done = 0;
  const merged: [string, string][] = [];
  for (const id of dropIds) {
    if (id === keepId) continue;
    const d = await db.unit.findUnique({ where: { id }, select: { ...select, notes: true, ownerId: true, images: { select: { id: true, path: true } }, matches: { select: { id: true, leadId: true } } } });
    if (!d) continue;
    if (d.externalSource && d.externalId) merged.push([`${d.externalSource}|${d.externalSource === "zameen" ? zameenIdOf(d.externalId) ?? d.externalId : d.externalId}`, keepId]);
    await db.lead.updateMany({ where: { unitId: id }, data: { unitId: keepId } });
    // Matches: move the ones the kept listing doesn't already have (a lead can match a listing once).
    const have = new Set((await db.propertyMatch.findMany({ where: { unitId: keepId }, select: { leadId: true } })).map((m) => m.leadId));
    for (const m of d.matches) if (!have.has(m.leadId)) { await db.propertyMatch.update({ where: { id: m.id }, data: { unitId: keepId } }); have.add(m.leadId); }
    const kept = await db.unit.findUnique({ where: { id: keepId }, select: { propertyOwner: true, propertyOwnerPhone: true, area: true, address: true, title: true, _count: { select: { images: true } } } });
    const fill: Record<string, unknown> = {};
    for (const f of ["propertyOwner", "propertyOwnerPhone", "area", "address", "title"] as const) if (!kept?.[f] && d[f]) fill[f] = d[f];
    if (Object.keys(fill).length) await db.unit.update({ where: { id: keepId }, data: fill });
    const movePhotos = !kept?._count.images && d.images.length > 0;
    if (movePhotos) await db.unitImage.updateMany({ where: { unitId: id }, data: { unitId: keepId } });
    if (d._count.deals) {
      await db.unit.update({ where: { id }, data: { status: "offmarket", externalId: d.externalId ? `${d.externalId}-dup-${id.slice(-4)}` : null, offPortalAt: new Date(), notes: [d.notes, `Duplicate of listing ${keepId} (merged ${new Date().toISOString().slice(0, 10)}).`].filter(Boolean).join("\n") } });
    } else {
      if (!movePhotos) for (const img of d.images) await deleteUpload(img.path).catch(() => {});
      await db.unit.delete({ where: { id } });
    }
    done++;
  }
  await addAliases(merged);
  return done;
}

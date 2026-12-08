// Listing photos that are really a logo (our Advisor logo, or an agency logo the portal shows when a listing has no
// photos): the same picture repeated on many listings. Inventory → Listings → Logo photos finds them; replacing them
// removes those photos so the listing shows its default picture (by property type) instead. Their fingerprints are
// remembered, so the Zameen sync doesn't download them again.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "./db";
import { deleteUpload, resolveUpload } from "./files";
import { forget, memo } from "./memo";

export const LOGO_KEY = "inventory.logoHashes";
const sha = (buf: Uint8Array) => createHash("sha1").update(buf).digest("hex");

export async function logoHashes(): Promise<Set<string>> {
  return memo("setting:logoHashes", 60_000, async () => {
    const raw = (await db.setting.findUnique({ where: { key: LOGO_KEY } }))?.value;
    try { return new Set<string>(raw ? JSON.parse(raw) : []); } catch { return new Set<string>(); }
  });
}

/** Is this downloaded photo one of the remembered logos? */
export async function isLogoPhoto(buf: Uint8Array) {
  const known = await logoHashes();
  return known.size > 0 && known.has(sha(buf));
}

async function hashOf(rel: string) {
  const abs = resolveUpload(rel);
  if (!abs) return null;
  try { return sha(await readFile(abs)); } catch { return null; }
}

export type RepeatedPhoto = { hash: string; sample: string; listings: number; photos: number; known: boolean };

/** Pictures used on `min` or more different listings (or already marked as a logo), most used first. */
export async function repeatedPhotos(min = 3): Promise<RepeatedPhoto[]> {
  return memo(`logoScan:${min}`, 5 * 60_000, async () => {
    const rows = await db.unitImage.findMany({ where: { unit: { listingType: { not: "project" } } }, select: { id: true, unitId: true, path: true } });
    const known = await logoHashes();
    const groups = new Map<string, { sample: string; units: Set<string>; photos: number }>();
    for (let i = 0; i < rows.length; i += 16) {
      await Promise.all(rows.slice(i, i + 16).map(async (r) => {
        const h = await hashOf(r.path);
        if (!h) return;
        const g = groups.get(h) ?? { sample: r.path, units: new Set<string>(), photos: 0 };
        g.units.add(r.unitId); g.photos++;
        groups.set(h, g);
      }));
    }
    return [...groups.entries()]
      .filter(([h, g]) => g.units.size >= min || known.has(h))
      .map(([hash, g]) => ({ hash, sample: g.sample, listings: g.units.size, photos: g.photos, known: known.has(hash) }))
      .sort((a, b) => b.listings - a.listings);
  });
}

/** Removes every listing photo with these fingerprints (files go to the recycle bin) and remembers them as logos. */
export async function replaceLogoPhotos(hashes: string[]) {
  const want = new Set(hashes);
  if (!want.size) return { removed: 0, listings: 0 };
  const known = await logoHashes();
  const all = [...new Set([...known, ...want])];
  await db.setting.upsert({ where: { key: LOGO_KEY }, create: { key: LOGO_KEY, value: JSON.stringify(all) }, update: { value: JSON.stringify(all) } });
  forget("setting:logoHashes");
  const rows = await db.unitImage.findMany({ where: { unit: { listingType: { not: "project" } } }, select: { id: true, unitId: true, path: true } });
  const hit: typeof rows = [];
  for (let i = 0; i < rows.length; i += 16) {
    await Promise.all(rows.slice(i, i + 16).map(async (r) => { const h = await hashOf(r.path); if (h && want.has(h)) hit.push(r); }));
  }
  if (hit.length) {
    await db.unitImage.deleteMany({ where: { id: { in: hit.map((r) => r.id) } } });
    for (const r of hit) await deleteUpload(r.path).catch(() => {});
  }
  forget("logoScan:");
  return { removed: hit.length, listings: new Set(hit.map((r) => r.unitId)).size };
}

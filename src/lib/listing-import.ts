// Listings coming in from outside (an Excel / CSV file, or the Zameen agency profile): reading prices and sizes as
// written on portals, the property type, and saving each one — a listing seen before (same source + id) is updated,
// not duplicated. Photos are downloaded once into AMS. Server only.
import { isLogoPhoto } from "./listing-logos";
import { db } from "./db";
import { plainText } from "./listing-text";
import { UNIT_TYPES, guessArea } from "./inventory-shared";
import { saveUpload } from "./files";
import { ownerBranch } from "./crm";

export type ListingIn = {
  externalId?: string | null; externalUrl?: string | null; title?: string | null; purpose?: string | null; type?: string | null;
  price?: string | number | null; size?: string | number | null; sizeUnit?: string | null; beds?: string | number | null; baths?: string | number | null;
  area?: string | null; address?: string | null; description?: string | null; images?: string[]; unitNo?: string | null;
  agent?: string | null; ownerPhone?: string | null; ownerName?: string | null; lat?: number | null; lng?: number | null;
};

/** "PKR 2.5 Crore", "85 Lakh", "1.2 Arab", "Rs 45,000", "45 Thousand" → rupees. */
export function portalPrice(v: string | number | null | undefined): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  const s = v.toLowerCase().replace(/pkr|rs\.?|price|,/g, " ").trim();
  const m = s.match(/([\d.]+)\s*(arab|crore|crores|cr|lakh|lakhs|lac|lacs|l|thousand|k|million|m)?\b/);
  if (!m) return null;
  const n = parseFloat(m[1]!);
  const mult: Record<string, number> = { arab: 1e9, crore: 1e7, crores: 1e7, cr: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, thousand: 1e3, k: 1e3, million: 1e6, m: 1e6 };
  const r = Math.round(n * (mult[m[2] ?? ""] ?? 1));
  return Number.isFinite(r) && r > 0 ? r : null;
}

/** "10 Marla", "1 Kanal", "1,800 Sq. Ft.", "200 Sq. Yd." → size + unit. */
export function portalSize(v: string | number | null | undefined, unitHint?: string | null): { size: number | null; sizeUnit: string } {
  const unitOf = (t: string) => (/kanal/.test(t) ? "kanal" : /marla/.test(t) ? "marla" : /yd|yard|gaz/.test(t) ? "sqyd" : "sqft");
  if (v == null || v === "") return { size: null, sizeUnit: unitOf((unitHint ?? "").toLowerCase()) };
  if (typeof v === "number") return { size: v > 0 ? v : null, sizeUnit: unitOf((unitHint ?? "").toLowerCase()) };
  const s = v.toLowerCase().replace(/,/g, "");
  const n = parseFloat(s.match(/[\d.]+/)?.[0] ?? "");
  return { size: Number.isFinite(n) && n > 0 ? n : null, sizeUnit: unitOf(`${s} ${unitHint ?? ""}`) };
}

/** Portal words → AMS property type. */
export function portalType(v: string | null | undefined, title = ""): (typeof UNIT_TYPES)[number] {
  const t = `${v ?? ""} ${title}`.toLowerCase();
  if (/penthouse/.test(t)) return "Penthouse";
  if (/flat|apartment/.test(t)) return "Apartment";
  if (/farm ?house/.test(t)) return "Farmhouse";
  if (/plot|file/.test(t)) return "Plot";
  if (/shop/.test(t)) return "Shop";
  if (/office/.test(t)) return "Office";
  if (/building|warehouse|factory/.test(t)) return "Building";
  return "House"; // house, upper / lower portion, room, bungalow
}

const intOf = (v: string | number | null | undefined) => { const n = typeof v === "number" ? v : parseInt(String(v ?? "").replace(/\D/g, ""), 10); return Number.isFinite(n) && n > 0 && n < 100 ? n : null; };

/** One photo, tried twice (a slow or busy portal server often answers the second time). */
async function fetchPhoto(url: string) {
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (AMS listing sync)", Accept: "image/*" }, signal: AbortSignal.timeout(20_000) });
      if (r.ok) { const buf = Buffer.from(await r.arrayBuffer()); if (buf.length >= 2000 && buf.length <= 8_000_000) return buf; }
    } catch { /* try again */ }
  }
  return null;
}

export const MAX_LISTING_PHOTOS = 30;

/**
 * Brings a listing's photos up to date with the portal: every portal photo not downloaded yet is added (up to 30,
 * 4 at a time), photos added in AMS are kept. Older copies saved before AMS remembered each photo's link are replaced
 * once the full set has downloaded. Returns how many photos were added.
 */
async function addPhotosFromUrls(unitId: string, urls: string[]) {
  const list = [...new Set(urls)].filter((u) => /^https:\/\//i.test(u)).slice(0, MAX_LISTING_PHOTOS);
  if (!list.length) return 0;
  const [have, unit] = await Promise.all([
    db.unitImage.findMany({ where: { unitId }, select: { id: true, path: true, sourceUrl: true, sortOrder: true } }),
    db.unit.findUnique({ where: { id: unitId }, select: { externalSource: true } }),
  ]);
  const known = new Set(have.map((h) => h.sourceUrl).filter(Boolean));
  // Copies from before each photo's link was kept (portal listings only): replaced by the full set.
  const legacy = unit?.externalSource && !known.size ? have.filter((h) => !h.sourceUrl) : [];
  if (!unit?.externalSource && have.length) return 0; // a listing typed in AMS keeps its own photos
  const todo = list.map((url, i) => ({ url, i })).filter((x) => !known.has(x.url));
  if (!todo.length || (legacy.length && legacy.length >= list.length)) return 0;
  const got: { i: number; url: string; path: string }[] = [];
  for (let s = 0; s < todo.length; s += 4) {
    await Promise.all(todo.slice(s, s + 4).map(async ({ url, i }) => {
      const buf = await fetchPhoto(url);
      if (!buf) return;
      // A remembered logo (Inventory → Listings → Logo photos): skipped, the listing shows its default picture.
      if (await isLogoPhoto(new Uint8Array(buf))) return;
      const saved = await saveUpload(new File([new Uint8Array(buf)], "photo.jpg"), `units/${unitId}`, { maxBytes: 8_000_000 });
      if (!("error" in saved)) got.push({ i, url, path: saved.path });
    }));
  }
  if (!got.length) return 0;
  if (legacy.length) {
    if (got.length <= legacy.length) { const { deleteUpload } = await import("./files"); for (const g of got) await deleteUpload(g.path).catch(() => {}); return 0; }
    await db.unitImage.deleteMany({ where: { id: { in: legacy.map((h) => h.id) } } });
    const { deleteUpload } = await import("./files");
    for (const h of legacy) await deleteUpload(h.path).catch(() => {});
  }
  // Portal order first (cover = first photo), then photos added in AMS.
  for (const g of got) await db.unitImage.create({ data: { unitId, path: g.path, sourceUrl: g.url, sortOrder: g.i } });
  const own = have.filter((h) => !h.sourceUrl && !legacy.includes(h));
  for (const [k, h] of own.entries()) await db.unitImage.update({ where: { id: h.id }, data: { sortOrder: MAX_LISTING_PHOTOS + k } });
  return got.length;
}

/** Portal listings missing some of their portal photos (none, or only some of them downloaded). */
export async function listingsMissingPhotos() {
  return (await db.unit.findMany({ where: { externalPhotos: { not: null } }, select: { id: true, externalPhotos: true, images: { select: { sourceUrl: true } } }, take: 5000 }))
    .flatMap((u) => {
      try {
        const urls = (JSON.parse(u.externalPhotos ?? "[]") as string[]).slice(0, MAX_LISTING_PHOTOS);
        const got = new Set(u.images.map((i) => i.sourceUrl).filter(Boolean));
        // Older copies without links count as done only when there are as many as the portal has.
        const missing = got.size ? urls.some((x) => !got.has(x)) : u.images.length < urls.length;
        return missing ? [{ id: u.id, urls, empty: !u.images.length }] : [];
      } catch { return []; }
    });
}

/** Downloads the photos portal listings are still missing (button, System health + daily job). Empty ones first. */
export async function retryMissingPhotos(limit = 60) {
  const all = await listingsMissingPhotos();
  // Empty listings first, the rest in random order so a photo Zameen removed doesn't hold up the others.
  const units = [...all.filter((u) => u.empty), ...all.filter((u) => !u.empty).sort(() => Math.random() - 0.5)].slice(0, limit);
  let fixed = 0;
  for (const u of units) {
    try { if (await addPhotosFromUrls(u.id, u.urls)) fixed++; } catch { /* next */ }
  }
  return { tried: units.length, fixed, left: (await listingsMissingPhotos()).length };
}

/**
 * Saves one listing. Returns "added" | "updated" | "skipped". With `photos: "background"` the photo downloads run
 * after the reply (big Zameen syncs), else they're awaited.
 */
/**
 * A sync that only read cover photos (quick mode, or a listing page Zameen wouldn't open) mustn't forget the full
 * photo list an earlier full sync saved: the new list comes first, then any saved photos it doesn't have.
 */
function mergePhotoLists(fresh: string[], saved: string | null | undefined) {
  let old: string[] = [];
  try { old = saved ? (JSON.parse(saved) as string[]) : []; } catch { /* none */ }
  const freshSet = new Set(fresh);
  // A full new list replaces the old one; a shorter one (cover only) keeps the old photos after it.
  const keep = fresh.length >= old.length ? [] : old.filter((u) => !freshSet.has(u));
  return [...new Set([...fresh, ...keep])].slice(0, MAX_LISTING_PHOTOS);
}

export async function upsertListing(src: "excel" | "zameen", l: ListingIn, opts: { ownerId?: string | null; userId: string; photoQueue?: { unitId: string; urls: string[] }[] }): Promise<{ status: "added" | "updated" | "skipped"; unitId?: string; priceChanged?: boolean }> {
  const title = (l.title ?? "").trim().slice(0, 200) || null;
  const price = portalPrice(l.price);
  const { size, sizeUnit } = portalSize(l.size, l.sizeUnit);
  if (!title && !price && !size && !l.externalId) return { status: "skipped" };
  const purpose = /rent/i.test(l.purpose ?? "") ? "rent" : "sale";
  const type = portalType(l.type, title ?? "");
  const area = (l.area ?? "").trim().slice(0, 80) || guessArea(`${l.address ?? ""} ${title ?? ""}`) || null;
  const externalId = l.externalId ? String(l.externalId).trim().slice(0, 60) : null;
  // Same listing: its portal id, else (a listing saved before without an id, or re-posted under a new id) the same
  // title, size and purpose (the price may have changed), so a re-sync never adds a second copy.
  const sameText = title ? { title, size, purpose, externalSource: src } : null;
  // A portal id whose copy was merged away (Inventory → Duplicates) updates the listing it was merged into.
  const aliasOf = externalId ? await (await import("./listing-duplicates")).mergedInto(src, externalId) : null;
  const alias = aliasOf ? await db.unit.findUnique({ where: { id: aliasOf } }) : null;
  const existing = alias ?? (externalId ? await db.unit.findFirst({ where: { externalSource: src, externalId }, orderBy: { createdAt: "asc" } }) : null)
    ?? (sameText ? await db.unit.findFirst({ where: externalId ? { ...sameText, OR: [{ externalId: null }, { offPortalAt: { not: null } }] } : sameText, orderBy: { createdAt: "asc" } }) : null);
  const photos = l.images?.length ? mergePhotoLists(l.images, existing?.externalPhotos) : [];
  const data = {
    title, purpose, listingType: purpose === "rent" ? "rental" : "resale", type, price, size, sizeUnit,
    bedrooms: intOf(l.beds), bathrooms: intOf(l.baths), area, address: (l.address ?? "").trim().slice(0, 300) || null,
    // A re-sync without the id / link keeps the saved ones (losing the id made the next sync add a copy).
    externalSource: src, externalId: (alias ? alias.externalId : externalId) ?? existing?.externalId ?? null, externalUrl: (alias ? alias.externalUrl : l.externalUrl) ?? existing?.externalUrl ?? null, syncedAt: new Date(), offPortalAt: null,
    ...(photos.length && { externalPhotos: JSON.stringify(photos) }),
    ...(l.lat != null && l.lng != null && { lat: l.lat, lng: l.lng }),
    ...(l.ownerName && { propertyOwner: l.ownerName.slice(0, 120) }), ...(l.ownerPhone && { propertyOwnerPhone: l.ownerPhone.slice(0, 40) }),
  };
  let unitId: string, status: "added" | "updated", priceChanged = false;
  if (existing) {
    // Keep what the team changed in AMS: status, responsible agent, notes; refresh the portal details.
    await db.unit.update({ where: { id: existing.id }, data: { ...data, notes: existing.notes && !/<br|&(amp|nbsp);/i.test(existing.notes) ? existing.notes : (plainText(l.description || existing.notes).slice(0, 5000) || null) } });
    priceChanged = existing.price !== price && price != null;
    if (priceChanged) await (await import("./unit-public")).recordPriceChange(existing.id, existing.price, price, opts.userId).catch(() => {});
    unitId = existing.id; status = "updated";
  } else {
    const ownerId = opts.ownerId ?? null;
    const u = await db.unit.create({ data: {
      ...data, unitNo: (l.unitNo ?? "").trim().slice(0, 60) || (externalId ? `Z-${externalId}` : `L-${Date.now().toString(36).slice(-6)}`),
      notes: plainText(l.description).slice(0, 5000) || null, ownerId, branchId: await ownerBranch(ownerId), status: "available",
    } });
    unitId = u.id; status = "added";
    if (price != null) await (await import("./unit-public")).recordPriceChange(u.id, null, price, opts.userId).catch(() => {});
  }
  if (photos.length) {
    if (opts.photoQueue) opts.photoQueue.push({ unitId, urls: photos });
    else await addPhotosFromUrls(unitId, photos);
  }
  return { status, unitId, priceChanged };
}

/** Photos for many listings, one after another (run in the background after a sync). */
export async function downloadQueuedPhotos(queue: { unitId: string; urls: string[] }[]) {
  let n = 0;
  for (const q of queue) n += await addPhotosFromUrls(q.unitId, q.urls);
  return n;
}

/** People by name (employee full name or user name), for "Agent" columns. */
export async function agentFinder() {
  const [users, employees] = await Promise.all([db.user.findMany({ where: { active: true }, select: { id: true, name: true, email: true } }), db.employee.findMany({ where: { userId: { not: null } }, select: { userId: true, fullName: true, code: true } })]);
  const key = (s: string) => s.trim().toLowerCase().replace(/[.\s]+/g, " ");
  const map = new Map<string, string>([...employees.map((e) => [key(e.fullName), e.userId!] as const), ...employees.filter((e) => e.code).map((e) => [key(e.code), e.userId!] as const), ...users.map((u) => [key(u.name), u.id] as const), ...users.map((u) => [key(u.email), u.id] as const)]);
  return (name: string | null | undefined) => {
    if (!name?.trim()) return null;
    const k = key(name);
    return map.get(k) ?? [...map.entries()].find(([x]) => x.length > 3 && (x.startsWith(k) || k.startsWith(x)))?.[1] ?? null;
  };
}

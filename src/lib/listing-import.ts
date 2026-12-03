// Listings coming in from outside (an Excel / CSV file, or the Zameen agency profile): reading prices and sizes as
// written on portals, the property type, and saving each one — a listing seen before (same source + id) is updated,
// not duplicated. Photos are downloaded once into AMS. Server only.
import { db } from "./db";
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

/**
 * Downloads up to 12 photos into a listing, 4 at a time. A listing with photos is left alone, except a portal
 * listing with only its cover photo when the full set is now known: the cover is replaced by all its photos.
 */
async function addPhotosFromUrls(unitId: string, urls: string[]) {
  const list = [...new Set(urls)].filter((u) => /^https:\/\//i.test(u)).slice(0, 12);
  const have = await db.unitImage.findMany({ where: { unitId }, select: { id: true, path: true } });
  if (have.length) {
    const unit = await db.unit.findUnique({ where: { id: unitId }, select: { externalSource: true } });
    if (!(unit?.externalSource && have.length === 1 && list.length > 1)) return 0;
  }
  const got: { i: number; path: string }[] = [];
  for (let s = 0; s < list.length; s += 4) {
    await Promise.all(list.slice(s, s + 4).map(async (url, k) => {
      const buf = await fetchPhoto(url);
      if (!buf) return;
      const saved = await saveUpload(new File([new Uint8Array(buf)], "photo.jpg"), `units/${unitId}`, { maxBytes: 8_000_000 });
      if (!("error" in saved)) got.push({ i: s + k, path: saved.path });
    }));
  }
  got.sort((a, b) => a.i - b.i);
  if (have.length && got.length > have.length) {
    await db.unitImage.deleteMany({ where: { id: { in: have.map((h) => h.id) } } });
    const { deleteUpload } = await import("./files");
    for (const h of have) await deleteUpload(h.path).catch(() => {});
  } else if (have.length) {
    const { deleteUpload } = await import("./files");
    for (const g of got) await deleteUpload(g.path).catch(() => {});
    return 0;
  }
  for (const [order, g] of got.entries()) await db.unitImage.create({ data: { unitId, path: g.path, sortOrder: order } });
  return got.length;
}

/** Listings from a portal that still have no photos: tried again from their saved photo links (button + daily job). */
export async function retryMissingPhotos(limit = 60) {
  const units = (await db.unit.findMany({ where: { externalPhotos: { not: null } }, select: { id: true, externalPhotos: true, _count: { select: { images: true } } }, take: 2000 }))
    .filter((u) => { try { const n = (JSON.parse(u.externalPhotos ?? "[]") as string[]).length; return u._count.images === 0 || (u._count.images === 1 && n > 1); } catch { return false; } }).slice(0, limit);
  let fixed = 0;
  for (const u of units) {
    try { const urls = JSON.parse(u.externalPhotos ?? "[]") as string[]; if (urls.length && (await addPhotosFromUrls(u.id, urls))) fixed++; } catch { /* next */ }
  }
  return { tried: units.length, fixed, left: await db.unit.count({ where: { externalPhotos: { not: null }, images: { none: {} } } }) };
}

/**
 * Saves one listing. Returns "added" | "updated" | "skipped". With `photos: "background"` the photo downloads run
 * after the reply (big Zameen syncs), else they're awaited.
 */
export async function upsertListing(src: "excel" | "zameen", l: ListingIn, opts: { ownerId?: string | null; userId: string; photoQueue?: { unitId: string; urls: string[] }[] }): Promise<{ status: "added" | "updated" | "skipped"; unitId?: string; priceChanged?: boolean }> {
  const title = (l.title ?? "").trim().slice(0, 200) || null;
  const price = portalPrice(l.price);
  const { size, sizeUnit } = portalSize(l.size, l.sizeUnit);
  if (!title && !price && !size && !l.externalId) return { status: "skipped" };
  const purpose = /rent/i.test(l.purpose ?? "") ? "rent" : "sale";
  const type = portalType(l.type, title ?? "");
  const area = (l.area ?? "").trim().slice(0, 80) || guessArea(`${l.address ?? ""} ${title ?? ""}`) || null;
  const externalId = l.externalId ? String(l.externalId).trim().slice(0, 60) : null;
  const existing = externalId
    ? await db.unit.findFirst({ where: { externalSource: src, externalId } })
    : title ? await db.unit.findFirst({ where: { title, price, size, externalSource: src } }) : null;
  const data = {
    title, purpose, listingType: purpose === "rent" ? "rental" : "resale", type, price, size, sizeUnit,
    bedrooms: intOf(l.beds), bathrooms: intOf(l.baths), area, address: (l.address ?? "").trim().slice(0, 300) || null,
    externalSource: src, externalId, externalUrl: l.externalUrl ?? null, syncedAt: new Date(), offPortalAt: null,
    ...(l.images?.length && { externalPhotos: JSON.stringify([...new Set(l.images)].slice(0, 12)) }),
    ...(l.lat != null && l.lng != null && { lat: l.lat, lng: l.lng }),
    ...(l.ownerName && { propertyOwner: l.ownerName.slice(0, 120) }), ...(l.ownerPhone && { propertyOwnerPhone: l.ownerPhone.slice(0, 40) }),
  };
  let unitId: string, status: "added" | "updated", priceChanged = false;
  if (existing) {
    // Keep what the team changed in AMS: status, responsible agent, notes; refresh the portal details.
    await db.unit.update({ where: { id: existing.id }, data: { ...data, notes: existing.notes ?? (l.description?.slice(0, 5000) || null) } });
    priceChanged = existing.price !== price && price != null;
    if (priceChanged) await (await import("./unit-public")).recordPriceChange(existing.id, existing.price, price, opts.userId).catch(() => {});
    unitId = existing.id; status = "updated";
  } else {
    const ownerId = opts.ownerId ?? null;
    const u = await db.unit.create({ data: {
      ...data, unitNo: (l.unitNo ?? "").trim().slice(0, 60) || (externalId ? `Z-${externalId}` : `L-${Date.now().toString(36).slice(-6)}`),
      notes: l.description?.slice(0, 5000) || null, ownerId, branchId: await ownerBranch(ownerId), status: "available",
    } });
    unitId = u.id; status = "added";
    if (price != null) await (await import("./unit-public")).recordPriceChange(u.id, null, price, opts.userId).catch(() => {});
  }
  if (l.images?.length) {
    if (opts.photoQueue) opts.photoQueue.push({ unitId, urls: l.images });
    else await addPhotosFromUrls(unitId, l.images);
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

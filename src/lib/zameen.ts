// Zameen sync: Zameen blocks programs from reading its pages, so the agency profile is read in the person's own
// browser by the "Send to AMS" bookmark (lib/zameen-bookmarklet.ts), which posts the listings here with a sync key.
// Each listing is saved by its Zameen ID (lib/listing-import.ts); a full run marks listings gone from Zameen.
import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { upsertListing, downloadQueuedPhotos, type ListingIn } from "./listing-import";
import { inBackground } from "./notify";

const KEY = "zameen.sync";
export type ZameenConfig = {
  hash: string; hint: string; userId: string; defaultOwnerId: string | null; lastSync?: string; last?: { added: number; updated: number; gone: number; listings: number };
  /** The AMS Sync Chrome extension's own key (downloading it again makes a new one). */
  extHash?: string; extAt?: string;
  lastByPurpose?: { sale?: string; rent?: string };
  lastError?: { at: string; reason: string };
  /** Owners sheet re-applied after every sync and every morning. */
  ownersSheet?: { link: string; idCol?: string; agentCol?: string } | null;
  missedAlertAt?: string;
};
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function zameenConfig(): Promise<ZameenConfig | null> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  try { return row ? (JSON.parse(row.value) as ZameenConfig) : null; } catch { return null; }
}
async function saveConfig(c: ZameenConfig) {
  await db.setting.upsert({ where: { key: KEY }, update: { value: JSON.stringify(c) }, create: { key: KEY, value: JSON.stringify(c) } });
}
/** A new sync key (the old bookmark stops working). Returns the key once; only its hash is kept. */
export async function newSyncKey(userId: string) {
  const key = `zs_${randomBytes(18).toString("base64url")}`;
  const old = await zameenConfig();
  await saveConfig({ ...(old ?? { defaultOwnerId: null }), hash: sha(key), hint: key.slice(-4), userId });
  return key;
}
export async function setDefaultOwner(ownerId: string | null) {
  const c = await zameenConfig();
  if (c) await saveConfig({ ...c, defaultOwnerId: ownerId });
}
export async function checkKey(key: string) {
  const c = await zameenConfig();
  return c && key && (sha(key) === c.hash || (c.extHash && sha(key) === c.extHash)) ? c : null;
}
/** A key for the Chrome extension (the bookmark keeps working). */
export async function newExtensionKey(userId: string) {
  const key = `ze_${randomBytes(18).toString("base64url")}`;
  const old = await zameenConfig();
  await saveConfig({ ...(old ?? { defaultOwnerId: null, hash: "", hint: "", userId }), extHash: sha(key), extAt: new Date().toISOString() });
  return key;
}
export async function updateConfig(patch: Partial<ZameenConfig>) {
  const c = await zameenConfig();
  if (c) await saveConfig({ ...c, ...patch });
}
/** The extension couldn't sync (Zameen's check not passed, AMS unreachable…): kept and told to the person who set it up. */
export async function recordFailure(cfg: ZameenConfig, reason: string) {
  await saveConfig({ ...cfg, lastError: { at: new Date().toISOString(), reason: reason.slice(0, 300) } });
  const { notify } = await import("./notify");
  await notify(cfg.userId, "Zameen sync couldn't run", { body: reason.slice(0, 300), link: "/inventory/zameen", watch: true }).catch(() => {});
}

/** What the bookmark sends for each listing (read from Zameen's page data, or the listing cards). */
export type ZListing = {
  id?: string; url?: string; title?: string; price?: number | string; purpose?: string; type?: string; sizeText?: string; areaSqm?: number;
  beds?: number | string; baths?: number | string; locs?: string[]; photos?: string[]; description?: string; lat?: number; lng?: number;
};

const SIZE_IN_TEXT = /([\d.,]+)\s*(marla|kanal|sq\.?\s*yd\.?|sq\.?\s*yards?|sq\.?\s*ft\.?|square feet)/i;
/** Zameen's fields → an AMS listing. Size from the title / card ("10 Marla") when given, else from square metres. */
export function toListing(z: ZListing): ListingIn {
  const sizeText = z.sizeText || z.title?.match(SIZE_IN_TEXT)?.[0] || (z.areaSqm ? `${Math.round(z.areaSqm * 10.7639)} sq ft` : null);
  const locs = (z.locs ?? []).filter(Boolean);
  const specific = locs.filter((l) => !/^(pakistan|karachi|lahore|islamabad|rawalpindi|punjab|sindh)$/i.test(l));
  return {
    // Always the bare listing number (from the id, else the link), so the same listing never gets two ids.
    externalId: zameenIdOf(String(z.id ?? "")) ?? zameenIdOf(z.url ?? "") ?? (z.id ? String(z.id) : null), externalUrl: z.url ?? null, title: z.title ?? null, price: z.price ?? null,
    purpose: /rent/i.test(z.purpose ?? "") ? "rent" : "sale", type: z.type ?? null, size: sizeText, beds: z.beds ?? null, baths: z.baths ?? null,
    area: specific.at(-1) ?? null, address: [...locs].reverse().join(", ") || null, description: z.description ?? null,
    images: (z.photos ?? []).filter((u) => /^https:\/\/media\.zameen\.com\//.test(u)).slice(0, 30), lat: z.lat ?? null, lng: z.lng ?? null,
  };
}

/** Saves a batch from the bookmark (or a pasted / uploaded file). Photos download in the background. */
// One batch at a time: the extension can send pages at once, and featured listings show on many pages, so two
// batches saving the same new listing together would each add it.
let chain: Promise<unknown> = Promise.resolve();
export function syncBatch(cfg: ZameenConfig, listings: ZListing[]) {
  const run = chain.then(() => syncBatchNow(cfg, listings));
  chain = run.catch(() => {});
  return run;
}

async function syncBatchNow(cfg: ZameenConfig, listings: ZListing[]) {
  const queue: { unitId: string; urls: string[] }[] = [];
  let added = 0, updated = 0, skipped = 0;
  for (const z of listings.slice(0, 200)) {
    if (!z.id && !z.title) { skipped++; continue; }
    const r = await upsertListing("zameen", toListing(z), { ownerId: cfg.defaultOwnerId ?? cfg.userId, userId: cfg.userId, photoQueue: queue });
    if (r.status === "added") added++; else if (r.status === "updated") updated++; else skipped++;
  }
  if (queue.length) inBackground(() => downloadQueuedPhotos(queue));
  return { added, updated, skipped };
}

/** End of a full run: listings of that kind (sale / rent) not seen any more are marked gone from Zameen. */
export async function finishSync(cfg: ZameenConfig, seen: string[], purpose: string | null, totals: { added: number; updated: number }) {
  let gone = 0;
  seen = seen.map((id) => zameenIdOf(id) ?? id);
  if (seen.length) {
    const r = await db.unit.updateMany({ where: { externalSource: "zameen", offPortalAt: null, externalId: { notIn: seen }, ...(purpose && { purpose }) }, data: { offPortalAt: new Date() } });
    gone = r.count;
  }
  const now = new Date().toISOString();
  const fresh = (await zameenConfig()) ?? cfg;
  await saveConfig({ ...fresh, lastSync: now, last: { ...totals, gone, listings: seen.length }, lastError: undefined, lastByPurpose: { ...fresh.lastByPurpose, ...(purpose === "sale" || purpose === "rent" ? { [purpose]: now } : {}) } });
  await dedupeZameen().catch((e) => console.error("Zameen duplicate clean-up failed:", e));
  // The owners sheet, if saved, is applied again so new listings go to their agents.
  if (fresh.ownersSheet?.link) inBackground(async () => { const { applyOwnersSheet } = await import("./zameen-owners"); await applyOwnersSheet(fresh.ownersSheet!, fresh.userId); });
  return gone;
}

/** Zameen listing ID from a link ("…-47512345-1521-1.html") or a bare number. */
export function zameenIdOf(v: string) {
  const s = v.trim();
  return s.match(/-(\d{5,})-\d+-\d+\.html/)?.[1] ?? s.match(/^\d{5,}$/)?.[0] ?? s.match(/(\d{6,})/)?.[1] ?? null;
}

/**
 * Every morning (daily job): the saved owners sheet is applied again, and if the extension is set up but nothing
 * synced for 36 hours, the person who set it up is told (once a day).
 */
export async function zameenDaily() {
  const c = await zameenConfig();
  if (!c) return;
  await (await import("./upload-safety")).dropMissingListingPhotos().catch(() => 0);
  await (await import("./listing-import")).retryMissingPhotos(150).catch(() => {});
  if (c.ownersSheet?.link) { const { applyOwnersSheet } = await import("./zameen-owners"); await applyOwnersSheet(c.ownersSheet, c.userId).catch(() => {}); }
  const last = Math.max(+new Date(c.lastSync ?? 0), 0);
  const alerted = c.missedAlertAt && Date.now() - +new Date(c.missedAlertAt) < 20 * 3_600_000;
  if (c.extHash && Date.now() - last > 36 * 3_600_000 && !alerted) {
    const { notify } = await import("./notify");
    await notify(c.userId, "Zameen listings haven't synced for over a day", { body: "Open Chrome on an office computer with the AMS Sync extension (it syncs by itself), or click Send to AMS on the Zameen page.", link: "/inventory/zameen", watch: true }).catch(() => {});
    await saveConfig({ ...c, missedAlertAt: new Date().toISOString() });
  }
}

/**
 * Clears Zameen duplicates: listings with the same Zameen number (old ones were saved with the id written
 * differently, or twice by pages synced together). The one with deals / leads / the most work in AMS stays; an extra
 * copy is deleted, or set off-market when it has a deal or a lead linked. Returns how many copies were cleared.
 */
export async function dedupeZameen() {
  const rows = await db.unit.findMany({
    where: { externalSource: "zameen" },
    select: { id: true, externalId: true, externalUrl: true, status: true, createdAt: true, ownerId: true, notes: true, images: { select: { path: true } }, _count: { select: { deals: true, leads: true, matches: true } } },
    orderBy: { createdAt: "asc" },
  });
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = zameenIdOf(r.externalId ?? "") ?? zameenIdOf(r.externalUrl ?? "");
    if (key) groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const { deleteUpload } = await import("./files");
  let cleared = 0;
  for (const [key, list] of groups) {
    if (list.length < 2) {
      if (list[0] && list[0].externalId !== key) await db.unit.update({ where: { id: list[0].id }, data: { externalId: key } });
      continue;
    }
    const score = (r: (typeof list)[number]) => r._count.deals * 1000 + r._count.leads * 100 + r._count.matches * 10 + (r.status !== "available" ? 5 : 0) + r.images.length;
    const keep = [...list].sort((a, b) => score(b) - score(a) || +a.createdAt - +b.createdAt)[0]!;
    for (const r of list) {
      if (r.id === keep.id) continue;
      if (r._count.deals || r._count.leads) await db.unit.update({ where: { id: r.id }, data: { status: "offmarket", externalId: `${key}-dup-${r.id.slice(-4)}`, offPortalAt: new Date() } });
      else { for (const img of r.images) await deleteUpload(img.path).catch(() => {}); await db.unit.delete({ where: { id: r.id } }); }
      cleared++;
    }
    if (keep.externalId !== key) await db.unit.update({ where: { id: keep.id }, data: { externalId: key } });
  }
  return cleared;
}

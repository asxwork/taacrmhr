"use server";

import Papa from "papaparse";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { normHeader, readSheetFile } from "@/lib/sheet-read";
import { APP_URL } from "@/lib/notify";
import { finishSync, newSyncKey, setDefaultOwner, syncBatch, zameenConfig, type ZListing } from "@/lib/zameen";
import { zameenBookmarklet } from "@/lib/zameen-bookmarklet";
import { str, type FormState } from "@/lib/utils";

async function manager() {
  const user = await requireUser();
  const ok = user.isSuperAdmin || (can(user, "inventory.units", "create") && scopeFor(user, "inventory.units", "edit") === "all");
  return ok ? user : null;
}

/** A new sync key and its bookmark (shown once; the old bookmark stops working). */
export async function makeBookmark(): Promise<{ error?: string; link?: string }> {
  const user = await manager();
  if (!user) return { error: "Only people who manage all listings can set up the Zameen sync." };
  const key = await newSyncKey(user.id);
  await audit(user.id, "update", "setting", "zameen.sync", "New Zameen sync bookmark made");
  return { link: zameenBookmarklet(APP_URL(), key) };
}

export async function saveDefaultOwner(fd: FormData) {
  if (!(await manager())) return;
  await setDefaultOwner(str(fd, "ownerId") || null);
  revalidatePath("/inventory/zameen");
}

/** Listings missing some or all of their photos: downloaded again from their saved photo links (in the background). */
export async function getMissingPhotos(_: FormState, _fd: FormData): Promise<FormState> {
  void _fd;
  const user = await manager();
  if (!user) return { error: "Not allowed." };
  const { db } = await import("@/lib/db");
  const left = (await (await import("@/lib/listing-import")).listingsMissingPhotos()).length;
  const none = await db.unit.count({ where: { externalSource: "zameen", externalPhotos: null, images: { none: {} } } });
  if (!left) return { ok: true, message: none ? `${none} Zameen listing(s) have no photo links saved yet: run Send to AMS once more (choose full details) and their photos come in.` : "Every Zameen listing has all its photos." };
  const { inBackground } = await import("@/lib/notify");
  inBackground(async () => { const { retryMissingPhotos } = await import("@/lib/listing-import"); await retryMissingPhotos(300); });
  revalidatePath("/inventory");
  return { ok: true, message: `Downloading photos for ${Math.min(left, 300)} listing(s) in the background. Refresh Inventory in a few minutes.${none ? ` ${none} more need one more Send to AMS (full details).` : ""}` };
}

/** The file the bookmark saves when Zameen blocks it from reaching AMS. */
export async function uploadZameenFile(_: FormState, fd: FormData): Promise<FormState> {
  const user = await manager();
  if (!user) return { error: "Not allowed." };
  const cfg = await zameenConfig();
  if (!cfg) return { error: "Make the bookmark first (step 1)." };
  const file = fd.get("file");
  if (!(file instanceof File) || !file.size) return { error: "Choose the zameen-listings file." };
  let data: { purpose?: string; full?: boolean; listings?: ZListing[] };
  try { data = JSON.parse(await file.text()); } catch { return { error: "That isn't the file the bookmark saved." }; }
  const list = Array.isArray(data.listings) ? data.listings : [];
  if (!list.length) return { error: "No listings in that file." };
  let added = 0, updated = 0;
  for (let i = 0; i < list.length; i += 200) { const r = await syncBatch(cfg, list.slice(i, i + 200)); added += r.added; updated += r.updated; }
  const gone = data.full ? await finishSync(cfg, list.map((l) => String(l.id ?? "")).filter(Boolean), data.purpose === "rent" ? "rent" : "sale", { added, updated }) : 0;
  revalidatePath("/inventory");
  return { ok: true, message: `${added} new, ${updated} updated${gone ? `, ${gone} no longer on Zameen` : ""}. Photos are downloading.` };
}

/**
 * Who really owns each Zameen listing: an uploaded sheet, pasted table or a Google Sheet link (saved, and applied again
 * after every sync and every morning), with a column for the listing (Zameen ID or link) and one for the agent.
 */
export async function importOwners(_: FormState, fd: FormData): Promise<FormState & { report?: { agent: string; n: number }[]; missing?: string[] }> {
  const user = await manager();
  if (!user) return { error: "Not allowed." };
  const { applyOwners, googleSheetRows } = await import("@/lib/zameen-owners");
  const { updateConfig } = await import("@/lib/zameen");
  let rows: Record<string, string>[] = [];
  const file = fd.get("file"), link = str(fd, "sheet"), text = str(fd, "text");
  const cols = { idCol: str(fd, "idCol") || undefined, agentCol: str(fd, "agentCol") || undefined };
  try {
    if (file instanceof File && file.size) rows = (await readSheetFile(file)).rows;
    else if (link) {
      const got = await googleSheetRows(link);
      if ("error" in got) return { error: got.error };
      rows = got.rows;
    } else if (text) {
      rows = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy", delimiter: text.split("\n")[0]!.includes("\t") ? "\t" : "", transformHeader: normHeader }).data;
    } else return { error: "Upload the sheet, paste it, or give the Google Sheet link." };
  } catch { return { error: "Couldn't read the sheet." }; }
  const r = await applyOwners(rows, user.id, cols);
  if (r.error) return { error: r.error };
  if (link && fd.get("remember") === "on") await updateConfig({ ownersSheet: { link, ...cols } });
  if (fd.get("forget") === "on") await updateConfig({ ownersSheet: null });
  await audit(user.id, "update", "unit", null, `Zameen owners sheet: ${r.total} listings given to ${r.agents?.length ?? 0} agents`);
  revalidatePath("/inventory");
  revalidatePath("/inventory/zameen");
  return {
    ok: true, message: `${r.total} listing(s) with ${r.agents?.length ?? 0} agent(s).${r.notFound?.length ? ` Not found in AMS: ${r.notFound.slice(0, 8).join(", ")}.` : ""}${r.noListing?.length ? ` ${r.noListing.length} row(s) didn't match a synced listing (sync first, or check the link).` : ""}${link && fd.get("remember") === "on" ? " The sheet is saved: it's applied again after every sync and every morning." : ""}`,
    report: r.agents, missing: r.noListing?.slice(0, 15),
  };
}

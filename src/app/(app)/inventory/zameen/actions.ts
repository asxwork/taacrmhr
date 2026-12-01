"use server";

import Papa from "papaparse";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { can, scopeFor } from "@/lib/permissions";
import { audit } from "@/lib/audit";
import { ownerBranch } from "@/lib/crm";
import { normHeader, readSheetFile } from "@/lib/sheet-read";
import { agentFinder } from "@/lib/listing-import";
import { APP_URL } from "@/lib/notify";
import { finishSync, newSyncKey, setDefaultOwner, syncBatch, zameenConfig, zameenIdOf, type ZListing } from "@/lib/zameen";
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
 * Who really owns each Zameen listing: an uploaded sheet, pasted table or a Google Sheet link, with a column for the
 * listing (Zameen ID or link) and one for the agent. Listings are given to those agents.
 */
export async function importOwners(_: FormState, fd: FormData): Promise<FormState & { report?: { agent: string; n: number }[]; missing?: string[] }> {
  const user = await manager();
  if (!user) return { error: "Not allowed." };
  let rows: Record<string, string>[] = [];
  const file = fd.get("file"), link = str(fd, "sheet"), text = str(fd, "text");
  try {
    if (file instanceof File && file.size) rows = (await readSheetFile(file)).rows;
    else if (link) {
      const id = link.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1];
      if (!id) return { error: "That isn't a Google Sheets link." };
      const gid = link.match(/[#&?]gid=(\d+)/)?.[1];
      const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ""}`, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
      const csv = await r.text();
      if (!r.ok || /<html/i.test(csv.slice(0, 200))) return { error: "Google didn't share the sheet. In the sheet: Share → General access → Anyone with the link (Viewer), then try again — or download it as .xlsx and upload it." };
      rows = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: "greedy", transformHeader: normHeader }).data;
    } else if (text) {
      rows = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: "greedy", delimiter: text.split("\n")[0]!.includes("\t") ? "\t" : "", transformHeader: normHeader }).data;
    } else return { error: "Upload the sheet, paste it, or give the Google Sheet link." };
  } catch { return { error: "Couldn't read the sheet." }; }
  if (!rows.length) return { error: "The sheet is empty." };
  const headers = Object.keys(rows[0]!);
  const idCol = str(fd, "idCol") || headers.find((h) => /zameen|listing|property|link|url|\bid\b|ref/.test(h));
  const agentCol = str(fd, "agentCol") || headers.find((h) => /agent|owner|added by|listed by|person|employee|name/.test(h) && h !== idCol);
  const titleCol = headers.find((h) => /title|heading/.test(h) && h !== idCol && h !== agentCol);
  if (!idCol || !agentCol) return { error: `Couldn't tell which columns are the listing and the agent. Columns found: ${headers.join(", ")}. Name them “Zameen link” and “Agent”, or type them below.` };
  const findAgent = await agentFinder();
  const count = new Map<string, number>(), missing = new Set<string>(), noListing: string[] = [];
  for (const r of rows) {
    const agentName = (r[agentCol] ?? "").trim();
    if (!agentName) continue;
    const ownerId = findAgent(agentName);
    if (!ownerId) { missing.add(agentName); continue; }
    const zid = zameenIdOf(r[idCol] ?? "");
    const where = zid ? { externalSource: "zameen", externalId: zid } : titleCol && r[titleCol] ? { externalSource: "zameen", title: r[titleCol]!.trim() } : null;
    if (!where) continue;
    const res = await db.unit.updateMany({ where, data: { ownerId, branchId: await ownerBranch(ownerId) } });
    if (res.count) count.set(agentName, (count.get(agentName) ?? 0) + res.count);
    else noListing.push(r[idCol] ?? "");
  }
  const total = [...count.values()].reduce((a, b) => a + b, 0);
  await audit(user.id, "update", "unit", null, `Zameen owners sheet: ${total} listings given to ${count.size} agents`);
  revalidatePath("/inventory");
  return {
    ok: true, message: `${total} listing(s) given to ${count.size} agent(s).${missing.size ? ` Not found in AMS: ${[...missing].slice(0, 8).join(", ")}.` : ""}${noListing.length ? ` ${noListing.length} row(s) didn't match a synced listing (sync first, or check the link).` : ""}`,
    report: [...count.entries()].map(([agent, n]) => ({ agent, n })).sort((a, b) => b.n - a.n), missing: noListing.slice(0, 15),
  };
}

// Who really owns each Zameen listing: a sheet (Google Sheet link, upload or pasted table) with a column for the
// listing (Zameen link or ID) and one for the agent. Used by Zameen sync step 3, after each sync and every morning.
import Papa from "papaparse";
import { db } from "./db";
import { ownerBranch } from "./crm";
import { normHeader } from "./sheet-read";
import { agentFinder } from "./listing-import";
import { zameenIdOf } from "./zameen";

/** Rows of a Google Sheet shared as "anyone with the link". */
export async function googleSheetRows(link: string): Promise<{ rows: Record<string, string>[] } | { error: string }> {
  const id = link.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1];
  if (!id) return { error: "That isn't a Google Sheets link." };
  const gid = link.match(/[#&?]gid=(\d+)/)?.[1];
  try {
    const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid ? `&gid=${gid}` : ""}`, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
    const csv = await r.text();
    if (!r.ok || /<html/i.test(csv.slice(0, 200))) return { error: "Google didn't share the sheet. In the sheet: Share → General access → Anyone with the link (Viewer), then try again — or download it as .xlsx and upload it." };
    return { rows: Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: "greedy", transformHeader: normHeader }).data };
  } catch { return { error: "Couldn't reach Google Sheets. Try again, or upload the sheet." }; }
}

export type OwnersResult = { error?: string; total?: number; agents?: { agent: string; n: number }[]; notFound?: string[]; noListing?: string[] };

/** Gives each listing in the sheet to its agent. */
export async function applyOwners(rows: Record<string, string>[], userId: string, cols: { idCol?: string; agentCol?: string } = {}): Promise<OwnersResult> {
  if (!rows.length) return { error: "The sheet is empty." };
  const headers = Object.keys(rows[0]!);
  const idCol = cols.idCol || headers.find((h) => /zameen|listing|property|link|url|\bid\b|ref/.test(h));
  const agentCol = cols.agentCol || headers.find((h) => /agent|owner|added by|listed by|person|employee|name/.test(h) && h !== idCol);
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
    // Only listings not already with this agent are changed (keeps "updated" times meaningful).
    const res = await db.unit.updateMany({ where: { ...where, NOT: { ownerId } }, data: { ownerId, branchId: await ownerBranch(ownerId) } });
    const have = res.count || (await db.unit.count({ where }));
    if (have) count.set(agentName, (count.get(agentName) ?? 0) + have);
    else noListing.push(r[idCol] ?? "");
  }
  void userId;
  return { total: [...count.values()].reduce((a, b) => a + b, 0), agents: [...count.entries()].map(([agent, n]) => ({ agent, n })).sort((a, b) => b.n - a.n), notFound: [...missing], noListing };
}

/** The saved sheet link, applied again (after a sync and every morning). */
export async function applyOwnersSheet(sheet: { link: string; idCol?: string; agentCol?: string }, userId: string) {
  const got = await googleSheetRows(sheet.link);
  if ("error" in got) return { error: got.error };
  return applyOwners(got.rows, userId, sheet);
}

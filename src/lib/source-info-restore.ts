import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { db } from "./db";

/**
 * Undo (Dec 14 2026): the one-time lead fill cut the "Calling team · campaign · agent" first line off calling-team
 * leads' Source info, and new calling-team leads were saved without it. Source info must never change, so it is put
 * back: exactly as it was in the last local database snapshot taken before the fill, else rebuilt in its original
 * form ("Calling team · <campaign> · <agent>" + the agent's text). Runs once at start-up. Returns leads restored.
 */
export async function restoreCcSourceInfo() {
  const KEY = "leads.sourceInfoRestored";
  if (await db.setting.findUnique({ where: { key: KEY } })) return -1;
  const filledAt = (await db.setting.findUnique({ where: { key: "leads.requirementFilled" } }))?.value;
  if (!filledAt) { await db.setting.create({ data: { key: KEY, value: "nothing to restore" } }); return 0; }
  const fillTime = new Date(filledAt);

  // Leads that may have lost the first line: a CSR agent and campaign set, source info without the line.
  const hit = (await db.lead.findMany({
    where: { csrAgent: { not: null }, campaign: { not: null }, sourceInfo: { not: null }, NOT: { sourceInfo: { startsWith: "Calling team" } } },
    select: { id: true, sourceInfo: true, campaign: true, csrAgent: true, createdAt: true },
  }));
  if (!hit.length) { await db.setting.create({ data: { key: KEY, value: new Date().toISOString() } }); return 0; }

  // The source info saved before the fill, from the newest local snapshot older than it.
  const before = new Map<string, string | null>();
  try {
    const { LOCAL_BACKUP_DIR } = await import("./file-safety");
    const files = (await readdir(LOCAL_BACKUP_DIR)).filter((f) => /^ams-db-.*\.json\.gz$/.test(f));
    const dated = await Promise.all(files.map(async (f) => ({ f, s: await stat(path.join(LOCAL_BACKUP_DIR, f)) })));
    const pick = dated.filter((d) => d.s.mtime < fillTime && d.s.size < 80_000_000).sort((a, b) => +b.s.mtime - +a.s.mtime)[0];
    if (pick) {
      const dump = JSON.parse(gunzipSync(await readFile(path.join(LOCAL_BACKUP_DIR, pick.f))).toString("utf8")) as { models?: { Lead?: { id: string; sourceInfo: string | null }[] } };
      for (const l of dump.models?.Lead ?? []) before.set(l.id, l.sourceInfo);
    }
  } catch (e) { console.error("Source info restore: snapshot not readable, rebuilding instead:", e); }

  let restored = 0;
  for (const l of hit) {
    // In the snapshot: put its exact text back, but only if it had the "Calling team" line (else it was never cut).
    // Not in it (made after the snapshot, or no snapshot): rebuild the original form.
    let value: string;
    if (before.has(l.id)) { const old = before.get(l.id); if (!old?.startsWith("Calling team")) continue; value = old; }
    else value = `Calling team · ${l.campaign} · ${l.csrAgent}\n${l.sourceInfo}`;
    if (value === l.sourceInfo) continue;
    await db.lead.updateMany({ where: { id: l.id }, data: { sourceInfo: value } });
    restored++;
  }
  await db.setting.create({ data: { key: KEY, value: `${new Date().toISOString()} · ${restored} restored${before.size ? " (from snapshot)" : " (rebuilt)"}` } });
  return restored;
}

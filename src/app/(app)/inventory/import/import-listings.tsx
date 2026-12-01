"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import Link from "@/components/link";
import { importListingRows, type SheetRow } from "./actions";

const FIELDS: [keyof SheetRow, string, RegExp][] = [
  ["title", "Title / headline", /title|headline|heading|name/],
  ["price", "Price", /price|demand|amount|rent/],
  ["purpose", "Sale or rent", /purpose|sale.*rent|for$/],
  ["type", "Property type", /type|category/],
  ["size", "Size", /size|area ?\(|covered|land/],
  ["sizeUnit", "Size unit", /unit of|size unit|marla.*kanal/],
  ["beds", "Bedrooms", /bed/],
  ["baths", "Bathrooms", /bath/],
  ["area", "Area / society", /society|area|location|phase|sector|block/],
  ["address", "Address", /address|street/],
  ["unitNo", "House / plot no.", /plot no|house no|unit|plot/],
  ["externalId", "Listing ID / ref", /id$|ref|listing ?id|code/],
  ["externalUrl", "Link", /link|url/],
  ["images", "Photo links", /image|photo|picture/],
  ["agent", "Agent", /agent|listed by|responsible|owner agent|dealer/],
  ["ownerName", "Property owner", /owner|landlord|seller/],
  ["ownerPhone", "Owner phone", /phone|mobile|contact|cell/],
  ["description", "Description", /desc|detail|note|remark/],
];

/** Excel / CSV of listings → Inventory, matching each column; the same file again updates instead of duplicating. */
export function ImportListings({ agents }: { agents: { id: string; name: string }[] }) {
  const [sheet, setSheet] = useState<{ headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [owner, setOwner] = useState("");
  const [purpose, setPurpose] = useState("sale");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null);
  const read = async (file?: File) => {
    if (!file) return;
    setResult(null);
    try {
      const { readSheetFile } = await import("@/lib/sheet-read");
      const s = await readSheetFile(file);
      const headers = s.headers.filter(Boolean);
      const used = new Set<string>(), guess: Record<string, string> = {};
      for (const [f, , re] of FIELDS) { const h = headers.find((x) => !used.has(x) && re.test(x.toLowerCase())); if (h) { guess[f] = h; used.add(h); } }
      setMap(guess); setSheet({ headers, rows: s.rows.slice(0, 10000) });
    } catch { setResult({ error: "Couldn't read that file. Save it as .xlsx or .csv and try again." }); }
  };
  const run = async () => {
    if (!sheet) return;
    if (!map.title && !map.price) { setResult({ error: "Choose at least the Title or the Price column." }); return; }
    const rows: SheetRow[] = sheet.rows.map((r) => Object.fromEntries(Object.entries(map).filter(([, h]) => h).map(([f, h]) => [f, String(r[h] ?? "")])));
    let added = 0, updated = 0, skipped = 0; const unknown = new Set<string>();
    for (let i = 0; i < rows.length; i += 100) {
      setBusy(`${Math.min(i + 100, rows.length)} of ${rows.length}…`);
      const r = await importListingRows({ rows: rows.slice(i, i + 100), defaultOwnerId: owner || null, purpose }).catch(() => ({ error: "The server didn't answer; try again (rows already imported are updated, not doubled).", added: 0, updated: 0, skipped: 0, unknownAgents: [] as string[] }));
      if (r.error) { setBusy(""); setResult({ error: r.error }); return; }
      added += r.added ?? 0; updated += r.updated ?? 0; skipped += r.skipped ?? 0; r.unknownAgents?.forEach((a) => unknown.add(a));
    }
    setBusy("");
    setResult({ ok: `${added} listing(s) added, ${updated} updated${skipped ? `, ${skipped} empty rows skipped` : ""}.${unknown.size ? ` Agents not found (given to the default): ${[...unknown].slice(0, 10).join(", ")}.` : ""}` });
  };
  if (!sheet) return (
    <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line px-4 py-12 text-center hover:bg-canvas">
      <FileSpreadsheet className="size-8 text-muted" />
      <span className="font-medium">Choose an Excel (.xlsx) or CSV file of listings</span>
      <span className="text-xs text-muted">First row = column names (title, price, size, beds, area, agent…). Next you match the columns.</span>
      <input type="file" accept=".xlsx,.csv" className="mt-2 text-xs" onChange={(e) => void read(e.currentTarget.files?.[0])} />
      {result?.error && <span role="alert" className="text-sm text-red-700">{result.error}</span>}
    </label>
  );
  return (
    <div className="space-y-4">
      <p className="text-sm"><b>{sheet.rows.length}</b> rows found. Match the columns (guessed from the headings):</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {FIELDS.map(([f, label]) => (
          <label key={f} className="text-xs text-muted">{label}
            <select value={map[f] ?? ""} onChange={(e) => setMap({ ...map, [f]: e.target.value })} className="input mt-1 h-9 text-sm">
              <option value="">— not in the file —</option>
              {sheet.headers.map((h) => <option key={h} value={h}>{h}{sheet.rows[0]?.[h] ? ` (e.g. ${String(sheet.rows[0][h]).slice(0, 24)})` : ""}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="block w-60 text-xs text-muted">Agent when the file has none (or isn&apos;t found)
          <select value={owner} onChange={(e) => setOwner(e.target.value)} className="input mt-1 h-9 text-sm"><option value="">Me</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </label>
        {!map.purpose && <label className="block w-48 text-xs text-muted">All rows are
          <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className="input mt-1 h-9 text-sm"><option value="sale">For sale</option><option value="rent">For rent</option></select>
        </label>}
      </div>
      {result?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>}
      {result?.ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.ok} <Link href="/inventory?sort=new" className="font-medium underline">Open Inventory</Link></p>}
      <div className="flex gap-3">
        <button type="button" disabled={!!busy} onClick={() => void run()} className="h-10 rounded-lg bg-navy-900 px-5 text-sm font-medium text-white disabled:opacity-50">{busy ? `Importing ${busy}` : `Import ${sheet.rows.length} listings`}</button>
        <button type="button" onClick={() => { setSheet(null); setResult(null); }} className="text-sm text-muted hover:text-ink">Choose another file</button>
      </div>
      <p className="text-xs text-muted">Prices like “2.5 Crore”, “85 Lakh” and sizes like “10 Marla”, “1 Kanal”, “1,800 sq ft” are understood. Photo links are downloaded into AMS.</p>
    </div>
  );
}

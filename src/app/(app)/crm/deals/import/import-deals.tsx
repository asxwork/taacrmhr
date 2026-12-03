"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import Link from "@/components/link";
import { importDealRows, type DealRow } from "./actions";

const FIELDS: [keyof DealRow | "", string, RegExp][] = [
  ["title", "Deal title", /^(deal|title|deal name|deal title)$/],
  ["client", "Client name", /client|customer|buyer|name/],
  ["phone", "Client phone", /phone|mobile|contact|cell/],
  ["value", "Deal value", /^(?!.*(commission|share|%)).*(value|price|deal size|sale amount|^amount$|^total$)/],
  ["commissionPct", "Commission %", /^(?!.*(agent|company|partner|closer)).*(comm.*%|commission ?(pct|percent|rate))/],
  ["commissionAmount", "Commission amount", /^(?!.*(%|agent|company|partner|closer)).*commission/],
  ["agentSharePct", "Agent share %", /agent.*(share|%)|closer.*%/],
  ["companySharePct", "Company share %", /company.*(share|%)/],
  ["otherAgents", "Other agents / partner", /partner|other agent|shared with/],
  ["agent", "Agent (responsible)", /agent|responsible|sales ?person|closed by|owner/],
  ["closed", "Closed date", /date|closed|closing/],
  ["project", "Project", /project/],
  ["unitNo", "Unit no.", /unit|plot|apartment|flat/],
  ["community", "Community / area", /community|area|location|society|phase/],
  ["developer", "Developer", /developer|builder/],
  ["dealType", "Deal type", /type/],
  ["source", "Lead source", /^source$|lead source|platform/],
  ["notes", "Notes", /note|remark|comment/],
];

/** Excel / CSV of closed deals → AMS deals (Won), with the commission form filled in. */
export function ImportDeals({ agents }: { agents: { id: string; name: string }[] }) {
  const [sheet, setSheet] = useState<{ headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [map, setMap] = useState<Record<string, string>>({});
  const [owner, setOwner] = useState("");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null);
  const read = async (file?: File) => {
    if (!file) return;
    setResult(null);
    try {
      const { readSheetFile } = await import("@/lib/sheet-read");
      const s = await readSheetFile(file);
      const headers = s.headers.filter(Boolean);
      // Guess each AMS field's column from the header names (each column used once).
      const used = new Set<string>(), guess: Record<string, string> = {};
      for (const [f, , re] of FIELDS) { const h = headers.find((x) => !used.has(x) && re.test(x.toLowerCase())); if (f && h) { guess[f] = h; used.add(h); } }
      setMap(guess); setSheet({ headers, rows: s.rows.slice(0, 5000) });
    } catch { setResult({ error: "Couldn't read that file. Save it as .xlsx or .csv and try again." }); }
  };
  const run = async () => {
    if (!sheet) return;
    if (!map.title && !map.client) { setResult({ error: "Choose the column with the deal title or the client name." }); return; }
    const rows: DealRow[] = sheet.rows.map((r) => Object.fromEntries(Object.entries(map).filter(([, h]) => h).map(([f, h]) => [f, String(r[h] ?? "")])));
    let added = 0, skipped = 0; const unknown = new Set<string>();
    for (let i = 0; i < rows.length; i += 200) {
      setBusy(`${Math.min(i + 200, rows.length)} of ${rows.length}…`);
      const r = await importDealRows({ rows: rows.slice(i, i + 200), defaultOwnerId: owner || null }).catch(() => ({ error: "The server didn't answer; try again (rows already imported are skipped).", added: 0, skipped: 0, unknownAgents: [] as string[] }));
      if (r.error) { setBusy(""); setResult({ error: r.error }); return; }
      added += r.added ?? 0; skipped += r.skipped ?? 0; r.unknownAgents?.forEach((a) => unknown.add(a));
    }
    setBusy("");
    setResult({ ok: `Imported ${added} deal(s)${skipped ? `, skipped ${skipped} (empty or already imported)` : ""}.${unknown.size ? ` Agents not found (given to the default agent): ${[...unknown].slice(0, 10).join(", ")}.` : ""}` });
  };
  if (!sheet) return (
    <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line px-4 py-10 text-center hover:bg-canvas">
      <FileSpreadsheet className="size-7 text-muted" />
      <span className="font-medium">Choose an Excel (.xlsx) or CSV file of closed deals</span>
      <span className="text-xs text-muted">First row = column names. Next you match each column to the deal&apos;s fields.</span>
      <input type="file" accept=".xlsx,.csv" className="mt-2 text-xs" onChange={(e) => void read(e.currentTarget.files?.[0])} />
      {result?.error && <span role="alert" className="text-sm text-red-700">{result.error}</span>}
    </label>
  );
  return (
    <div className="space-y-4">
      <p className="text-sm"><b>{sheet.rows.length}</b> rows found. Match the columns (we guessed from the headings):</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {FIELDS.map(([f, label]) => f && (
          <label key={f} className="text-xs text-muted">{label}
            <select value={map[f] ?? ""} onChange={(e) => setMap({ ...map, [f]: e.target.value })} className="input mt-1 h-9 text-sm">
              <option value="">— not in the file —</option>
              {sheet.headers.map((h) => <option key={h} value={h}>{h}{sheet.rows[0]?.[h] ? ` (e.g. ${String(sheet.rows[0][h]).slice(0, 24)})` : ""}</option>)}
            </select>
          </label>
        ))}
      </div>
      <label className="block max-w-sm text-xs text-muted">Agent when the file has none (or the name isn&apos;t found)
        <select value={owner} onChange={(e) => setOwner(e.target.value)} className="input mt-1 h-9 text-sm"><option value="">No agent</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      </label>
      {result?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>}
      {result?.ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.ok} <Link href="/crm/deals" className="font-medium underline">Open Closed deals</Link></p>}
      <div className="flex gap-3">
        <button type="button" disabled={!!busy} onClick={() => void run()} className="h-10 rounded-lg bg-navy-900 px-5 text-sm font-medium text-white disabled:opacity-50">{busy ? `Importing ${busy}` : `Import ${sheet.rows.length} deals`}</button>
        <button type="button" onClick={() => { setSheet(null); setResult(null); }} className="text-sm text-muted hover:text-ink">Choose another file</button>
      </div>
      <p className="text-xs text-muted">Every row becomes a closed (Won) deal with its commission form; the client is matched by phone (or created). Importing the same file again skips deals already there.</p>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import Link from "@/components/link";
import { CheckCircle2, FileUp, Loader2, MessageSquareText, Users } from "lucide-react";
import { findReports, matchPerson, type ParsedReport } from "@/lib/report-import";
import { importOldReports, type ImportResult } from "./actions";
import { cn } from "@/lib/utils";

type Person = { id: string; name: string; active: boolean; phones?: string[] };
type Row = ParsedReport & { key: number; userId: string; day: string; pick: boolean };

/**
 * Import old daily reports: drop the WhatsApp group's chat export (.txt or .zip) or paste messages; each report is
 * matched to a person and a day, which can be changed before importing.
 */
export function ReportImporter({ people, today, remembered = {} }: { people: Person[]; today: string; remembered?: Record<string, string> }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [paste, setPaste] = useState("");
  const [fileName, setFileName] = useState("");
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [who, setWho] = useState("");
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [readError, setReadError] = useState("");

  const load = (raw: string) => {
    const found = findReports(raw);
    setResult(null);
    setRows(found.map((r, key) => {
      // A sender matched in an earlier import wins; then the report's "Name:" line; then the WhatsApp name or number.
      const known = r.sender ? matchPerson(r.sender, people, remembered) : null;
      const p = (known && remembered[r.sender.trim().toLowerCase()] ? known : null) ?? (r.name !== r.sender ? matchPerson(r.name, people) : null) ?? known;
      return { ...r, key, userId: p?.id ?? "", day: r.date && r.date <= today ? r.date : "", pick: !!p && !!r.date };
    }));
    setReadError(found.length ? "" : "No daily reports found. A report needs numbered lines (1. Calls: 40) or a Date: / Name: line.");
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name); setReadError("");
    try {
      if (/\.zip$/i.test(f.name)) {
        // iPhone exports a .zip with _chat.txt inside.
        const JSZip = (await import("jszip")).default;
        const zip = await JSZip.loadAsync(f);
        const txt = Object.values(zip.files).find((z) => !z.dir && /\.txt$/i.test(z.name));
        if (!txt) { setReadError("No chat text (.txt) inside this zip."); return; }
        load(await txt.async("string"));
      } else load(await f.text());
    } catch { setReadError("Couldn't read this file. Export the chat from WhatsApp (Without media) and pick the .txt or .zip."); }
  };

  const shown = useMemo(() => rows.filter((r) => (!from || (r.day && r.day >= from)) && (!to || (r.day && r.day <= to)) && (!who || r.userId === who)), [rows, from, to, who]);
  const ready = shown.filter((r) => r.pick && r.userId && r.day);
  // Two reports for the same person and day: only the last one counts (WhatsApp corrections).
  const dupes = new Set<number>();
  const seen = new Map<string, number>();
  for (const r of ready) { const k = `${r.userId}|${r.day}`; if (seen.has(k)) dupes.add(seen.get(k)!); seen.set(k, r.key); }
  const upd = (key: number, patch: Partial<Row>) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const unmatched = rows.filter((r) => !r.userId).length;
  // One line per WhatsApp sender: pick the person once for all their reports.
  const senders = useMemo(() => {
    const m = new Map<string, { sender: string; count: number; ids: Set<string> }>();
    for (const r of rows) { const k = r.sender || "(no sender)"; const e = m.get(k) ?? { sender: k, count: 0, ids: new Set<string>() }; e.count++; e.ids.add(r.userId); m.set(k, e); }
    return [...m.values()].sort((a, b) => Number(b.ids.has("")) - Number(a.ids.has("")) || b.count - a.count);
  }, [rows]);
  const setSender = (sender: string, userId: string) => setRows((l) => l.map((r) => ((r.sender || "(no sender)") === sender ? { ...r, userId, pick: !!userId && !!r.day } : r)));

  const run = async () => {
    const send = ready.filter((r) => !dupes.has(r.key));
    if (!send.length) return;
    setBusy(true); setResult(null);
    try { setResult(await importOldReports(send.map((r) => ({ userId: r.userId, date: r.day, text: r.text, sentAt: r.sentAt ? new Date(r.sentAt).toISOString() : null, sender: r.sender })), replace)); }
    catch { setResult({ error: "The import didn't go through. Check the internet and try again." }); }
    setBusy(false);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line bg-surface p-6 text-center hover:bg-canvas">
          <FileUp className="size-7 text-muted" />
          <span className="font-medium">{fileName || "Pick the WhatsApp chat export"}</span>
          <span className="text-xs text-muted">In WhatsApp open the group → ⋮ / group name → More → Export chat → Without media. Pick the .txt (Android) or .zip (iPhone).</span>
          <input type="file" accept=".txt,.zip,text/plain,application/zip" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
          <span className="flex items-center gap-1.5 text-sm font-medium"><MessageSquareText className="size-4 text-muted" /> Or paste messages</span>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={5} className="input font-mono text-xs" placeholder={"Paste one report, or many messages copied from the group.\n\n*Name:* Ali Raza\n*Date:* 20-12-2026\n1. Arrival Time: 11:05\n2. Total Calls: 46/50"} />
          <button type="button" onClick={() => { setFileName(""); load(paste); }} disabled={!paste.trim()} className="self-start rounded-lg bg-navy-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-40">Read reports</button>
        </div>
      </div>
      {readError && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{readError}</p>}

      {rows.length > 0 && (
        <div className="rounded-xl border border-line bg-surface">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <Users className="size-4 text-muted" />
            <p className="text-sm font-semibold">Who is who</p>
            <p className="text-xs text-muted">· {senders.length} people sent reports in this chat. Matched by name or phone number; pick anyone AMS couldn&apos;t match and it applies to all their reports. AMS remembers this for the next import.</p>
          </div>
          <div className="grid max-h-72 grid-cols-1 gap-x-6 gap-y-1.5 overflow-y-auto px-4 py-3 md:grid-cols-2">
            {senders.map((s) => {
              const id = s.ids.size === 1 ? [...s.ids][0]! : "";
              return (
                <label key={s.sender} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate" title={s.sender}>{s.sender} <span className="text-xs text-muted">· {s.count}</span></span>
                  <select value={id} onChange={(e) => setSender(s.sender, e.target.value)} className={cn("input h-8 w-52", !id && "border-amber-400 bg-amber-50/50")}>
                    <option value="">{s.ids.size > 1 ? "Different people…" : "Pick who…"}</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? "" : " (left)"}</option>)}
                  </select>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {rows.length > 0 && (
        <div className="rounded-xl border border-line bg-surface">
          <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3 text-sm">
            <p className="mr-auto"><b>{rows.length}</b> reports found{unmatched ? <span className="text-amber-700"> · {unmatched} need a person picked</span> : ""}</p>
            <label className="text-xs text-muted">From<input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="input mt-0.5 h-8 w-36" /></label>
            <label className="text-xs text-muted">To<input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="input mt-0.5 h-8 w-36" /></label>
            <label className="text-xs text-muted">Person<select value={who} onChange={(e) => setWho(e.target.value)} className="input mt-0.5 h-8 w-44"><option value="">Everyone</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <span className="flex gap-1">
              <button type="button" onClick={() => setRows((l) => l.map((r) => (shown.includes(r) ? { ...r, pick: true } : r)))} className="h-8 rounded-lg border border-line px-2.5 text-xs hover:bg-canvas">Tick all</button>
              <button type="button" onClick={() => setRows((l) => l.map((r) => (shown.includes(r) ? { ...r, pick: false } : r)))} className="h-8 rounded-lg border border-line px-2.5 text-xs hover:bg-canvas">Untick all</button>
            </span>
          </div>
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="sticky top-0 bg-canvas text-left text-xs text-muted"><tr><th className="w-10 px-3 py-2" /><th className="px-3 py-2 font-medium">Person</th><th className="px-3 py-2 font-medium">Day</th><th className="px-3 py-2 font-medium">Report</th></tr></thead>
              <tbody className="divide-y divide-line">
                {shown.slice(0, 500).map((r) => (
                  <tr key={r.key} className={cn("align-top", !r.pick && "opacity-50")}>
                    <td className="px-3 py-2.5"><input type="checkbox" checked={r.pick} onChange={(e) => upd(r.key, { pick: e.target.checked })} className="size-4 accent-navy-900" aria-label="Import this one" /></td>
                    <td className="px-3 py-2">
                      <select value={r.userId} onChange={(e) => upd(r.key, { userId: e.target.value, pick: !!e.target.value && !!r.day })} className={cn("input h-8 w-48", !r.userId && "border-amber-400")}>
                        <option value="">Pick who…</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? "" : " (left)"}</option>)}
                      </select>
                      <p className="mt-1 text-[11px] text-muted">WhatsApp: {r.sender || "—"}{r.name && r.name !== r.sender ? ` · Name: ${r.name}` : ""}</p>
                    </td>
                    <td className="px-3 py-2">
                      <input type="date" value={r.day} max={today} onChange={(e) => upd(r.key, { day: e.target.value, pick: !!e.target.value && !!r.userId })} className={cn("input h-8 w-36", !r.day && "border-amber-400")} />
                      {dupes.has(r.key) && <p className="mt-1 text-[11px] text-amber-700">A later report for the same day replaces this one</p>}
                    </td>
                    <td className="px-3 py-2">
                      <p className="text-xs text-muted">{r.lines.length} numbered lines{r.tomorrow ? " · tomorrow's plan" : ""}{r.blockers ? " · blocker" : ""}{r.notes ? " · notes" : ""}</p>
                      <details><summary className="cursor-pointer text-xs text-navy-700 hover:underline">{r.lines.slice(0, 3).map((l) => `${l.label}: ${l.value}`).join(" · ") || r.text.slice(0, 80)}</summary>
                        <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg bg-canvas p-2 text-xs">{r.text}</pre></details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > 500 && <p className="px-4 py-2 text-xs text-muted">Showing the first 500 here; all {shown.length} in this filter are imported. Narrow the dates to check them.</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} className="size-4 accent-navy-900" /> Replace reports already in AMS for the same person and day</label>
            <button type="button" onClick={run} disabled={busy || !ready.length} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-40">
              {busy && <Loader2 className="size-4 animate-spin" />} Import {ready.length - [...dupes].filter((k) => ready.some((r) => r.key === k)).length} reports
            </button>
          </div>
        </div>
      )}

      {result && (result.error
        ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>
        : <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4" /> {result.imported} imported{result.replaced ? `, ${result.replaced} replaced` : ""}{result.skipped ? `, ${result.skipped} skipped (already in AMS for that day)` : ""}.</p>
            {!!result.problems?.length && <ul className="mt-2 list-disc pl-5 text-amber-800">{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            <p className="mt-2">See them in <Link href="/reports/day-reports" className="underline">Team daily reports</Link> (pick the day).</p>
          </div>)}
    </div>
  );
}

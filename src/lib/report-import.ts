// Old daily reports from WhatsApp: read a chat export (or pasted messages), find each daily report, work out who
// sent it and for which day, and turn its numbered lines into the report's lines. Plain code: the browser uses it for
// the preview and the server again when saving.

import type { ReportField } from "@/lib/report-templates";

export type ChatMessage = { at: Date | null; sender: string; text: string };
export type ParsedReport = {
  /** The person: the "Name:" line in the report beats the WhatsApp sender. */
  name: string; sender: string;
  /** yyyy-MM-dd: the "Date:" line in the report beats the day the message was sent. */
  date: string | null; sentAt: Date | null;
  lines: { label: string; value: string }[];
  notes: string; tomorrow: string; blockers: string;
  text: string;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const year = (y: number) => (y < 100 ? 2000 + y : y);
const valid = (y: number, m: number, d: number) => y > 2000 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
const iso = (y: number, m: number, d: number) => (valid(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null);

/** "20-12-2026", "20/12/26", "20.12.2026", "2026-12-20", "20 Dec 2026", "Dec 20, 2026", "20-Dec-26". Pakistan order (day first). */
export function readDate(s: string): string | null {
  const t = s.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  let m = t.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let d = +m[1]!, mo = +m[2]!;
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // 12/20/2026 (month first)
    return iso(year(+m[3]!), mo, d);
  }
  m = t.match(/(\d{1,2})[\s-]*([a-z]{3,9})[\s,-]*(\d{2,4})/);
  if (m && MONTHS.includes(m[2]!.slice(0, 3))) return iso(year(+m[3]!), MONTHS.indexOf(m[2]!.slice(0, 3)) + 1, +m[1]!);
  m = t.match(/([a-z]{3,9})[\s-]*(\d{1,2}),?[\s-]*(\d{2,4})/);
  if (m && MONTHS.includes(m[1]!.slice(0, 3))) return iso(year(+m[3]!), MONTHS.indexOf(m[1]!.slice(0, 3)) + 1, +m[2]!);
  return null;
}

// "20/12/2026, 7:45 pm - Ali Raza: text"  (Android)   ·   "[20/12/2026, 7:45:12 PM] Ali Raza: text"  (iPhone)
const HEAD = /^\[?(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}),?\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?\s?m\.?)?\]?\s*(?:-\s*)?([^:]{1,60}?):\s?([\s\S]*)$/i;

/** Split a WhatsApp chat export into messages (lines without a date header belong to the message above). */
export function parseChat(raw: string): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const line0 of raw.replace(/\r/g, "").split("\n")) {
    const line = line0.replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, "");
    const m = line.match(HEAD);
    const day = m ? readDate(m[1]!) : null;
    if (m && day) {
      let h = +m[2]!; const min = +m[3]!; const ap = m[4]?.toLowerCase().replace(/[^ap]/g, "");
      if (ap === "p" && h < 12) h += 12; if (ap === "a" && h === 12) h = 0;
      // Karachi time (UTC+5) → the real moment.
      const at = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10), h - 5, min));
      out.push({ at, sender: m[5]!.trim(), text: m[6] ?? "" });
    } else if (out.length) out[out.length - 1]!.text += `\n${line}`;
    else if (line.trim()) out.push({ at: null, sender: "", text: line });
  }
  return out;
}

const clean = (s: string) => s.replace(/[*_~]/g, "").replace(/\s+/g, " ").trim();
const NUM = /^\s*(\d{1,2})\s*[.)\-:]\s*(.+)$/;
/** "3. Total Calls: 46/50", "1) Arrival - 11:20", "4. Follow-ups Completed = Yes", "2) Calls 38" → label + value. */
function readLine(l: string): { label: string; value: string } | null {
  const m = l.match(NUM);
  if (!m) return null;
  const body = m[2]!.trim();
  // A colon that isn't inside a time (11:05), then a spaced dash or "=", then a value at the end.
  const colon = body.search(/:(?!\d{2}\b)|:(?=\s)/);
  const at = colon > 0 ? colon : body.search(/\s[-–—=]\s|\s=|=\s/);
  if (at > 0) {
    const label = body.slice(0, at).trim(), value = body.slice(at + 1).replace(/^[\s:=\-–—]+/, "").trim();
    if (label && value) return { label, value };
  }
  const tail = body.match(/^(.+?)\s+(\d[\d,./]*\s*(?:[ap]m)?|yes|no|done|nil|none)$/i);
  if (tail) return { label: tail[1]!.trim(), value: tail[2]!.trim() };
  return null;
}
const KEY = /^\s*[*_]*\s*(name|date|notes?|remarks?|plan for tomorrow|tomorrow(?:'s plan)?|plan|blocked by|blockers?|issues?|problems?)\s*[*_]*\s*[:\-–]\s*[*_]*\s*(.*)$/i;

/** Does this message look like a daily report? (a "Date:"/"Name:" line or "daily report", plus numbered lines) */
export function looksLikeReport(text: string) {
  const numbered = text.split("\n").filter((l) => readLine(clean(l))).length;
  return numbered >= 3 || (numbered >= 1 && /\b(daily\s*report|date\s*[:\-]|name\s*[:\-]|arrival|departure)/i.test(text));
}

/** One report's text → its parts. */
export function parseReport(text: string, msg?: Partial<ChatMessage>): ParsedReport {
  const r: ParsedReport = { name: "", sender: msg?.sender ?? "", date: null, sentAt: msg?.at ?? null, lines: [], notes: "", tomorrow: "", blockers: "", text: text.trim() };
  const rest: string[] = [];
  let into: "notes" | "tomorrow" | "blockers" | null = null;
  for (const raw of text.split("\n")) {
    const l = clean(raw);
    if (!l) { into = null; continue; }
    const k = l.match(KEY);
    if (k) {
      const key = k[1]!.toLowerCase(), v = k[2]!.trim();
      if (key === "name") { r.name = v; into = null; continue; }
      if (key === "date") { r.date = readDate(v) ?? r.date; into = null; continue; }
      into = /tomorrow|plan/.test(key) ? "tomorrow" : /block|issue|problem/.test(key) ? "blockers" : "notes";
      if (v) r[into] = r[into] ? `${r[into]}\n${v}` : v;
      continue;
    }
    const line = readLine(l);
    if (line) { r.lines.push(line); into = null; continue; }
    if (into) { r[into] = r[into] ? `${r[into]}\n${l}` : l; continue; }
    if (!/^daily\s*report\b/i.test(l)) rest.push(l);
  }
  if (rest.length) r.notes = [r.notes, ...rest].filter(Boolean).join("\n");
  if (!r.date && msg?.at) r.date = new Date(+msg.at + 5 * 3_600_000).toISOString().slice(0, 10);
  if (!r.name) r.name = r.sender;
  return r;
}

/** Every daily report in a chat export or in pasted text. A paste with no WhatsApp headers counts as one report. */
export function findReports(raw: string): ParsedReport[] {
  const msgs = parseChat(raw);
  if (msgs.length === 1 && !msgs[0]!.at) return looksLikeReport(raw) || raw.trim() ? [parseReport(raw)] : [];
  return msgs.filter((m) => looksLikeReport(m.text)).map((m) => parseReport(m.text, m));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The person this name is: exact, then first + last name, then contained either way. */
export function matchPerson<T extends { id: string; name: string }>(name: string, people: T[]): T | null {
  const n = norm(name);
  if (!n) return null;
  return people.find((p) => norm(p.name) === n)
    ?? people.find((p) => { const a = norm(p.name).split(" "), b = n.split(" "); return a[0] === b[0] && a.at(-1) === b.at(-1); })
    ?? (n.length >= 4 ? people.find((p) => norm(p.name).includes(n) || n.includes(norm(p.name))) : undefined)
    ?? null;
}

/** The report's lines in the person's template: same wording first, then close wording; unknown lines keep their own. */
export function toAnswers(lines: ParsedReport["lines"], fields: ReportField[]) {
  const used = new Set<number>();
  const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2 && !["total", "the", "and", "for"].includes(w)));
  return lines.map((l) => {
    let i = fields.findIndex((f, j) => !used.has(j) && norm(f.label) === norm(l.label));
    if (i < 0) {
      const lw = words(l.label);
      let best = -1, score = 0;
      fields.forEach((f, j) => {
        if (used.has(j)) return;
        const fw = words(f.label); const common = [...lw].filter((w) => fw.has(w) || [...fw].some((x) => x.startsWith(w) || w.startsWith(x))).length;
        const s = common / Math.max(fw.size, 1);
        if (common && s > score) { score = s; best = j; }
      });
      if (score >= 0.5) i = best;
    }
    if (i >= 0) used.add(i);
    return { q: (i >= 0 ? fields[i]!.label : l.label).slice(0, 200), a: l.value.slice(0, 1000), matched: i >= 0 };
  });
}

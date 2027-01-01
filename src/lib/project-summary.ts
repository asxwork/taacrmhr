// Project summary made from the uploaded brochure and payment plan (Inventory → Projects → Files). With
// ANTHROPIC_API_KEY on the server, Claude reads the files themselves (pictures and tables included); without it the
// files' text is read here (PDF text, or OCR of pictures) and the facts are picked out with simple rules.
// Either way the summary can be edited by hand afterwards. Server only.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { readFile } from "node:fs/promises";
import { db } from "./db";
import { previewOf, resolveUpload } from "./files";
import { readBillText } from "./bill-ocr-server";
import { COMMON_AMENITIES, guessArea } from "./inventory-shared";

export const SUMMARY_KINDS = ["brochure", "payment_plan", "price_list"] as const;

const Facts = z.object({
  overview: z.string().describe("2-3 plain sentences: what the project is, where, by whom, and who it suits."),
  location: z.string().describe("Area / society and city, e.g. 'DHA Phase 8, Karachi'. Empty if not given."),
  developer: z.string().describe("Developer / builder name. Empty if not given."),
  kind: z.string().describe("residential, commercial or mixed."),
  unitTypes: z.array(z.object({
    type: z.string().describe("e.g. '2 bed apartment', 'Shop', '125 sq yd plot'"),
    size: z.string().describe("Size with unit, e.g. '1,150 sq ft'. Empty if not given."),
    price: z.string().describe("Total price as written, e.g. 'PKR 1.85 crore'. Empty if not given."),
  })).describe("Every unit / plot type offered, with size and price if listed."),
  amenities: z.array(z.string()).describe(`Amenities and facilities, short phrases. Use these exact names when one fits: ${COMMON_AMENITIES.join("; ")}. Otherwise a short phrase.`),
  highlights: z.array(z.string()).describe("3-6 selling points an agent can say on a call, short and factual."),
  possession: z.string().describe("Possession / handover date or period, e.g. 'December 2028' or '4 years'. Empty if not given."),
  downPaymentPct: z.number().describe("Down payment / booking % of the price. 0 if not given."),
  installments: z.number().describe("Number of installments. 0 if not given."),
  frequency: z.string().describe("monthly, quarterly or biannual; empty if not given."),
  possessionPct: z.number().describe("% paid on possession. 0 if not given."),
  planDuration: z.string().describe("How long the plan runs, e.g. '3 years'. Empty if not given."),
  planNotes: z.string().describe("Other plan details: balloon payments, discounts for full payment, charges. Empty if none."),
  priceFrom: z.number().describe("Lowest total price in PKR as a plain number (1.85 crore = 18500000). 0 if not given."),
  priceTo: z.number().describe("Highest total price in PKR as a plain number. 0 if not given."),
  projectName: z.string().describe("The project's name as marketed, e.g. 'Sea View Towers'. Empty if not clear."),
  city: z.string().describe("City, e.g. 'Karachi'. Empty if not given."),
  propertyTypes: z.array(z.string()).describe("Kinds of property offered, from: Apartment, Penthouse, Townhouse, Villa, House, Plot, Shop, Office, Studio, Duplex."),
  floors: z.number().describe("Number of floors / storeys. 0 if not given."),
  buildings: z.number().describe("Number of towers / buildings. 0 if not given."),
  totalUnits: z.number().describe("Total number of units / apartments / plots. 0 if not given."),
  landArea: z.string().describe("Land area with unit, e.g. '12 acres'. Empty if not given."),
  launchDate: z.string().describe("Launch / announcement date as written. Empty if not given."),
  nearby: z.array(z.string()).describe("Nearby landmarks with distance or time if given, e.g. 'Sea View — 5 min'."),
  planRows: z.array(z.object({
    unit: z.string().describe("Unit / plot type, e.g. '2 bed A', 'Shop G-12', '125 sq yd'"),
    size: z.string().describe("Size with unit. Empty if not given."),
    total: z.string().describe("Total price as written. Empty if not given."),
    down: z.string().describe("Down payment / booking amount as written. Empty if not given."),
    monthly: z.string().describe("Monthly installment as written. Empty if none."),
    quarterly: z.string().describe("Quarterly / half-yearly installment as written (say which). Empty if none."),
    possession: z.string().describe("Amount on possession / balloon as written. Empty if none."),
  })).describe("Every row of the payment plan table(s), one per unit type, with the amounts exactly as the plan shows them. Empty if there is no table."),
});
export type ProjectFacts = z.infer<typeof Facts>;

const IMG = ["image/jpeg", "image/png", "image/webp"] as const;
const mediaOf = (p: string) => (/\.pdf$/i.test(p) ? "application/pdf" : /\.png$/i.test(p) ? "image/png" : /\.webp$/i.test(p) ? "image/webp" : /\.jpe?g$/i.test(p) ? "image/jpeg" : null);

/** Reads and keeps one file's text (PDF text, or OCR of a picture / picture-only PDF). */
export async function readProjectFileText(fileId: string) {
  const f = await db.projectFile.findUnique({ where: { id: fileId } });
  if (!f) return "";
  const abs = resolveUpload(f.path);
  const buf = abs ? await readFile(abs).catch(() => null) : null;
  if (!buf) return "";
  const pdf = /\.pdf$/i.test(f.path);
  const text = mediaOf(f.path) ? await readBillText(buf, { pdf, previewPath: pdf ? resolveUpload(previewOf(f.path)) : null }) : "";
  await db.projectFile.update({ where: { id: f.id }, data: { text } });
  return text;
}

async function factsByClaude(files: { kind: string; title: string; path: string }[]): Promise<ProjectFacts | null> {
  const items: { label: string; media: string; buf: Buffer }[] = [];
  for (const f of files) {
    const media = mediaOf(f.path);
    const abs = resolveUpload(f.path);
    const buf = media && abs ? await readFile(abs).catch(() => null) : null;
    if (buf && media) items.push({ label: `${f.title} (${f.kind.replace("_", " ")})`, media, buf });
  }
  return factsByClaudeFrom(items);
}

async function factsByClaudeFrom(items: { label: string; media: string; buf: Buffer }[], pasted = ""): Promise<ProjectFacts | null> {
  const content: Anthropic.ContentBlockParam[] = [];
  if (pasted) content.push({ type: "text", text: `Details pasted by the team:\n${pasted}` });
  let bytes = 0;
  for (const { label, media, buf } of items) {
    // One request holds about 24 MB of files: the rest are read as text.
    if (bytes + buf.length > 24_000_000) {
      const t = media === "application/pdf" ? await readBillText(buf, { pdf: true }).catch(() => "") : "";
      if (t.trim()) content.push({ type: "text", text: `File: ${label} (as text)\n${t.slice(0, 60_000)}` });
      continue;
    }
    bytes += buf.length;
    const data = buf.toString("base64");
    content.push({ type: "text", text: `File: ${label}` });
    content.push(media === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: media as (typeof IMG)[number], data } });
  }
  if (!content.length) return null;
  content.push({ type: "text", text: "These are a real-estate project's brochure and payment plan from Pakistan (prices in PKR; lakh = 100,000, crore = 10,000,000). Read them and give the project's facts for the sales team. Only use what the files say; leave a field empty or 0 when it isn't there." });
  const client = new Anthropic();
  const response = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(Facts) },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") return null;
  return response.parsed_output ?? null;
}

// ─── Without Claude: rules over the files' text ──────────────────────────────

const AMENITY_WORDS = ["mosque", "masjid", "park", "gym", "pool", "school", "hospital", "clinic", "security", "gated", "cctv", "parking", "lift", "elevator", "community", "play area", "kids", "mall", "cinema", "food court", "backup", "generator", "water", "jogging", "club", "sauna", "spa", "reception", "lobby", "rooftop", "garden", "solar", "fire"];
const pct = (t: string, re: RegExp) => { const m = t.match(re); const n = m ? Number(m[1]) : 0; return n > 0 && n <= 100 ? n : 0; };
const uniq = (a: string[]) => [...new Map(a.map((x) => [x.toLowerCase(), x])).values()];

/** PKR amount from "1.85 crore", "85 lac", "Rs. 12,500,000". */
function rupees(num: string, unit?: string) {
  const n = Number(num.replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return 0;
  const u = (unit ?? "").toLowerCase();
  return Math.round(u.startsWith("cr") ? n * 1e7 : u.startsWith("la") ? n * 1e5 : u.startsWith("mil") ? n * 1e6 : n);
}

export function factsFromText(text: string, base: { location?: string | null; developer?: string | null; kind?: string } = {}): ProjectFacts {
  const t = text.replace(/\r/g, "");
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  const down = pct(t, /(\d{1,2}(?:\.\d+)?)\s*%\s*(?:down|booking|advance)/i) || pct(t, /(?:down\s*payment|booking)[^\d%]{0,25}(\d{1,2}(?:\.\d+)?)\s*%/i);
  const poss = pct(t, /(\d{1,2}(?:\.\d+)?)\s*%\s*(?:on|at)\s*possession/i) || pct(t, /possession[^\d%]{0,25}(\d{1,2}(?:\.\d+)?)\s*%/i);
  const inst = t.match(/(\d{1,3})\s*(monthly|quarterly|half[- ]?yearly|bi-?annual|six[- ]monthly)?\s*install?ments?/i);
  const freqWord = (inst?.[2] ?? (t.match(/\b(monthly|quarterly|half[- ]?yearly|bi-?annual)\s+install?ments?/i)?.[1] ?? "")).toLowerCase();
  const frequency = freqWord.startsWith("month") ? "monthly" : freqWord.startsWith("quarter") ? "quarterly" : freqWord ? "biannual" : "";
  const duration = t.match(/(\d{1,2}(?:\.\d)?)\s*(?:years?|yrs?)\s*(?:easy\s*)?(?:installment|payment)?\s*plan/i)?.[1] ?? t.match(/plan[^\d]{0,15}(\d{1,2})\s*years?/i)?.[1];
  const possession = t.match(/possession[^\n]{0,30}?((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*,?\s*20\d{2}|20\d{2}|\d\s*years?)/i)?.[1] ?? "";
  const prices = [...t.matchAll(/(?:PKR|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(crore|cr|lacs?|lakhs?|million|mn)?/gi)].map((m) => rupees(m[1]!, m[2])).filter((n) => n >= 500_000);
  const sizeRe = /(\d{1,2}(?:\.\d)?\s*(?:marla|kanal)|\d{2,4}\s*(?:sq\.?\s*(?:yd|yards?)|square yards?)|(?:\d{1,2},\d{3}|\d{3,5})\s*(?:sq\.?\s*ft|sqft|square feet))/gi;
  const sizeOne = new RegExp(sizeRe.source, "i");
  const unitTypes = uniq(lines.filter((l) => sizeOne.test(l) && l.length < 120)).slice(0, 10).map((l) => {
    const size = l.match(sizeOne)?.[0] ?? "";
    const bed = l.match(/(\d)\s*(?:bed|bd|br)\b/i)?.[0];
    const shop = /shop|office|retail|commercial/i.test(l) ? "Commercial unit" : /plot/i.test(l) ? "Plot" : /penthouse/i.test(l) ? "Penthouse" : /villa|house|bungalow/i.test(l) ? "House" : bed ? `${bed} apartment` : "Unit";
    const pm = l.match(/(?:PKR|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(crore|cr|lacs?|lakhs?|million|mn)?/i);
    return { type: shop, size, price: pm ? pm[0] : "" };
  });
  const amenities = uniq(lines.filter((l) => l.length < 60 && AMENITY_WORDS.some((w) => l.toLowerCase().includes(w))).map((l) => l.replace(/^(?:[•\-*]|\d{1,2}[.)])\s*/, ""))).slice(0, 16);
  const overview = lines.filter((l) => l.length > 50 && !/%|install|rs\.|pkr/i.test(l)).slice(0, 2).join(" ").slice(0, 400);
  const num = (re: RegExp) => { const m = t.match(re); const n = m ? Number(m[1]!.replace(/,/g, "")) : 0; return Number.isFinite(n) ? n : 0; };
  const TYPES = ["Apartment", "Penthouse", "Townhouse", "Villa", "House", "Plot", "Shop", "Office", "Studio", "Duplex"];
  const propertyTypes = TYPES.filter((k) => new RegExp(`\\b${k}s?\\b`, "i").test(t));
  const city = ["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Hyderabad", "Multan", "Faisalabad", "Peshawar", "Dubai"].find((c) => new RegExp(`\\b${c}\\b`, "i").test(t)) ?? "";
  const nearby = uniq(lines.filter((l) => l.length < 80 && /\b(\d{1,2})\s*(?:min(?:ute)?s?|km)\b/i.test(l))).slice(0, 8);
  const notes = lines.filter((l) => /balloon|discount|full payment|charges|transfer|token|1st|first/i.test(l) && l.length < 140).slice(0, 4).join(" · ");
  return {
    overview, location: base.location || guessArea(t) || "", developer: base.developer ?? "", kind: base.kind ?? "residential",
    unitTypes, amenities, highlights: [], possession, downPaymentPct: down, installments: inst ? Number(inst[1]) : 0, frequency,
    possessionPct: poss, planDuration: duration ? `${duration} years` : "", planNotes: notes, priceFrom: prices.length ? Math.min(...prices) : 0,
    priceTo: prices.length > 1 ? Math.max(...prices) : 0,
    // The name: an early short line with no numbers (brochures open with it).
    projectName: lines.slice(0, 6).find((l) => l.length >= 4 && l.length <= 40 && !/\d|%|www|http|@/.test(l) && /[a-z]/i.test(l))?.replace(/\b\w+/g, (w) => (w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w)) ?? "", city, propertyTypes,
    floors: num(/(\d{1,3})\s*(?:storeys?|stories|floors)\b/i) || num(/\bG\s*\+\s*(\d{1,3})\b/i), buildings: num(/(\d{1,2})\s*(?:towers|buildings|blocks)\b/i),
    totalUnits: num(/([\d,]{1,6})\s*(?:units|apartments|plots|residences)\b/i), landArea: t.match(/(\d+(?:\.\d+)?\s*(?:acres?|kanals?))/i)?.[1] ?? "",
    launchDate: t.match(/launch(?:ed|ing)?[^\n]{0,20}?((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*,?\s*20\d{2})/i)?.[1] ?? "", nearby, planRows: [],
  };
}

const fmtRs = (n: number) => (n >= 1e7 ? `PKR ${(n / 1e7).toFixed(2).replace(/\.?0+$/, "")} crore` : n >= 1e5 ? `PKR ${(n / 1e5).toFixed(1).replace(/\.0$/, "")} lakh` : `PKR ${n.toLocaleString("en-PK")}`);

/** The facts as the text shown on the project page (and copied for WhatsApp). */
export function summaryText(name: string, f: ProjectFacts) {
  const out: string[] = [];
  out.push(`*${name}*${f.location ? ` — ${f.location}` : ""}${f.developer ? ` · by ${f.developer}` : ""}`);
  if (f.overview) out.push(f.overview);
  if (f.priceFrom) out.push(`Starting from ${fmtRs(f.priceFrom)}`);
  if (f.unitTypes.length) out.push(`Units:\n${f.unitTypes.map((u) => `• ${[u.type, u.size, u.price].filter(Boolean).join(" · ")}`).join("\n")}`);
  const plan = [
    f.downPaymentPct ? `${f.downPaymentPct}% down payment` : "",
    f.installments ? `${f.installments}${f.frequency ? ` ${f.frequency}` : ""} installments` : "",
    f.possessionPct ? `${f.possessionPct}% on possession` : "",
    f.planDuration ? `over ${f.planDuration}` : "",
  ].filter(Boolean);
  if (plan.length || f.planNotes) out.push(`Payment plan: ${plan.join(", ")}${f.planNotes ? `${plan.length ? ". " : ""}${f.planNotes}` : ""}`);
  if (f.planRows?.length) out.push(`Plan by unit:\n${f.planRows.map((r) => `• ${[r.unit, r.size, r.total && `total ${r.total}`, r.down && `down ${r.down}`, r.monthly && `${r.monthly} monthly`, r.quarterly && `${r.quarterly} quarterly`, r.possession && `${r.possession} on possession`].filter(Boolean).join(" · ")}`).join("\n")}`);
  if (f.possession) out.push(`Possession: ${f.possession}`);
  if (f.amenities.length) out.push(`Amenities: ${f.amenities.join(", ")}`);
  if (f.highlights.length) out.push(`Why buy:\n${f.highlights.map((h) => `• ${h}`).join("\n")}`);
  return out.join("\n\n");
}

export const summaryAiOn = () => !!process.env.ANTHROPIC_API_KEY;
/** Qwen (Alibaba Cloud Model Studio): used when QWEN_API_KEY is set on the server and Claude isn't (or fails). */
export const qwenOn = () => !!process.env.QWEN_API_KEY;

/** Project facts from plain text with Qwen (OpenAI-compatible chat API, JSON answer checked against the same schema). */
async function factsByQwen(text: string): Promise<ProjectFacts | null> {
  const base = (process.env.QWEN_BASE_URL || "https://dashscope-intl.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "");
  const shape = JSON.stringify(z.toJSONSchema(Facts));
  const r = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.QWEN_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.QWEN_MODEL || "qwen-plus",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `You read real-estate project documents from Pakistan (prices in PKR; lakh = 100,000, crore = 10,000,000) and answer with one JSON object matching this JSON Schema: ${shape}. Only use what the text says; leave a field empty ("" or 0 or []) when it isn't there.` },
        { role: "user", content: text.slice(0, 60_000) },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(`Qwen ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  const raw = j.choices?.[0]?.message?.content ?? "";
  // Missing fields become empty ("" / 0 / []) so one forgotten field doesn't throw the whole answer away.
  const got = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "")) as Record<string, unknown>;
  const blank = Object.fromEntries(Object.entries(Facts.shape).map(([k, t]) => [k, t instanceof z.ZodArray ? [] : t instanceof z.ZodNumber ? 0 : ""]));
  const parsed = Facts.safeParse({ ...blank, ...got });
  if (!parsed.success) console.error("Qwen answer didn't fit:", parsed.error.issues.slice(0, 3));
  return parsed.success ? parsed.data : null;
}

/** Facts from files that are only being uploaded (the New project form fills its fields from them). */
export async function factsFromUploads(files: File[], max = 4, pasted = ""): Promise<{ facts: ProjectFacts; by: "ai" | "text" } | null> {
  const items: { label: string; media: string; buf: Buffer }[] = [];
  const bigText: string[] = [];
  for (const f of files.slice(0, max)) {
    const media = mediaOf(f.name) ?? (f.type === "application/pdf" || (IMG as readonly string[]).includes(f.type) ? f.type : null);
    if (!media) continue;
    // The AI takes files up to ~30 MB (pictures up to 5 MB). A bigger brochure is read as text instead, so a
    // 150 MB print-quality brochure still fills the project.
    const limit = media === "application/pdf" ? 30_000_000 : 5_000_000;
    if (f.size <= limit) { items.push({ label: f.name, media, buf: Buffer.from(await f.arrayBuffer()) }); continue; }
    if (media === "application/pdf") {
      const t = await readBillText(Buffer.from(await f.arrayBuffer()), { pdf: true }).catch(() => "");
      if (t.trim()) bigText.push(`From ${f.name}:\n${t.slice(0, 60_000)}`);
    }
  }
  pasted = [pasted.trim(), ...bigText].filter(Boolean).join("\n\n").slice(0, 100_000);
  if (!items.length && !pasted) return null;
  if (summaryAiOn() && items.length) {
    try { const facts = await factsByClaudeFrom(items, pasted); if (facts) return { facts, by: "ai" }; } catch (e) { console.error("Reading project files (Claude) failed, using the text instead:", e instanceof Anthropic.APIError ? e.status : e); }
  }
  const texts: string[] = pasted ? [pasted] : [];
  for (const it of items) texts.push(await readBillText(it.buf, { pdf: it.media === "application/pdf" }));
  const text = texts.join("\n\n");
  if ((qwenOn() || (summaryAiOn() && !items.length)) && text.trim().length > 20) {
    try {
      const facts = qwenOn() ? await factsByQwen(text) : await factsByClaudeFrom([], text);
      if (facts) return { facts, by: "ai" };
    } catch (e) { console.error("Reading project text (AI) failed, using rules instead:", (e as Error).message); }
  }
  return text.trim().length > 20 ? { facts: factsFromText(text), by: "text" } : null;
}

/**
 * Makes the project's summary from its latest brochure, payment plan and price list, and fills the project's empty
 * fields (developer, location, payment plan, possession) from it. A hand-edited summary is kept unless `force`.
 */
export async function summarizeProject(projectId: string, opts: { force?: boolean } = {}) {
  const project = await db.project.findUnique({ where: { id: projectId }, include: { files: { where: { kind: { in: [...SUMMARY_KINDS] } }, orderBy: { createdAt: "desc" } } } });
  if (!project) return null;
  if (project.summaryBy === "manual" && !opts.force) return null;
  const latest = SUMMARY_KINDS.map((k) => project.files.find((f) => f.kind === k)).filter((f): f is NonNullable<typeof f> => !!f);
  if (!latest.length) return null;
  let facts: ProjectFacts | null = null;
  let by = "text";
  if (summaryAiOn()) {
    try { facts = await factsByClaude(latest); by = "ai"; } catch (e) { console.error("Project summary (Claude) failed, using the text instead:", e instanceof Anthropic.APIError ? e.status : e); }
  }
  if (!facts) {
    const texts: string[] = [];
    for (const f of latest) texts.push(f.text ?? (await readProjectFileText(f.id)));
    facts = factsFromText(texts.join("\n\n"), { location: project.location, developer: project.developer, kind: project.kind });
    by = "text";
  }
  const kind = ["residential", "commercial", "mixed"].includes(facts.kind) ? facts.kind : project.kind;
  await db.project.update({
    where: { id: project.id },
    data: {
      summary: summaryText(project.name, facts), summaryFacts: JSON.stringify(facts), summaryAt: new Date(), summaryBy: by,
      // Only blanks are filled; what someone typed stays.
      developer: project.developer || facts.developer || null,
      location: project.location || facts.location || null,
      kind,
      possession: project.possession || facts.possession || null,
      planDownPct: project.planDownPct ?? (facts.downPaymentPct || null),
      planInstallments: project.planInstallments ?? (facts.installments || null),
      planFrequency: project.planFrequency ?? (facts.frequency || null),
      planPossessionPct: project.planPossessionPct ?? (facts.possessionPct || null),
      description: project.description || facts.overview || null,
      amenities: project.amenities || (facts.amenities.length ? facts.amenities.join("\n") : null),
      launchPrice: project.launchPrice ?? (facts.priceFrom || null),
      priceTo: project.priceTo ?? (facts.priceTo || null),
      propertyTypes: project.propertyTypes || (facts.propertyTypes?.length ? facts.propertyTypes.join(", ") : null),
      floors: project.floors ?? (facts.floors || null),
      buildings: project.buildings ?? (facts.buildings || null),
      totalUnits: project.totalUnits ?? (facts.totalUnits || null),
      landArea: project.landArea || facts.landArea || null,
      launchDate: project.launchDate || facts.launchDate || null,
      nearby: project.nearby || (facts.nearby?.length ? facts.nearby.join("\n") : null),
    },
  });
  return facts;
}

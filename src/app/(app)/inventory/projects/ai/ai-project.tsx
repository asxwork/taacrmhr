"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, FileText, ImageIcon, Loader2, Sparkles, Upload } from "lucide-react";
import { aiReadProject } from "../../project-actions";
import { saveProject } from "../../actions";
import { pullImagesFromPdf, type PulledImage } from "@/lib/pdf-images";
import { FREQUENCIES, PROJECT_PROPERTY_TYPES } from "@/lib/inventory-shared";
import type { ProjectFacts } from "@/lib/project-summary";
import { cn } from "@/lib/utils";
import { BIG_FROM, uploadInPieces } from "@/lib/big-upload-client";

type Doc = { file: File; kind: "brochure" | "payment_plan" | "other"; ref?: string };
type PlanRow = ProjectFacts["planRows"][number];
const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isImg = (f: File) => /^image\/(jpeg|png|webp)$/.test(f.type);
const guessKind = (f: File): Doc["kind"] => (/plan|payment|schedule|installment|instalment/i.test(f.name) ? "payment_plan" : "brochure");

/** Facts → the New project form's fields (what saveProject reads). */
function fieldsFrom(f: ProjectFacts): Record<string, string> {
  const desc = [f.overview, f.highlights.length ? `Highlights:\n${f.highlights.map((h) => `• ${h}`).join("\n")}` : "",
    f.unitTypes.length ? `Units:\n${f.unitTypes.map((u) => `• ${[u.type, u.size, u.price].filter(Boolean).join(" — ")}`).join("\n")}` : "",
    [f.planDuration && `Plan: ${f.planDuration}`, f.planNotes].filter(Boolean).join(". ")].filter(Boolean).join("\n\n");
  // (The plan table by unit is added to the description when the project is created, from the table shown.)
  const freq = FREQUENCIES.find((x) => f.frequency.toLowerCase().startsWith(x.value.slice(0, 4)))?.value ?? "";
  return {
    name: f.projectName, developer: f.developer, location: f.location.replace(new RegExp(`,?\\s*${f.city}$`, "i"), "") || f.location, city: f.city || "Karachi",
    kind: ["residential", "commercial", "mixed"].includes(f.kind) ? f.kind : "residential", status: "active",
    possession: f.possession, launchPrice: f.priceFrom ? String(f.priceFrom) : "", priceTo: f.priceTo ? String(f.priceTo) : "",
    planDownPct: f.downPaymentPct ? String(f.downPaymentPct) : "", planInstallments: f.installments ? String(f.installments) : "", planFrequency: freq,
    planPossessionPct: f.possessionPct ? String(f.possessionPct) : "", totalUnits: f.totalUnits ? String(f.totalUnits) : "", floors: f.floors ? String(f.floors) : "",
    buildings: f.buildings ? String(f.buildings) : "", landArea: f.landArea, launchDate: f.launchDate, description: desc,
    moreAmenities: f.amenities.join("\n"), nearby: f.nearby.join("\n"), propertyTypes: f.propertyTypes.filter((t) => (PROJECT_PROPERTY_TYPES as readonly string[]).includes(t)).join(","),
  };
}

const FIELDS: [string, string, "text" | "area" | "num"][] = [
  ["name", "Project name", "text"], ["developer", "Developer", "text"], ["location", "Area / society", "text"], ["city", "City", "text"],
  ["possession", "Delivery / possession", "text"], ["launchPrice", "Price from (PKR)", "num"], ["priceTo", "Price to (PKR)", "num"],
  ["planDownPct", "Down payment %", "num"], ["planInstallments", "Installments", "num"], ["planPossessionPct", "On possession %", "num"],
  ["totalUnits", "Units", "num"], ["floors", "Floors", "num"], ["buildings", "Towers", "num"], ["landArea", "Land area", "text"], ["launchDate", "Launch date", "text"],
  ["description", "Description", "area"], ["moreAmenities", "Amenities (one per line)", "area"], ["nearby", "Nearby (one per line)", "area"],
];

export function AiProject() {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [pasted, setPasted] = useState("");
  const [step, setStep] = useState<"pick" | "reading" | "check">("pick");
  const [progress, setProgress] = useState("");
  const [err, setErr] = useState("");
  const [by, setBy] = useState<"ai" | "text" | null>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [images, setImages] = useState<PulledImage[]>([]);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<PlanRow[]>([]);

  /** Files from 8 MB go up in pieces first (progress, retries); the forms then send "upload:<id>" for them. */
  async function sendBig(list: Doc[]) {
    const out = [...list];
    for (let i = 0; i < out.length; i++) {
      const d = out[i]!;
      if (d.ref || d.file.size < BIG_FROM) continue;
      const ref = await uploadInPieces(d.file, (p) => setProgress(`Uploading ${d.file.name}: ${Math.round(p * 100)}%`));
      out[i] = { ...d, ref };
    }
    setDocs(out);
    return out;
  }
  const put = (fd: FormData, name: string, d: Doc) => fd.append(name, d.ref ?? d.file);
  const [saving, start] = useTransition();

  const add = (list: FileList | null) => setDocs((d) => [...d, ...[...(list ?? [])].filter((f) => isPdf(f) || isImg(f)).map((file) => ({ file, kind: guessKind(file) }))].slice(0, 8));

  async function read() {
    setErr(""); setStep("reading");
    try {
      // 1) The pictures, here in the browser (PDF pages / embedded photos; picture files as they are).
      const pics: PulledImage[] = [];
      for (const d of docs) {
        if (isImg(d.file) && d.kind !== "payment_plan") { const url = URL.createObjectURL(d.file); pics.push({ id: d.file.name, blob: d.file, url, w: 0, h: 0, page: 1, file: d.file.name, kind: "image" }); continue; }
        if (isPdf(d.file) && d.kind === "brochure") {
          setProgress(`Pulling pictures out of ${d.file.name}…`);
          pics.push(...(await pullImagesFromPdf(d.file, (n, t) => setProgress(`Pulling pictures out of ${d.file.name}: page ${n} of ${t}`)).catch(() => [])));
        }
      }
      setImages(pics);
      // Pre-ticked: the real pictures; whole pages only when the brochure has no pictures inside.
      const real = pics.filter((p) => p.kind === "image");
      setKeep(new Set((real.length ? real : pics).slice(0, 40).map((p) => p.id)));
      // 2) The facts, on the server (Claude when the key is set, otherwise the files' text).
      const sent = await sendBig(docs);
      setProgress("Reading the brochure and payment plans…");
      const fd = new FormData();
      for (const d of sent) put(fd, "file", d);
      if (pasted.trim()) fd.set("text", pasted);
      const r = await aiReadProject(fd);
      if ("error" in r) { setErr(r.error); setVals({ name: "", city: "Karachi" }); setBy(null); }
      else { setVals(fieldsFrom(r.facts)); setRows(r.facts.planRows ?? []); setBy(r.by); }
      setStep("check");
    } catch (e) {
      setErr((e as Error).message || "Something went wrong reading the files."); setStep("pick");
    }
  }

  function create() {
    if (!vals.name?.trim()) { setErr("Give the project a name."); return; }
    setErr("");
    const fd = new FormData();
    fd.set("ai", "1");
    const table = rows.filter((r) => r.unit.trim()).map((r) => `• ${[r.unit, r.size, r.total && `total ${r.total}`, r.down && `down ${r.down}`, r.monthly && `${r.monthly} monthly`, r.quarterly && `${r.quarterly} quarterly`, r.possession && `${r.possession} on possession`].filter(Boolean).join(" · ")}`);
    for (const [k, v] of Object.entries(vals)) if (k !== "propertyTypes") fd.set(k, k === "description" && table.length ? `${v ?? ""}\n\nPayment plan by unit:\n${table.join("\n")}`.trim() : v ?? "");
    for (const t of (vals.propertyTypes ?? "").split(",").filter(Boolean)) fd.append("propertyTypes", t);
    for (const d of docs) put(fd, d.kind === "payment_plan" ? "planFiles" : d.kind === "brochure" && isPdf(d.file) ? "brochure" : "otherFiles", d);
    images.filter((p) => keep.has(p.id)).slice(0, 40).forEach((p, i) => fd.append("photos", p.blob instanceof File ? p.blob : new File([p.blob], `brochure-${i + 1}.jpg`, { type: "image/jpeg" })));
    start(async () => {
      const r = await saveProject(undefined, fd); // redirects to the new project when it works
      if (r?.error) setErr(r.error);
    });
  }

  const chosen = images.filter((p) => keep.has(p.id)).length;
  return (
    <div className="max-w-5xl space-y-5">
      {step !== "check" && (
        <div className="rounded-2xl border border-line bg-surface p-5">
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line p-8 text-center hover:bg-canvas/50">
            <Upload className="size-8 text-navy-700" />
            <span className="font-medium">Choose the brochure, payment plans and any pictures</span>
            <span className="text-xs text-muted">PDF, JPG or PNG · up to 8 files · big brochures (up to 300 MB) are fine: they upload in pieces</span>
            <input type="file" multiple accept=".pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} disabled={step === "reading"} />
          </label>
          {docs.length > 0 && (
            <ul className="mt-4 divide-y divide-line rounded-xl border border-line">
              {docs.map((d, i) => (
                <li key={`${d.file.name}-${i}`} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                  {isPdf(d.file) ? <FileText className="size-4 text-red-600" /> : <ImageIcon className="size-4 text-navy-700" />}
                  <span className="min-w-0 flex-1 truncate">{d.file.name} <span className="text-xs text-muted">· {(d.file.size / 1e6).toFixed(1)} MB</span></span>
                  <select value={d.kind} onChange={(e) => setDocs((x) => x.map((y, k) => (k === i ? { ...y, kind: e.target.value as Doc["kind"] } : y)))} className="input h-8 w-40 text-xs" aria-label="What is this file">
                    <option value="brochure">Brochure</option><option value="payment_plan">Payment plan</option><option value="other">Other document</option>
                  </select>
                  <button type="button" onClick={() => setDocs((x) => x.filter((_, k) => k !== i))} className="text-xs text-muted hover:text-red-600">Remove</button>
                </li>
              ))}
            </ul>
          )}
          <label className="mt-4 block text-sm"><span className="mb-1 block font-medium">Or paste the project&apos;s details <span className="font-normal text-muted">(WhatsApp message, website text, price list…)</span></span>
            <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={5} disabled={step === "reading"} className="input resize-y text-sm" placeholder={"e.g. Emaar Oceanfront, DHA Phase 8\n2 bed 1,450 sq ft — PKR 6.5 Cr\n25% down, 3 years quarterly, possession Dec 2028"} /></label>
          <div className="mt-4 flex items-center gap-3">
            <button type="button" onClick={read} disabled={(!docs.length && !pasted.trim()) || step === "reading"} className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50">
              {step === "reading" ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} {step === "reading" ? "Reading…" : "Read with AI"}
            </button>
            {step === "reading" && <span className="text-sm text-muted">{progress} (a big brochure can take a minute)</span>}
          </div>
          {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        </div>
      )}

      {step === "check" && (
        <>
          <p className="flex items-center gap-2 rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-900"><CheckCircle2 className="size-4" /> {by === "ai" ? "Read by AI." : by === "text" ? "Read from the files' text (AI is off) — check the details." : "Couldn't read details — fill them in."} Check and correct anything below, then create the project.</p>
          {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          <div className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="mb-3 font-semibold">Details</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {FIELDS.map(([k, label, t]) => (
                <label key={k} className={cn("block text-sm", t === "area" && "sm:col-span-2 lg:col-span-3")}>
                  <span className="mb-1 block font-medium">{label}</span>
                  {t === "area"
                    ? <textarea value={vals[k] ?? ""} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} rows={k === "description" ? 7 : 4} className="input resize-y" />
                    : <input value={vals[k] ?? ""} inputMode={t === "num" ? "decimal" : undefined} onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))} className="input" />}
                </label>
              ))}
              <label className="block text-sm"><span className="mb-1 block font-medium">Installments every</span>
                <select value={vals.planFrequency ?? ""} onChange={(e) => setVals((v) => ({ ...v, planFrequency: e.target.value }))} className="input"><option value="">—</option>{FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select></label>
              <label className="block text-sm"><span className="mb-1 block font-medium">Category</span>
                <select value={vals.kind ?? "residential"} onChange={(e) => setVals((v) => ({ ...v, kind: e.target.value }))} className="input"><option value="residential">Residential</option><option value="commercial">Commercial</option><option value="mixed">Mixed</option></select></label>
              <label className="block text-sm"><span className="mb-1 block font-medium">Stage</span>
                <select value={vals.status ?? "active"} onChange={(e) => setVals((v) => ({ ...v, status: e.target.value }))} className="input"><option value="upcoming">Upcoming</option><option value="active">Selling now</option><option value="completed">Completed</option></select></label>
            </div>
            <fieldset className="mt-3">
              <legend className="mb-1.5 text-sm font-medium">Property types</legend>
              <div className="flex flex-wrap gap-1.5">{PROJECT_PROPERTY_TYPES.map((t) => {
                const on = (vals.propertyTypes ?? "").split(",").includes(t);
                return <button key={t} type="button" onClick={() => setVals((v) => { const s = new Set((v.propertyTypes ?? "").split(",").filter(Boolean)); if (on) s.delete(t); else s.add(t); return { ...v, propertyTypes: [...s].join(",") }; })} className={cn("rounded-full border px-3 py-1 text-xs", on ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{t}</button>;
              })}</div>
            </fieldset>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h2 className="font-semibold">Payment plan by unit</h2>
              <span className="text-sm text-muted">{rows.length ? "Read from the plan. Correct anything; it goes into the project's description and summary." : "No plan table found. Add rows if you want them."}</span>
              <button type="button" onClick={() => setRows((r) => [...r, { unit: "", size: "", total: "", down: "", monthly: "", quarterly: "", possession: "" }])} className="ml-auto rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-canvas">+ Add row</button>
            </div>
            {rows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead><tr className="text-left text-xs text-muted">{["Unit", "Size", "Total", "Down payment", "Monthly", "Quarterly", "On possession", ""].map((h) => <th key={h} className="px-1 pb-1 font-medium">{h}</th>)}</tr></thead>
                  <tbody>{rows.map((r, i) => (
                    <tr key={i}>
                      {(["unit", "size", "total", "down", "monthly", "quarterly", "possession"] as const).map((k) => (
                        <td key={k} className="p-1"><input value={r[k]} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, [k]: e.target.value } : y)))} className="input h-8 text-xs" aria-label={k} /></td>
                      ))}
                      <td className="p-1"><button type="button" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="text-xs text-muted hover:text-red-600">Remove</button></td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h2 className="font-semibold">Pictures from the brochure</h2>
              <span className="text-sm text-muted">{chosen} of {images.length} ticked (up to 40) — the first ticked one is the cover</span>
              {images.length > 0 && <span className="ml-auto flex gap-2 text-xs"><button type="button" onClick={() => setKeep(new Set(images.slice(0, 40).map((p) => p.id)))} className="rounded-lg border border-line px-2.5 py-1 hover:bg-canvas">Tick all</button><button type="button" onClick={() => setKeep(new Set())} className="rounded-lg border border-line px-2.5 py-1 hover:bg-canvas">Untick all</button></span>}
            </div>
            {images.length === 0 ? <p className="text-sm text-muted">No pictures found in the files. You can add photos on the project page afterwards.</p> : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {images.map((p) => {
                  const on = keep.has(p.id);
                  return (
                    <button key={p.id} type="button" onClick={() => setKeep((k) => { const s = new Set(k); if (on) s.delete(p.id); else if (s.size < 40) s.add(p.id); return s; })}
                      className={cn("group relative overflow-hidden rounded-lg ring-2 transition", on ? "ring-navy-900" : "opacity-50 ring-transparent hover:opacity-80")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt="" className="aspect-[4/3] w-full bg-canvas object-cover" />
                      <span className={cn("absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full text-[11px] font-bold", on ? "bg-navy-900 text-white" : "bg-white/90 text-transparent")}>✓</span>
                      <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1.5 py-0.5 text-[10px] text-white">p.{p.page}{p.kind === "page" ? " · whole page" : ""}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={create} disabled={saving} className="inline-flex h-11 items-center gap-2 rounded-lg bg-navy-900 px-6 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-50">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} {saving ? "Creating…" : "Create project"}
            </button>
            <button type="button" onClick={() => { setStep("pick"); setImages([]); }} disabled={saving} className="h-11 rounded-lg border border-line px-4 text-sm hover:bg-canvas">Back to files</button>
            <span className="text-xs text-muted">The files are attached to the project (brochure, payment plans) and the summary is made from them.</span>
          </div>
        </>
      )}
    </div>
  );
}

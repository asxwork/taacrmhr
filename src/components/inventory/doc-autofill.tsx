"use client";

import { useRef, useState } from "react";
import { CheckCircle2, FileText, Loader2, Wand2 } from "lucide-react";
import { COMMON_AMENITIES, PROJECT_PROPERTY_TYPES } from "@/lib/inventory-shared";
import { readProjectDocs } from "@/app/(app)/inventory/project-actions";
import type { ProjectFacts } from "@/lib/project-summary";

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

// Words that tie a brochure's amenity to one of the quick ticks.
const AMENITY_KEYS: [string, RegExp][] = [
  ["Solar power", /solar/i], ["Fire safety", /fire/i],
  ["Swimming pool", /pool|swim/i], ["Gym", /gym|fitness/i], ["Kids play area", /kid|child|play/i], ["Mosque", /mosque|masjid/i],
  ["Park / green area", /park|green|garden|lawn/i], ["Gated & 24/7 security", /secur|gated|guard/i], ["Backup power", /back\s*up|generator|power/i],
  ["Lifts", /lift|elevator/i], ["Parking", /parking/i], ["Community centre", /community|club/i], ["Commercial area", /commercial|shop|mall/i],
  ["Jogging track", /jog|walking track/i], ["School nearby", /school/i], ["Hospital nearby", /hospital|clinic/i], ["CCTV", /cctv|camera/i], ["Water supply", /water/i],
  ["Rooftop / sky lounge", /rooftop|sky|terrace/i], ["Cinema", /cinema|theat/i], ["Spa & sauna", /spa\b|sauna|steam|jacuzzi/i], ["Food court / café", /food|caf[eé]|restaur|dining/i],
  ["Sports courts", /sport|court|tennis|squash|futsal|padel/i], ["Solar power", /solar/i], ["Fire safety", /fire/i], ["Reception & lobby", /reception|lobby|concierge/i],
  ["Wi-Fi / fibre internet", /wi-?fi|internet|fib(er|re)/i], ["Gas supply", /\bgas\b/i], ["Maintenance team", /maint/i], ["BBQ area", /bbq|barbe/i],
];

/**
 * New project: pick the brochure / payment plan first, press "Read the details" and the form below is filled from
 * them (only empty fields; what is typed stays). The files are uploaded with the project when it is saved.
 */
export function DocAutofill({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; filled?: string[] } | null>(null);

  const run = async () => {
    const form = box.current?.closest("form");
    if (!form) return;
    const picked = [...form.querySelectorAll<HTMLInputElement>('input[type=file][name="brochure"], input[type=file][name="planFiles"], input[type=file][name="otherFiles"]')].flatMap((i) => [...(i.files ?? [])]);
    if (!picked.length) return setMsg({ ok: false, text: "Choose the brochure or payment plan above first." });
    setBusy(true); setMsg(null);
    const fd = new FormData();
    for (const f of picked.slice(0, 4)) fd.append("file", f);
    const r = await readProjectDocs(fd).catch(() => ({ error: "Couldn't reach the server. Try again." }));
    setBusy(false);
    if ("error" in r) return setMsg({ ok: false, text: r.error });
    const filled = fill(form, r.facts);
    setMsg(filled.length
      ? { ok: true, text: `Filled ${filled.length} detail${filled.length === 1 ? "" : "s"} from the files${r.by === "ai" ? "" : " (from their text)"} — check them below.`, filled }
      : { ok: false, text: "Nothing new found in the files (or those fields are already filled)." });
  };

  return (
    <div ref={box} className="space-y-3">
      {children}
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-gradient-to-r from-gold-400/15 to-transparent p-3">
        <button type="button" onClick={run} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />} {busy ? "Reading the files…" : "Read the details from these files"}
        </button>
        <p className="min-w-0 flex-1 text-xs text-muted">Name, price, payment plan, delivery, floors, amenities and more are filled in for you. Only empty fields are filled.</p>
      </div>
      {msg && (
        <div className={msg.ok ? "rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900" : "rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"}>
          <p className="flex items-center gap-2 font-medium">{msg.ok ? <CheckCircle2 className="size-4" /> : <FileText className="size-4" />}{msg.text}</p>
          {msg.filled && <p className="mt-1.5 flex flex-wrap gap-1.5">{msg.filled.map((f) => <span key={f} className="rounded-full bg-white/80 px-2 py-0.5 text-xs">{f}</span>)}</p>}
        </div>
      )}
    </div>
  );
}

const crore = (n: number) => (n >= 1e7 ? `${+(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `${+(n / 1e5).toFixed(1)} lac` : String(n));

/** Puts the facts into the form's empty fields; returns the labels of what was filled. */
function fill(form: HTMLFormElement, f: ProjectFacts): string[] {
  const done: string[] = [];
  const mark = (el: Element) => { el.classList.add("ring-2", "ring-gold-400"); setTimeout(() => el.classList.remove("ring-2", "ring-gold-400"), 6000); };
  const set = (name: string, value: string | number | null | undefined, label: string, opts: { always?: boolean } = {}) => {
    if (value == null || value === "" || value === 0) return;
    const el = form.elements.namedItem(name) as Field | null;
    if (!el || !("value" in el)) return;
    if (el.value.trim() && !opts.always) return;
    if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === String(value))) return;
    el.value = String(value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    mark(el); done.push(label);
  };
  set("name", f.projectName, "Name");
  set("developer", f.developer, "Developer");
  set("location", f.location, "Area");
  set("city", f.city, "City", { always: (form.elements.namedItem("city") as HTMLInputElement | null)?.value === "Karachi" && !!f.city && f.city !== "Karachi" });
  if (["residential", "commercial", "mixed"].includes(f.kind) && f.kind !== "residential") set("kind", f.kind, "Category", { always: true });
  set("launchPrice", f.priceFrom ? crore(f.priceFrom) : "", "Launch price");
  set("priceTo", f.priceTo && f.priceTo !== f.priceFrom ? crore(f.priceTo) : "", "Price up to");
  set("planDownPct", f.downPaymentPct, "Down payment %");
  set("planInstallments", f.installments, "Installments");
  if (f.frequency) set("planFrequency", f.frequency, "Installments every", { always: true });
  set("planPossessionPct", f.possessionPct, "On handover %");
  set("possession", f.possession, "Delivery");
  set("launchDate", f.launchDate, "Launched");
  set("totalUnits", f.totalUnits, "Total units");
  set("buildings", f.buildings, "Towers");
  set("floors", f.floors, "Floors");
  set("landArea", f.landArea, "Land area");
  set("description", [f.overview, f.highlights?.length ? f.highlights.map((h) => `• ${h}`).join("\n") : ""].filter(Boolean).join("\n\n"), "Description");
  set("nearby", f.nearby?.join("\n"), "Nearby places");

  // Property types: tick the ones the files mention.
  const types = new Set((f.propertyTypes ?? []).map((t) => t.toLowerCase()));
  let typed = 0;
  for (const box of form.querySelectorAll<HTMLInputElement>('input[name="propertyTypes"]')) {
    if (!box.checked && types.has(box.value.toLowerCase()) && (PROJECT_PROPERTY_TYPES as readonly string[]).includes(box.value)) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); typed++; }
  }
  if (typed) done.push(`${typed} property type${typed === 1 ? "" : "s"}`);

  // Amenities: tick the matching quick ticks, the rest go in "More amenities".
  const extra: string[] = [];
  let ticked = 0;
  for (const a of f.amenities ?? []) {
    const key = AMENITY_KEYS.find(([, re]) => re.test(a))?.[0];
    const box = key && (COMMON_AMENITIES as readonly string[]).includes(key) ? form.querySelector<HTMLInputElement>(`input[name="amenity"][value="${CSS.escape(key)}"]`) : null;
    if (box) { if (!box.checked) { box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); ticked++; } }
    else extra.push(a);
  }
  if (ticked) done.push(`${ticked} amenit${ticked === 1 ? "y" : "ies"}`);
  const more = form.elements.namedItem("moreAmenities") as HTMLTextAreaElement | null;
  if (more && extra.length) {
    const have = new Set(more.value.split("\n").map((l) => l.trim().toLowerCase()).filter(Boolean));
    const add = extra.filter((a) => !have.has(a.toLowerCase()));
    if (add.length) { more.value = [more.value.trim(), ...add].filter(Boolean).join("\n"); more.dispatchEvent(new Event("input", { bubbles: true })); mark(more); done.push(`${add.length} more amenit${add.length === 1 ? "y" : "ies"}`); }
  }
  return done;
}

"use client";

import { useMemo, useState } from "react";
import { CalendarClock, Check, MapPin, NotebookPen, UserRound } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cn } from "@/lib/utils";
import { logVisit } from "./actions";

type Opt = { id: string; name: string; sub?: string | null; phone?: string | null };

const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Log a site visit, each person for themselves: client name (phone optional), remarks, address and your current
 * location. A colleague named in the remarks ("Nazia's client") is picked up by AMS and the visit is linked to them.
 */
export function VisitForm({ colleagues, projects }: { leads?: Opt[]; colleagues: Opt[]; projects: string[]; me?: string }) {
  const [remarks, setRemarks] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [due, setDue] = useState("");
  const [here, setHere] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [hereMsg, setHereMsg] = useState("");
  // Live preview of what AMS will detect in the remarks (the server decides the same way).
  const spotted = useMemo(() => {
    const t = ` ${remarks.toLowerCase().replace(/[^a-z\s]/g, " ")} `;
    const full = colleagues.filter((c) => c.name.length > 2 && t.includes(` ${c.name.toLowerCase()} `));
    if (full.length === 1) return full[0]!;
    const first = colleagues.filter((c) => { const f = c.name.split(/\s+/)[0]!.toLowerCase(); return f.length > 2 && t.includes(` ${f} `); });
    return first.length === 1 ? first[0]! : null;
  }, [remarks, colleagues]);

  const shareHere = () => {
    if (!navigator.geolocation) { setHereMsg("This browser can't share its location. Open AMS on your phone."); return; }
    setHereMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); setHereMsg(`Location shared (~${Math.round(p.coords.accuracy)} m).`); },
      () => setHereMsg("Location blocked — allow location for AMS and try again."), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  };
  const quick = (dayOffset: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(h, 0, 0, 0); setDue(local(d)); setWhen("later"); };

  const section = "rounded-2xl border border-line bg-surface p-4";
  const head = (icon: React.ReactNode, title: string, sub?: string) => (
    <div className="mb-3 flex items-center gap-2.5"><span className="flex size-8 items-center justify-center rounded-lg bg-navy-900/[0.06] text-navy-900">{icon}</span><div><p className="text-sm font-semibold">{title}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</div></div>
  );

  return (
    <ActionForm action={logVisit} className="space-y-4">
      <input type="hidden" name="for" value="simple" />
      <input type="hidden" name="when" value={when} />

      <div className={section}>
        {head(<UserRound className="size-4" />, "Client")}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">Client name *</span>
            <input name="clientName" required autoComplete="off" className="input" placeholder="e.g. Ahmed Siddiqui" /></label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">Phone <span className="font-normal text-muted">(optional)</span></span>
            <input name="clientPhone" inputMode="tel" autoComplete="off" className="input" placeholder="0300 1234567" /></label>
        </div>
        <label className="mt-2 inline-flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-sm"><input type="checkbox" name="isBroker" className="size-4 accent-navy-900" /> Broker / dealer <span className="text-xs text-muted">(not a direct buyer)</span></label>
        <p className="mt-2 text-xs text-muted">If the number is already a lead, the visit goes on that lead and updates it. No duplicate lead is made.</p>
      </div>

      <div className={section}>
        {head(<NotebookPen className="size-4" />, "Remarks", "Whose client, what happened, next step")}
        <textarea name="notes" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} className="input resize-y" placeholder="e.g. Nazia's client. Liked the 2-bed, wants the payment plan." />
        {spotted
          ? <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-sky-900"><Check className="size-3.5" /> {spotted.name}&apos;s client — the visit is linked to {spotted.name.split(" ")[0]} and they&apos;re told.</p>
          : <p className="mt-1.5 text-xs text-muted">Going for a colleague&apos;s client? Write their name in the remarks — AMS links the visit to them.</p>}
      </div>

      <div className={section}>
        {head(<MapPin className="size-4" />, "Where")}
        <input name="place" list="visit-projects" className="input mb-2" placeholder="Project or area, e.g. Emaar Oceanfront" />
        <datalist id="visit-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>
        <input name="meetPlace" className="input" placeholder="Address" />
      </div>

      <div className={section}>
        {head(<CalendarClock className="size-4" />, "When")}
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => setWhen("now")} className={cn("rounded-full border px-3 py-1.5", when === "now" ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>Done just now</button>
          {[["Today 4 pm", 0, 16], ["Tomorrow 12 pm", 1, 12], ["Tomorrow 4 pm", 1, 16]].map(([l, o, h]) => (
            <button key={l as string} type="button" onClick={() => quick(o as number, h as number)} className="rounded-full border border-line px-3 py-1.5 hover:bg-canvas">{l as string}</button>
          ))}
          <button type="button" onClick={() => setWhen("later")} className={cn("rounded-full border px-3 py-1.5", when === "later" ? "border-navy-900/50" : "border-line hover:bg-canvas")}>Plan for later…</button>
        </div>
        {when === "later" && <><input type="datetime-local" name="dueAt" required value={due} onChange={(e) => setDue(e.target.value)} className="input mt-3" /><p className="mt-1 text-xs text-muted">On the day, open Site visits on your phone and tap “Check in here” (your location is required).</p></>}
        {when === "now" && (
          <div className="mt-3 rounded-xl border border-line bg-canvas/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={shareHere} className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-white", here ? "bg-emerald-600" : "bg-navy-900")}><MapPin className="size-4" /> {here ? "Location shared ✓" : "Share my current location *"}</button>
              <span className="text-xs text-muted">{hereMsg || "Required for every site visit."}</span>
            </div>
            {here && <><input type="hidden" name="myLat" value={here.lat} /><input type="hidden" name="myLng" value={here.lng} /><input type="hidden" name="myAcc" value={here.acc} /></>}
          </div>
        )}
      </div>
      <SubmitButton className="w-full">Save visit</SubmitButton>
    </ActionForm>
  );
}

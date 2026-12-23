"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, Check, MapPin, NotebookPen, UserRound, Users, X } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cn } from "@/lib/utils";
import { logVisit } from "./actions";

type Opt = { id: string; name: string; sub?: string | null; phone?: string | null };
type Hit = { id: string; name: string; stage: string; owner: string };

const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * Log or plan a site visit. One client box: pick one of your leads, or type a new client's name and phone (both
 * required). A phone already in AMS puts the visit on that lead; a new number becomes a new lead with the visit on it.
 */
export function VisitForm({ leads, colleagues, projects, me }: { leads: Opt[]; colleagues: Opt[]; projects: string[]; me: string }) {
  const [picked, setPicked] = useState<Opt | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [open, setOpen] = useState(false);
  const [match, setMatch] = useState<Hit | null | "none">(null);
  const [colleague, setColleague] = useState(false);
  const [goer, setGoer] = useState(me);
  const [also, setAlso] = useState<string[]>([]);
  const [alsoQ, setAlsoQ] = useState("");
  const [when, setWhen] = useState<"now" | "later">("now");
  const [due, setDue] = useState("");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinMsg, setPinMsg] = useState("");
  const [here, setHere] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [hereMsg, setHereMsg] = useState("");
  const shareHere = () => {
    if (!navigator.geolocation) { setHereMsg("This browser can't share its location. Open AMS on your phone."); return; }
    setHereMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); setHereMsg(`Location shared (~${Math.round(p.coords.accuracy)} m).`); },
      () => setHereMsg("Location blocked — allow location for AMS and try again."), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  };
  const suggestions = useMemo(() => {
    const q = (name || phone).trim().toLowerCase();
    if (!q || picked) return [];
    const digits = q.replace(/\D/g, "");
    return leads.filter((l) => l.name.toLowerCase().includes(q) || (digits.length >= 3 && (l.sub ?? "").replace(/\D/g, "").includes(digits))).slice(0, 6);
  }, [name, phone, leads, picked]);

  // A typed phone: is it already a lead (anyone's)? Shown right away; saving puts the visit on that lead.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (picked) return;
    if (timer.current) clearTimeout(timer.current);
    if (phone.replace(/\D/g, "").length < 7) { setMatch(null); return; }
    timer.current = setTimeout(() => {
      void fetch(`/api/leads/dupe?phone=${encodeURIComponent(phone)}`).then((r) => r.json()).then((d: { lead: Hit | null }) => setMatch(d.lead ?? "none")).catch(() => {});
    }, 500);
  }, [phone, picked]);

  const usePhoneLocation = () => {
    if (!navigator.geolocation) { setPinMsg("This browser can't share its location — paste a Google Maps link instead."); return; }
    setPinMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPin({ lat: p.coords.latitude, lng: p.coords.longitude }); setPinMsg(`Pinned, accurate to ~${Math.round(p.coords.accuracy)} m.`); },
      () => setPinMsg("Location not allowed — paste a Google Maps link instead."), { enableHighAccuracy: true, timeout: 15000 });
  };
  const quick = (dayOffset: number, h: number) => { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(h, 0, 0, 0); setDue(local(d)); setWhen("later"); };

  const section = "rounded-2xl border border-line bg-surface p-4";
  const head = (icon: React.ReactNode, title: string, sub?: string) => (
    <div className="mb-3 flex items-center gap-2.5"><span className="flex size-8 items-center justify-center rounded-lg bg-navy-900/[0.06] text-navy-900">{icon}</span><div><p className="text-sm font-semibold">{title}</p>{sub && <p className="text-xs text-muted">{sub}</p>}</div></div>
  );

  return (
    <ActionForm action={logVisit} className="space-y-4">
      <input type="hidden" name="for" value={picked ? "lead" : colleague ? "colleague" : "client"} />
      <input type="hidden" name="when" value={when} />
      {picked && <input type="hidden" name="leadId" value={picked.id} />}

      <div className={section}>
        {head(<UserRound className="size-4" />, "Client", "Pick one of your leads, or type a new client")}
        {picked ? (
          <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5">
            <Check className="size-4 text-emerald-700" />
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{picked.name}</p><p className="truncate text-xs text-muted">{picked.sub}</p></div>
            <button type="button" onClick={() => setPicked(null)} className="rounded-md p-1 text-muted hover:bg-white hover:text-ink" aria-label="Change client"><X className="size-4" /></button>
          </div>
        ) : (
          <div className="relative grid gap-3 sm:grid-cols-2">
            {colleague && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:col-span-2">A colleague&apos;s client: you can leave name and phone empty — their agent is asked to fill them in.</p>}
            <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">Client name{colleague ? "" : " *"}</span>
              <input name="clientName" required={!colleague} value={name} onChange={(e) => { setName(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} autoComplete="off" className="input" placeholder="e.g. Ahmed Siddiqui" /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">Phone{colleague ? "" : " *"}</span>
              <input name="clientPhone" required={!colleague} value={phone} onChange={(e) => { setPhone(e.target.value); setOpen(true); }} inputMode="tel" autoComplete="off" className="input" placeholder="0300 1234567" /></label>
            {open && suggestions.length > 0 && (
              <ul className="absolute left-0 right-0 top-[4.4rem] z-20 overflow-hidden rounded-xl border border-line bg-surface shadow-lg sm:col-span-2">
                <li className="border-b border-line bg-canvas/60 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">Your leads</li>
                {suggestions.map((l) => (
                  <li key={l.id}><button type="button" onClick={() => { setPicked(l); setOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-canvas"><span className="font-medium">{l.name}</span><span className="truncate text-xs text-muted">{l.sub}</span></button></li>
                ))}
              </ul>
            )}
            {match && match !== "none" && <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-900 sm:col-span-2">Already in AMS: <b>{match.name}</b> ({match.stage}, {match.owner}). The visit goes on that lead.</p>}
            {match === "none" && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900 sm:col-span-2">New client — a lead is created for them with this visit.</p>}
            <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">E-mail <span className="font-normal text-muted">(optional)</span></span><input name="clientEmail" type="email" className="input" placeholder="client@email.com" /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">About the client <span className="font-normal text-muted">(optional)</span></span><input name="clientNote" className="input" placeholder="Budget, size, when they want to buy…" /></label>
          </div>
        )}
      </div>

      <div className={section}>
        {head(<Users className="size-4" />, "Who")}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">Who leads the visit</span>
            <select name="agentId" value={goer} onChange={(e) => { setGoer(e.target.value); setAlso((a) => a.filter((x) => x !== e.target.value)); }} className="input"><option value={me}>Me</option>{colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          {/* Whose client: from the number when it's already someone's lead, otherwise chosen here. */}
          {picked ? null : match && match !== "none" ? (
            <div><span className="mb-1 block text-xs font-medium text-ink/80">Whose client is it</span><p className="input flex items-center bg-canvas/60 text-sm">{match.owner}&apos;s client <span className="ml-1 text-xs text-muted">(from the number)</span></p></div>
          ) : (
            <label className="block"><span className="mb-1 block text-xs font-medium text-ink/80">Whose client is it</span>
              <select name="colleagueId" defaultValue="" onChange={(e) => setColleague(!!e.target.value)} className="input"><option value="">Mine</option>{colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}&apos;s client</option>)}</select></label>
          )}
        </div>
        {/* Going together: each colleague ticked here is asked to confirm they're on this visit. */}
        <div className="mt-3">
          <span className="mb-1 block text-xs font-medium text-ink/80">Also going <span className="font-normal text-muted">(optional — they&apos;re asked to confirm)</span></span>
          {also.map((id) => <input key={id} type="hidden" name="companionIds" value={id} />)}
          <div className="flex flex-wrap gap-1.5">
            {also.map((id) => { const c = colleagues.find((x) => x.id === id) ?? (id === me ? { id: me, name: "Me" } : null); return c ? <button key={id} type="button" onClick={() => setAlso((a) => a.filter((x) => x !== id))} className="inline-flex items-center gap-1 rounded-full bg-navy-900 px-3 py-1 text-xs font-medium text-white">{c.name} <X className="size-3" /></button> : null; })}
            <input value={alsoQ} onChange={(e) => setAlsoQ(e.target.value)} placeholder="Add a colleague…" className="input h-8 w-44 text-sm" />
          </div>
          {alsoQ.trim() && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {[...(goer !== me ? [{ id: me, name: "Me" }] : []), ...colleagues].filter((c) => c.id !== goer && !also.includes(c.id) && c.name.toLowerCase().includes(alsoQ.trim().toLowerCase())).slice(0, 8).map((c) => (
                <button key={c.id} type="button" onClick={() => { setAlso((a) => [...a, c.id]); setAlsoQ(""); }} className="rounded-full border border-line px-3 py-1 text-xs hover:bg-canvas">+ {c.name}</button>
              ))}
            </div>
          )}
        </div>
        <p className="mt-2 text-xs text-muted">Booking for another agent puts it in their site visits and tells them. Colleagues under “Also going” get a notification to confirm they&apos;re going together.</p>
      </div>

      <div className={section}>
        {head(<MapPin className="size-4" />, "Where", "Project and the meeting point shared with the client")}
        <input name="place" list="visit-projects" className="input mb-2" placeholder="Project or area, e.g. Emaar Oceanfront, DHA Phase 8" />
        <datalist id="visit-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>
        <input name="meetPlace" className="input mb-2" placeholder="Meeting point, e.g. DHA Phase 8 gate, near McDonald's" />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={usePhoneLocation} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><MapPin className="size-4 text-red-500" /> My current location</button>
          <input name="meetLink" className="input h-9 min-w-0 flex-1" placeholder="or paste a Google Maps link" />
        </div>
        {pin && <><input type="hidden" name="meetLat" value={pin.lat} /><input type="hidden" name="meetLng" value={pin.lng} /></>}
        {pinMsg && <p className="mt-1 text-xs text-muted">{pinMsg}</p>}
      </div>

      <div className={section}>
        {head(<CalendarClock className="size-4" />, "When")}
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" onClick={() => setWhen("now")} className={cn("rounded-full border px-3 py-1.5", when === "now" ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>Done just now</button>
          {[["Today 4 pm", 0, 16], ["Today 7 pm", 0, 19], ["Tomorrow 12 pm", 1, 12], ["Tomorrow 4 pm", 1, 16]].map(([l, o, h]) => (
            <button key={l as string} type="button" onClick={() => quick(o as number, h as number)} className={cn("rounded-full border px-3 py-1.5", when === "later" && due === (() => { const d = new Date(); d.setDate(d.getDate() + (o as number)); d.setHours(h as number, 0, 0, 0); return local(d); })() ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>{l as string}</button>
          ))}
          <button type="button" onClick={() => setWhen("later")} className={cn("rounded-full border px-3 py-1.5", when === "later" ? "border-navy-900/50" : "border-line hover:bg-canvas")}>Other time…</button>
        </div>
        {when === "later" && <input type="datetime-local" name="dueAt" required value={due} onChange={(e) => setDue(e.target.value)} className="input mt-3" />}
        {when === "later" && <p className="mt-1 text-xs text-muted">On the day, everyone on the visit opens Site visits on their phone and taps “Check in here” (their location is required).</p>}
        {when === "now" && (
          <div className="mt-3 rounded-xl border border-line bg-canvas/50 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={shareHere} className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium", here ? "bg-emerald-600 text-white" : "bg-navy-900 text-white")}><MapPin className="size-4" /> {here ? "Location shared ✓" : "Share my location *"}</button>
              <span className="text-xs text-muted">{hereMsg || "Required: everyone on a site visit checks in with their current location. Colleagues under “Also going” check in from their own phone."}</span>
            </div>
            {here && <><input type="hidden" name="myLat" value={here.lat} /><input type="hidden" name="myLng" value={here.lng} /><input type="hidden" name="myAcc" value={here.acc} /></>}
          </div>
        )}
      </div>

      <div className={section}>
        {head(<NotebookPen className="size-4" />, "Notes", "Optional")}
        <textarea name="notes" rows={3} className="input resize-y" placeholder="What the client liked, next step…" />
      </div>
      <SubmitButton className="w-full">Save visit</SubmitButton>
    </ActionForm>
  );
}

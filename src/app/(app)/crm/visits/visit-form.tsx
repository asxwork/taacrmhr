"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { cn } from "@/lib/utils";
import { logVisit } from "./actions";

type Opt = { id: string; name: string; sub?: string | null };
const FOR = [
  ["lead", "One of my leads", "A client you already have in AMS"],
  ["colleague", "For a colleague", "You went for someone else's client (e.g. covering for Saima)"],
  ["client", "Client not in AMS", "Walk-in, referral, or a client we don't have as a lead"],
] as const;

/** Log a site visit: for my lead, for a colleague's client, or for a client who isn't in AMS. */
export function VisitForm({ leads, colleagues, projects, me }: { leads: Opt[]; colleagues: Opt[]; projects: string[]; me: string }) {
  const [forWho, setFor] = useState<(typeof FOR)[number][0]>("lead");
  const [pin, setPin] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [pinMsg, setPinMsg] = useState("");
  const usePhoneLocation = () => {
    if (!navigator.geolocation) { setPinMsg("This browser can't share its location — paste a Google Maps link instead."); return; }
    setPinMsg("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (p) => { setPin({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }); setPinMsg(`Pinned, accurate to ~${Math.round(p.coords.accuracy)} m.`); },
      () => setPinMsg("Location not allowed — paste a Google Maps link instead."), { enableHighAccuracy: true, timeout: 15000 });
  };
  const [when, setWhen] = useState<"now" | "later">("now");
  const [q, setQ] = useState("");
  const shown = q.trim() ? leads.filter((l) => `${l.name} ${l.sub ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) : leads;
  return (
    <ActionForm action={logVisit} className="space-y-5">
      <input type="hidden" name="for" value={forWho} />
      <input type="hidden" name="when" value={when} />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Who is this visit for?</legend>
        <div className="grid gap-2">
          {FOR.map(([k, label, sub]) => (
            <button key={k} type="button" onClick={() => setFor(k)} aria-pressed={forWho === k}
              className={cn("rounded-xl border px-3 py-2.5 text-left", forWho === k ? "border-navy-900 bg-navy-900/[0.04] ring-1 ring-navy-900" : "border-line hover:bg-canvas")}>
              <span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted">{sub}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {forWho === "lead" && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Lead</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your leads by name or phone" className="input mb-2" />
          <select name="leadId" required className="input" size={Math.min(6, Math.max(3, shown.length))}>
            {shown.slice(0, 200).map((l) => <option key={l.id} value={l.id}>{l.name}{l.sub ? ` · ${l.sub}` : ""}</option>)}
          </select>
          {!leads.length && <span className="mt-1 block text-xs text-muted">You have no open leads — choose “Client not in AMS”.</span>}
        </label>
      )}

      {forWho === "colleague" && (
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Colleague you went for</span>
          <select name="colleagueId" required defaultValue="" className="input">
            <option value="" disabled>Choose…</option>
            {colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">They get a notification, and the visit shows for both of you.</span>
        </label>
      )}

      {forWho !== "lead" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block"><span className="mb-1 block text-sm font-medium">Client name{forWho === "colleague" && <span className="font-normal text-muted"> (optional)</span>}</span><input name="clientName" className="input" placeholder="e.g. Ahmed Siddiqui" /></label>
          <label className="block"><span className="mb-1 block text-sm font-medium">Client phone{forWho === "colleague" && <span className="font-normal text-muted"> (optional)</span>}</span><input name="clientPhone" inputMode="tel" className="input" placeholder="0300 1234567" /></label>
          <label className="block"><span className="mb-1 block text-sm font-medium">Email <span className="font-normal text-muted">(optional)</span></span><input name="clientEmail" type="email" className="input" placeholder="client@email.com" /></label>
          <label className="block sm:col-span-2"><span className="mb-1 block text-sm font-medium">About the client <span className="font-normal text-muted">(optional)</span></span><textarea name="clientNote" rows={2} className="input resize-y" placeholder="Budget, size, family, when they want to buy…" /></label>
          <p className="text-xs text-muted sm:col-span-2">If this phone is already a lead, the visit goes on that lead automatically.</p>
        </div>
      )}

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Who will do the visit?</span>
        <select name="agentId" defaultValue={me} className="input">
          <option value={me}>Me</option>
          {colleagues.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <span className="mt-1 block text-xs text-muted">Booking it for another agent puts it in their site visits and sends them a notification.</span>
      </label>

      <label className="block">
        <span className="mb-1 block text-sm font-medium">Project or location</span>
        <input name="place" list="visit-projects" className="input" placeholder="e.g. Emaar Oceanfront, DHA Phase 8" />
        <datalist id="visit-projects">{projects.map((p) => <option key={p} value={p} />)}</datalist>
      </label>

      <fieldset className="rounded-xl border border-line p-3">
        <legend className="px-1 text-sm font-medium">Meeting point <span className="font-normal text-muted">(shared with the client)</span></legend>
        <input name="meetPlace" className="input mb-2" placeholder="Address or landmark, e.g. DHA Phase 8 gate, near McDonald's" />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={usePhoneLocation} className="inline-flex h-9 items-center rounded-lg border border-line px-3 text-sm hover:bg-canvas">📍 Use my current location</button>
          <span className="text-xs text-muted">or</span>
          <input name="meetLink" className="input h-9 min-w-0 flex-1" placeholder="Paste a Google Maps link" />
        </div>
        {pin && <><input type="hidden" name="meetLat" value={pin.lat} /><input type="hidden" name="meetLng" value={pin.lng} /></>}
        {pinMsg && <p className="mt-1 text-xs text-muted">{pinMsg}</p>}
      </fieldset>

      <div>
        <span className="mb-1 block text-sm font-medium">When</span>
        <div className="flex rounded-lg border border-line bg-surface p-1 text-sm">
          {(["now", "later"] as const).map((w) => <button key={w} type="button" onClick={() => setWhen(w)} className={cn("flex-1 rounded-md px-3 py-1.5", when === w ? "bg-navy-900 text-white" : "text-muted hover:text-ink")}>{w === "now" ? "Done now" : "Plan for later"}</button>)}
        </div>
        {when === "later" && <input type="datetime-local" name="dueAt" required className="input mt-2" />}
        {when === "later" && <p className="mt-1 text-xs text-muted">On the day, open Site visits on your phone and tap “Check in here”.</p>}
      </div>

      <label className="block"><span className="mb-1 block text-sm font-medium">Notes <span className="font-normal text-muted">(optional)</span></span><textarea name="notes" rows={3} className="input resize-y" placeholder="What the client liked, next step…" /></label>
      <SubmitButton className="w-full">Save visit</SubmitButton>
    </ActionForm>
  );
}

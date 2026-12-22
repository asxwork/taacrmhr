"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, ExternalLink, GitMerge, Plus } from "lucide-react";
import { buttonClass } from "@/components/ui";

type Hit = { id: string; name: string; stage: string; owner: string; canOpen: boolean };

/**
 * New lead form: while the phone or e-mail is typed, checks whether it is already a lead and asks right away —
 * create anyway, or add this enquiry to the existing lead. Nothing typed is lost either way.
 * Reads the form's "phones" / "emails" lists (hidden JSON inputs kept up to date by the phone and e-mail boxes).
 */
export function DupeWatch({ except }: { except?: string }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [hit, setHit] = useState<Hit | null>(null);
  const [choice, setChoice] = useState<{ kind: "new" | "merge"; id: string } | null>(null);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const first = (name: string) => {
      const raw = (form.querySelector(`input[name="${name}"]`) as HTMLInputElement | null)?.value ?? "";
      try { return ((JSON.parse(raw || "[]") as { value?: string }[]).find((e) => e.value?.trim())?.value ?? "").trim(); } catch { return ""; }
    };
    const check = () => {
      const phone = first("phones"), email = first("emails");
      const sig = `${phone.replace(/\D/g, "")}|${email.toLowerCase()}`;
      if (phone.replace(/\D/g, "").length < 7 && !email.includes("@")) return;
      if (asked.current.has(sig)) return;
      void fetch(`/api/leads/dupe?phone=${encodeURIComponent(phone)}&email=${encodeURIComponent(email)}${except ? `&except=${except}` : ""}`)
        .then((r) => r.json()).then((d: { lead: Hit | null }) => {
          asked.current.add(sig);
          if (d.lead && choice?.id !== d.lead.id) setHit(d.lead);
        }).catch(() => {});
    };
    const onInput = () => { if (timer) clearTimeout(timer); timer = setTimeout(check, 700); };
    form.addEventListener("input", onInput);
    form.addEventListener("change", onInput);
    return () => { form.removeEventListener("input", onInput); form.removeEventListener("change", onInput); if (timer) clearTimeout(timer); };
  }, [except, choice]);

  return (
    <span ref={anchor} className="contents">
      {choice?.kind === "new" && <input type="hidden" name="confirm" value="on" />}
      {choice?.kind === "merge" && <input type="hidden" name="mergeInto" value={choice.id} />}
      {choice && (
        <p className="col-span-full flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {choice.kind === "new" ? <><Copy className="size-4" /> Saving as a new lead even though the number is already in AMS.</> : <><GitMerge className="size-4" /> On save, this enquiry is added to the existing lead instead of making a new one.</>}
          <button type="button" onClick={() => setChoice(null)} className="ml-auto text-xs font-medium underline">Change</button>
        </p>
      )}
      {hit && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && setHit(null)}>
          <div role="dialog" aria-modal="true" aria-label="This number is already a lead" className="w-full max-w-md rounded-2xl bg-surface p-5 shadow-2xl">
            <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Already in AMS</p>
            <h2 className="mt-1 font-display text-xl font-semibold">{hit.name}</h2>
            <p className="mt-1 text-sm text-muted">Stage <b className="text-ink">{hit.stage}</b> · owner <b className="text-ink">{hit.owner}</b></p>
            <p className="mt-3 text-sm">This phone or e-mail already belongs to this lead. What do you want to do? Everything you typed stays in the form.</p>
            <div className="mt-4 grid gap-2">
              <button type="button" onClick={() => { setChoice({ kind: "merge", id: hit.id }); setHit(null); }} className={buttonClass("primary", "justify-center")}><GitMerge className="size-4" /> Add to the existing lead</button>
              <button type="button" onClick={() => { setChoice({ kind: "new", id: hit.id }); setHit(null); }} className={buttonClass("secondary", "justify-center")}><Plus className="size-4" /> Create a new lead anyway</button>
              {hit.canOpen && <a href={`/crm/leads/${hit.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center justify-center gap-1.5 py-1.5 text-sm text-muted hover:text-ink"><ExternalLink className="size-4" /> Open the existing lead</a>}
            </div>
          </div>
        </div>
      )}
    </span>
  );
}

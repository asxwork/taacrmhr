"use client";

// Helpers that make the deal form quicker to fill (owner, Dec 2026): search a client instead of scrolling a list,
// pick a project and its developer, area and payment plan fill in, and see the commission worked out as you type.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, UserPlus, X } from "lucide-react";
import { fmtPKR, fmtPhone, parseAmount } from "@/lib/crm-shared";
import { autoDealTitle } from "@/lib/deal-title";

type Contact = { id: string; name: string; phone: string | null };

/** Client: type a name or number to find a saved contact, or add a new one in the same box. */
export function ClientPicker({ contacts, defaultId }: { contacts: Contact[]; defaultId?: string | null }) {
  const [id, setId] = useState(defaultId ?? "");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const picked = contacts.find((c) => c.id === id);
  const digits = q.replace(/\D/g, "");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return contacts.slice(0, 8);
    return contacts.filter((c) => c.name.toLowerCase().includes(s) || (digits.length >= 3 && (c.phone ?? "").replace(/\D/g, "").includes(digits))).slice(0, 8);
  }, [q, digits, contacts]);

  if (picked) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
        <input type="hidden" name="contactId" value={picked.id} />
        <span className="grid size-8 place-items-center rounded-full bg-emerald-600 text-xs font-semibold text-white">{picked.name.slice(0, 2).toUpperCase()}</span>
        <span className="min-w-0 flex-1"><b className="block truncate font-medium">{picked.name}</b><span className="text-xs text-muted">{picked.phone ? fmtPhone(picked.phone) : "No phone"}</span></span>
        <button type="button" onClick={() => { setId(""); setQ(""); }} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted hover:bg-white hover:text-ink"><X className="size-3.5" /> Change</button>
      </div>
    );
  }
  if (adding) {
    return (
      <div className="space-y-3 rounded-lg border border-line bg-canvas/40 p-3">
        <input type="hidden" name="contactId" value="" />
        <div className="flex items-center justify-between text-sm font-medium"><span className="inline-flex items-center gap-1.5"><UserPlus className="size-4 text-navy-700" /> New client</span>
          <button type="button" onClick={() => setAdding(false)} className="text-xs font-normal text-muted hover:text-ink">Search saved clients instead</button></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-[13px] font-medium text-ink/85">Name<input name="newContactName" required defaultValue={digits.length >= 3 ? "" : q} className="input mt-1" autoFocus /></label>
          <label className="block text-[13px] font-medium text-ink/85">Phone<input name="newContactPhone" inputMode="tel" defaultValue={digits.length >= 3 ? q : ""} placeholder="03xx xxxxxxx" className="input mt-1" /></label>
        </div>
      </div>
    );
  }
  return (
    <div className="relative">
      <input type="hidden" name="contactId" value="" />
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          placeholder="Type the client's name or phone…" className="input pl-9" aria-label="Find client" />
      </div>
      {open && (
        <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-surface py-1 text-sm shadow-lg">
          {list.map((c) => (
            <li key={c.id}><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setId(c.id); setOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-canvas">
              <span className="min-w-0 flex-1 truncate">{c.name}</span><span className="text-xs text-muted">{c.phone ? fmtPhone(c.phone) : ""}</span></button></li>
          ))}
          {!list.length && <li className="px-3 py-2 text-muted">No saved client matches “{q}”.</li>}
          <li className="border-t border-line"><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdding(true); setOpen(false); }} className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-navy-700 hover:bg-canvas">
            <UserPlus className="size-4" /> Add {q.trim() ? `“${q.trim()}”` : "a new client"}</button></li>
        </ul>
      )}
      <p className="mt-1.5 text-xs text-muted">Not saved yet? Pick “Add a new client” at the bottom of the list.</p>
    </div>
  );
}

/** Reads and writes fields of the form this sits in. */
function useForm() {
  const ref = useRef<HTMLSpanElement>(null);
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const next: Record<string, string> = {};
      for (const el of Array.from(form.elements) as HTMLInputElement[]) if (el.name && el.type !== "radio") next[el.name] = el.value;
      setVals((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    };
    read();
    form.addEventListener("input", read); form.addEventListener("change", read);
    return () => { form.removeEventListener("input", read); form.removeEventListener("change", read); };
  }, []);
  const set = (name: string, value: string) => {
    const el = ref.current?.closest("form")?.elements.namedItem(name) as HTMLInputElement | null;
    if (!el || el.value) return;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  return { ref, vals, set };
}

/** Under a money box: how the typed amount reads ("2.5 cr" → PKR 2.5 Cr · 25,000,000). */
export function MoneyHint({ name }: { name: string }) {
  const { ref, vals } = useForm();
  const raw = vals[name] ?? "";
  const n = parseAmount(raw);
  return (
    <span ref={ref} className={`mt-1 block text-xs ${raw && n == null ? "text-red-600" : "text-muted"}`}>
      {!raw ? "Type it as 2.5 cr, 80 lac or 25000000" : n == null ? "Not a number: try 2.5 cr or 80 lac" : <>= <b className="font-medium text-ink">{fmtPKR(n)}</b> · {n.toLocaleString("en-PK")}</>}
    </span>
  );
}

type Proj = { name: string; developer: string | null; location: string | null; downPct: number | null; installments: string | null; handoverPct: number | null };

/** Project box suggestions from Inventory; picking one fills developer, area and payment plan if they're empty. */
export function ProjectAutofill({ projects }: { projects: Proj[] }) {
  const { ref, vals, set } = useForm();
  const p = projects.find((x) => x.name.toLowerCase() === (vals.projectName ?? "").trim().toLowerCase());
  useEffect(() => {
    if (!p) return;
    if (p.developer) set("developer", p.developer);
    if (p.location) set("community", p.location);
    if (p.downPct != null) set("downPaymentPct", String(p.downPct));
    if (p.installments) set("installmentPlan", p.installments);
    if (p.handoverPct != null) set("handoverPct", String(p.handoverPct));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.name]);
  return (
    <span ref={ref} className="block">
      <datalist id="deal-projects">{projects.map((x) => <option key={x.name} value={x.name}>{x.developer ?? ""}</option>)}</datalist>
      {p && <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><Check className="size-3.5" /> From Inventory: developer, area and payment plan filled in where empty.</span>}
    </span>
  );
}

/** Commission worked out as you type: amount, agent's and company's share; company % fills itself as 100 − agent %. */
export function CommissionBreakdown() {
  const { ref, vals } = useForm();
  const value = parseAmount(vals.value ?? "");
  const pct = parseFloat(vals.commissionPct ?? "");
  const typed = parseAmount(vals.commissionAmount ?? "");
  const amount = typed ?? (value && Number.isFinite(pct) ? Math.round((value * pct) / 100) : null);
  const agent = parseFloat(vals.agentSharePct ?? "");
  const companyTyped = parseFloat(vals.companySharePct ?? "");
  const company = Number.isFinite(companyTyped) ? companyTyped : Number.isFinite(agent) ? 100 - agent : NaN;
  useEffect(() => {
    // Company share follows the agent's until someone types their own.
    const el = ref.current?.closest("form")?.elements.namedItem("companySharePct") as HTMLInputElement | null;
    if (!el || !Number.isFinite(agent) || agent < 0 || agent > 100) return;
    if (!el.value || el.dataset.auto === "1") { el.value = String(Math.round((100 - agent) * 100) / 100); el.dataset.auto = "1"; }
  }, [agent, ref]);
  const over = Number.isFinite(agent) && Number.isFinite(companyTyped) && Math.round(agent + companyTyped) !== 100;
  return (
    <span ref={ref} className="block rounded-lg bg-canvas/70 px-3 py-2.5 text-sm">
      {amount == null ? (
        <span className="text-muted">Type the deal value and commission % (or the amount) to see the split.</span>
      ) : (
        <span className="flex flex-wrap gap-x-5 gap-y-1">
          <span>Commission <b className="font-semibold">{fmtPKR(amount)}</b>{typed == null && value ? <span className="text-muted"> ({pct}% of {fmtPKR(value)})</span> : null}</span>
          {Number.isFinite(agent) && <span>Agent {agent}% = <b className="font-semibold">{fmtPKR(Math.round((amount * agent) / 100))}</b></span>}
          {Number.isFinite(company) && <span>Company {company}% = <b className="font-semibold">{fmtPKR(Math.round((amount * company) / 100))}</b></span>}
        </span>
      )}
      {over && <span className="mt-1 block text-xs text-amber-700">Agent and company shares add up to {agent + companyTyped}%, not 100%. Fine if other agents share the rest.</span>}
    </span>
  );
}

/** What the deal will be called if the title is left empty. */
export function AutoTitleHint() {
  const { ref, vals } = useForm();
  const t = autoDealTitle({ projectName: vals.projectName, unitNo: vals.unitNo, community: vals.community, client: vals.newContactName, dealType: vals.dealType });
  return <span ref={ref} className="mt-1 block text-xs text-muted">{vals.title ? "\u00a0" : t ? <>Left empty, it&apos;s saved as <b className="font-medium text-ink">{t}</b></> : "Left empty, it's made from the project, unit and client."}</span>;
}


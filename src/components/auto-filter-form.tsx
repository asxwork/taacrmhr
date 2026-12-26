"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { SlidersHorizontal } from "lucide-react";

/**
 * GET filter form that applies itself: dropdowns, dates and checkboxes apply at once, text after a short
 * pause in typing. No "Apply" button needed. Empty fields are left out of the URL.
 */
export function AutoFilterForm({ children, className }: { children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const form = useRef<HTMLFormElement>(null);
  // Phones: with 3+ dropdowns/dates, they fold behind one "Filters" button so the data shows first.
  const [many, setMany] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const f = form.current; if (!f) return;
    const fields = [...f.querySelectorAll<HTMLInputElement | HTMLSelectElement>("select, input[type=date], input[type=month], input[type=datetime-local]")];
    setMany(fields.length >= 3);
    setActive(fields.filter((x) => x.value && !(x instanceof HTMLSelectElement && x.selectedIndex === 0)).length);
  });

  function apply() {
    if (!form.current) return;
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(form.current)) if (typeof v === "string" && v !== "") p.append(k, v);
    startTransition(() => router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false }));
  }

  function onChange(e: React.FormEvent<HTMLFormElement>) {
    const el = e.target as HTMLInputElement;
    const typing = el.tagName === "INPUT" && ["text", "search", "tel", "email", ""].includes(el.type);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(apply, typing ? 400 : 0);
  }

  return (
    <form ref={form} data-folded={many && !open ? "" : undefined} className={`auto-filter ${className ?? ""}`} onChange={onChange} onSubmit={(e) => { e.preventDefault(); apply(); }} aria-busy={pending} data-pending={pending || undefined}>
      {many && (
        <button type="button" onClick={() => setOpen((o) => !o)} className="af-toggle hidden h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm font-medium max-sm:inline-flex" aria-expanded={open}>
          <SlidersHorizontal className="size-4" /> {open ? "Hide filters" : "Filters"}{active > 0 && <span className="rounded-full bg-navy-900 px-1.5 text-[11px] text-white">{active}</span>}
        </button>
      )}
      {children}
    </form>
  );
}

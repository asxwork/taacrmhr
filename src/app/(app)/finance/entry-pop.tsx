"use client";

// Pieces of the Finance "add entry" pop-up (Option C): the big amount with its words, and the save button that
// repeats the amount ("Save expense · Rs 45,000").
import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { rupeesInWords } from "@/lib/words";

const num = (v: string) => { const n = parseFloat(v.replace(/,/g, "")); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Follows the amount field, including when it's filled from a bill photo (which sets it from code). */
function useAmount(ref: React.RefObject<HTMLInputElement | HTMLButtonElement | null>) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const f = ref.current?.form;
    const read = () => { const el = f?.elements.namedItem("amount") as HTMLInputElement | null; setN(num(el?.value ?? "")); };
    read();
    f?.addEventListener("input", read); f?.addEventListener("change", read);
    const t = setInterval(read, 1000);
    return () => { f?.removeEventListener("input", read); f?.removeEventListener("change", read); clearInterval(t); };
  }, [ref]);
  return n;
}

export function BigAmount({ defaultValue }: { defaultValue?: number | string | null }) {
  const ref = useRef<HTMLInputElement>(null);
  const n = useAmount(ref);
  return (
    <div className="px-4 pb-2 pt-5 text-center sm:px-6">
      <label className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
        Amount (Rs)
        <input ref={ref} name="amount" required inputMode="decimal" autoFocus defaultValue={defaultValue ?? ""} placeholder="0" autoComplete="off"
          className="big-amount mt-1 block w-full bg-transparent text-center text-5xl font-bold tracking-tight tabular-nums text-ink outline-none placeholder:text-ink/20 sm:text-[56px]" />
      </label>
      <p className="mt-1 min-h-5 text-[13px] text-muted">{n ? rupeesInWords(n) : "Type the amount, or attach the bill and it's read for you"}</p>
    </div>
  );
}

export function SaveWithAmount({ label }: { label: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const n = useAmount(ref);
  const { pending } = useFormStatus();
  return (
    <button ref={ref} type="submit" disabled={pending} className="h-12 w-full rounded-xl bg-navy-900 px-4 text-[15px] font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
      {pending ? "Saving…" : `${label}${n ? ` · Rs ${Math.round(n).toLocaleString("en-PK")}` : ""}`}
    </button>
  );
}

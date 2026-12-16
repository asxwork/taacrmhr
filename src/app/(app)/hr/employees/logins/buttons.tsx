"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createHrProfile, ignoreLogin, linkLogin, unlinkLogin } from "./actions";
import { cn } from "@/lib/utils";

type R = { error?: string; message?: string; href?: string };
function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<R>) => start(async () => {
    const r = await fn();
    setMsg(r.error ? { ok: false, text: r.error } : r.message ? { ok: true, text: r.message } : null);
    if (r.href) router.push(r.href); else router.refresh();
  });
  return { pending, msg, run };
}
const btn = "inline-flex h-8 items-center rounded-lg px-2.5 text-xs font-medium transition disabled:opacity-50";
const Msg = ({ m }: { m: { ok: boolean; text: string } | null }) => m && <p className={cn("mt-1 text-xs", m.ok ? "text-emerald-700" : "text-red-600")}>{m.text}</p>;

/** Link this HR profile / login to the suggested match, or pick another from the list. */
export function LinkPicker({ side, id, suggested, options }: { side: "emp" | "user"; id: string; suggested?: { id: string; label: string; why: string }; options: { id: string; label: string }[] }) {
  const { pending, msg, run } = useAct();
  const [pick, setPick] = useState("");
  const link = (other: string) => run(() => (side === "emp" ? linkLogin(id, other) : linkLogin(other, id)));
  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        {suggested && <button disabled={pending} onClick={() => link(suggested.id)} className={cn(btn, "bg-navy-900 text-white hover:bg-navy-800")} title={`Likely the same person: ${suggested.why}`}>Link to {suggested.label}</button>}
        <select value={pick} onChange={(e) => setPick(e.target.value)} className="input h-8 w-48 text-xs" aria-label={side === "emp" ? "Pick a login" : "Pick an HR profile"}>
          <option value="">{suggested ? "or another…" : side === "emp" ? "Link to a login…" : "Link to an HR profile…"}</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        {pick && <button disabled={pending} onClick={() => link(pick)} className={cn(btn, "border border-line hover:bg-canvas")}>Link</button>}
      </div>
      <Msg m={msg} />
    </div>
  );
}

export function CreateHr({ userId }: { userId: string }) {
  const { pending, msg, run } = useAct();
  return <div><button disabled={pending} onClick={() => run(() => createHrProfile(userId))} className={cn(btn, "border border-line hover:bg-canvas")}>Make HR profile</button><Msg m={msg} /></div>;
}
export function Unlink({ employeeId }: { employeeId: string }) {
  const { pending, msg, run } = useAct();
  return <div><button disabled={pending} onClick={() => { if (confirm("Separate this login from this HR profile? Nothing is deleted.")) run(() => unlinkLogin(employeeId)); }} className={cn(btn, "border border-line text-red-600 hover:bg-red-50")}>Unlink</button><Msg m={msg} /></div>;
}
export function Hide({ userId, hide }: { userId: string; hide: boolean }) {
  const { pending, run } = useAct();
  return <button disabled={pending} onClick={() => run(() => ignoreLogin(userId, hide))} className={cn(btn, "text-muted hover:bg-canvas hover:text-ink")} title={hide ? "Shared or system login — not a person in HR" : "Show in the list again"}>{hide ? "Not a person" : "Show again"}</button>;
}

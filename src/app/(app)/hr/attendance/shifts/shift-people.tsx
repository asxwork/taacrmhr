"use client";

import { useState } from "react";
import { Search, UserPlus, Users } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { assignShift } from "./actions";

type P = { id: string; name: string; code: string; shift?: string | null };

/** Edit a shift → its people: tick to move some to another shift, or search and tick others to add them here. */
export function ShiftPeople({ shiftId, members, others, shifts }: { shiftId: string; members: P[]; others: P[]; shifts: { id: string; name: string }[] }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const shown = q.trim() ? others.filter((o) => `${o.name} ${o.code} ${o.shift ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) : others;
  return (
    <div className="space-y-5">
      <ActionForm action={assignShift} stayOpen review={false} className="rounded-2xl border border-line p-4">
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Users className="size-4" /> On this shift <span className="rounded-full bg-canvas px-2 text-xs text-muted">{members.length}</span>
          {members.length > 1 && <label className="ml-auto flex items-center gap-1.5 text-xs font-normal text-muted"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="accent-navy-900" /> Tick all</label>}</p>
        {members.length ? (
          <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {members.map((m) => (
              <li key={m.id}><label className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-canvas"><input type="checkbox" name="employeeIds" value={m.id} defaultChecked={all} key={String(all)} className="size-4 accent-navy-900" /><span className="flex-1">{m.name}</span><span className="text-xs text-muted">{m.code}</span></label></li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">Nobody is on this shift yet — add people below.</p>}
        {members.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            <select name="shiftId" required defaultValue="" className="input h-9 min-w-0 flex-1 text-sm" aria-label="Move ticked people to">
              <option value="" disabled>Move ticked people to…</option>
              {shifts.filter((s) => s.id !== shiftId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <SubmitButton variant="secondary" className="h-9">Move</SubmitButton>
          </div>
        )}
      </ActionForm>

      <ActionForm action={assignShift} stayOpen review={false} className="rounded-2xl border border-line p-4">
        <input type="hidden" name="shiftId" value={shiftId} />
        <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><UserPlus className="size-4" /> Add people to this shift</p>
        <div className="relative mb-2"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, code or their current shift…" className="input h-9 pl-9 text-sm" /></div>
        <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {shown.map((o) => (
            <li key={o.id}><label className="flex items-center gap-2.5 px-3 py-2 text-sm hover:bg-canvas"><input type="checkbox" name="employeeIds" value={o.id} className="size-4 accent-navy-900" /><span className="flex-1">{o.name} <span className="text-xs text-muted">{o.code}</span></span><span className="truncate text-xs text-muted">{o.shift ?? "Default shift"}</span></label></li>
          ))}
          {!shown.length && <li className="px-3 py-3 text-sm text-muted">No one found.</li>}
        </ul>
        <SubmitButton className="mt-3 h-9">Add ticked people</SubmitButton>
      </ActionForm>
    </div>
  );
}

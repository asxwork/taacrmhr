"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, Pencil, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { deleteCredential, revealCredential, saveCredential, unlockVault } from "@/app/(app)/hr/vault/actions";

type Cred = { id: string; title: string; username: string | null; url: string | null };

/** Work logins on a profile: masked until revealed (after re-entering your AMS password); copy, edit, delete. */
export function VaultList({ employeeId, items, canAdd, canEdit, canDelete, log, ready }: {
  employeeId: string; items: Cred[]; canAdd: boolean; canEdit: boolean; canDelete: boolean; ready: boolean;
  log: { id: string; text: string }[];
}) {
  const [shown, setShown] = useState<Record<string, { secret: string; notes: string | null }>>({});
  const [ask, setAsk] = useState<{ id: string; why: "view" | "copy" } | null>(null);
  const [pw, setPw] = useState(""), [err, setErr] = useState(""), [copied, setCopied] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const get = (id: string, why: "view" | "copy") => start(async () => {
    setErr("");
    const r = await revealCredential(id, why);
    if (r.locked) { setAsk({ id, why }); return; }
    if (r.error || r.secret == null) { setErr(r.error ?? "Couldn't open it."); return; }
    if (why === "copy") { await navigator.clipboard?.writeText(r.secret); setCopied(id); setTimeout(() => setCopied(""), 1500); }
    else setShown((s) => ({ ...s, [id]: { secret: r.secret!, notes: r.notes ?? null } }));
  });
  const doUnlock = () => start(async () => {
    const r = await unlockVault(pw);
    if (r.error) { setErr(r.error); return; }
    setPw(""); const a = ask; setAsk(null); if (a) get(a.id, a.why);
  });
  const form = (c?: Cred) => (
    <ActionForm action={saveCredential} onSuccess={() => setEditing(null)} className="grid grid-cols-1 gap-2 rounded-lg bg-canvas p-3 sm:grid-cols-2">
      <input type="hidden" name="employeeId" value={employeeId} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <input name="title" required defaultValue={c?.title} placeholder="What it's for (e.g. Zameen agent login)" className="input" aria-label="Name" />
      <input name="username" defaultValue={c?.username ?? ""} placeholder="Username / email" className="input" aria-label="Username" autoComplete="off" />
      <input name="secret" type="password" required={!c} placeholder={c ? "New password (empty = keep)" : "Password"} className="input" aria-label="Password" autoComplete="new-password" />
      <input name="url" defaultValue={c?.url ?? ""} placeholder="Website / app (optional)" className="input" aria-label="Website" />
      <textarea name="notes" rows={2} placeholder="Notes (encrypted too): PIN, recovery codes…" className="input sm:col-span-2" aria-label="Notes" />
      <div className="flex gap-2 sm:col-span-2"><SubmitButton pendingText="Saving…">{c ? "Save" : "Add login"}</SubmitButton>{c && <button type="button" onClick={() => setEditing(null)} className="text-sm text-muted">Cancel</button>}</div>
    </ActionForm>
  );
  return (
    <div className="space-y-4">
      {!ready && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">The vault key (VAULT_KEY) isn&apos;t set on the server, so logins can&apos;t be stored yet.</p>}
      <p className="flex items-center gap-2 text-xs text-muted"><Lock className="size-3.5" /> Encrypted. Passwords show only after you re-enter your AMS password; every reveal, copy and change is recorded below.</p>
      {items.length === 0 && <p className="text-sm text-muted">No work logins saved yet.</p>}
      <ul className="divide-y divide-line rounded-xl border border-line">
        {items.map((c) => editing === c.id ? <li key={c.id} className="p-3">{form(c)}</li> : (
          <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="flex size-9 items-center justify-center rounded-lg bg-canvas text-navy-900"><KeyRound className="size-4" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{c.title}</span>
              <span className="block truncate text-xs text-muted">{[c.username, c.url].filter(Boolean).join(" · ") || "—"}</span>
              {shown[c.id] && <span className="mt-1 block font-mono text-sm">{shown[c.id]!.secret}{shown[c.id]!.notes && <span className="mt-0.5 block whitespace-pre-line font-sans text-xs text-muted">{shown[c.id]!.notes}</span>}</span>}
            </span>
            {!shown[c.id] && <span className="font-mono text-sm tracking-widest text-muted">••••••••</span>}
            <button type="button" disabled={pending} onClick={() => (shown[c.id] ? setShown((s) => { const n = { ...s }; delete n[c.id]; return n; }) : get(c.id, "view"))} className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-2 text-xs hover:bg-canvas">{shown[c.id] ? <><EyeOff className="size-3.5" /> Hide</> : <><Eye className="size-3.5" /> Reveal</>}</button>
            <button type="button" disabled={pending} onClick={() => get(c.id, "copy")} className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-2 text-xs hover:bg-canvas">{copied === c.id ? <><Check className="size-3.5 text-emerald-600" /> Copied</> : <><Copy className="size-3.5" /> Copy</>}</button>
            {canEdit && <button type="button" onClick={() => setEditing(c.id)} className="rounded-md p-1.5 text-muted hover:bg-canvas" aria-label="Edit"><Pencil className="size-3.5" /></button>}
            {canDelete && <form action={deleteCredential} onSubmit={(e) => { if (!confirm(`Delete “${c.title}”?`)) e.preventDefault(); }}><input type="hidden" name="id" value={c.id} /><button className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-600" aria-label="Delete"><Trash2 className="size-3.5" /></button></form>}
          </li>
        ))}
      </ul>
      {ask && (
        <div className="rounded-xl border border-navy-900/20 bg-surface p-4 shadow-sm">
          <p className="mb-2 text-sm font-medium">Enter your AMS password to open the vault (stays open 10 minutes)</p>
          <form onSubmit={(e) => { e.preventDefault(); doUnlock(); }} className="flex gap-2">
            <input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} className="input" aria-label="Your password" autoComplete="current-password" />
            <button disabled={pending || !pw} className="h-10 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white disabled:opacity-50">Unlock</button>
            <button type="button" onClick={() => setAsk(null)} className="text-sm text-muted">Cancel</button>
          </form>
        </div>
      )}
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {canAdd && ready && (editing === "new" ? form() : <button type="button" onClick={() => setEditing("new")} className="text-sm font-medium text-navy-900 hover:underline">+ Add a work login</button>)}
      {log.length > 0 && (
        <details className="text-xs text-muted"><summary className="cursor-pointer">Access log ({log.length})</summary><ul className="mt-2 space-y-1">{log.map((l) => <li key={l.id}>{l.text}</li>)}</ul></details>
      )}
    </div>
  );
}

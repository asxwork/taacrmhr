"use client";

import { useActionState, useState } from "react";
import { Bookmark, Loader2 } from "lucide-react";
import { importOwners, makeBookmark } from "./actions";
import { SubmitButton } from "@/components/action-form";

/** Step 1: make the bookmark (shown once), to drag to the bookmarks bar. */
export function BookmarkMaker({ hasKey }: { hasKey: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (link) return (
    <div className="space-y-3">
      <p className="text-sm">Drag this button to your browser&apos;s <b>bookmarks bar</b> (press Ctrl+Shift+B to show it):</p>
      <a ref={(el) => { if (el) el.setAttribute("href", link); }} onClick={(e) => { e.preventDefault(); alert("Drag this button to your bookmarks bar, then click it on your Zameen agency page."); }} className="inline-flex cursor-grab items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white shadow active:cursor-grabbing"><Bookmark className="size-4" /> Send to AMS</a>
      <p className="text-xs text-muted">On a phone? Do this once on a computer. The bookmark holds a private key — don&apos;t share it. Making a new one stops the old one.</p>
    </div>
  );
  return (
    <div className="space-y-2">
      <button type="button" disabled={busy} onClick={async () => { setBusy(true); const r = await makeBookmark(); setBusy(false); if (r.link) setLink(r.link); else setErr(r.error ?? "Couldn't make it."); }} className="inline-flex h-10 items-center gap-2 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-50">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Bookmark className="size-4" />} {hasKey ? "Make a new bookmark" : "Make the “Send to AMS” bookmark"}
      </button>
      {hasKey && <p className="text-xs text-muted">A bookmark already exists. Make a new one only if it was lost (the old one stops working).</p>}
      {err && <p className="text-sm text-red-700">{err}</p>}
    </div>
  );
}

/** Step 3: the sheet of who really owns each listing. */
export function OwnersForm({ saved = "" }: { saved?: string }) {
  const [state, action] = useActionState(importOwners, undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-muted">Google Sheet link (shared: anyone with the link)<input name="sheet" defaultValue={saved} placeholder="https://docs.google.com/spreadsheets/d/…" className="input mt-1" /></label>
        <label className="text-xs text-muted">…or upload it (.xlsx / .csv)<input type="file" name="file" accept=".xlsx,.csv" className="input mt-1 py-1.5" /></label>
      </div>
      <details className="text-xs text-muted"><summary className="cursor-pointer">Columns named differently? / paste instead</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input name="idCol" placeholder="Listing column (e.g. zameen link)" className="input h-9" />
          <input name="agentCol" placeholder="Agent column (e.g. added by)" className="input h-9" />
          <textarea name="text" rows={4} placeholder="Or paste the table here (first line = headings)" className="input h-auto py-2 sm:col-span-2" />
        </div>
      </details>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="remember" defaultChecked className="accent-navy-900" /> Keep using this Google Sheet: apply it again after every sync and every morning</label>
      {saved && <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="forget" className="accent-navy-900" /> Stop using the saved sheet</label>}
      <SubmitButton pendingText="Matching…">Give listings to their agents</SubmitButton>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.ok && (
        <div role="status" className="space-y-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <p>{state.message}</p>
          {!!state.report?.length && <ul className="grid gap-x-6 sm:grid-cols-2">{state.report.map((r) => <li key={r.agent} className="flex justify-between"><span>{r.agent}</span><b>{r.n}</b></li>)}</ul>}
          {!!state.missing?.length && <p className="text-xs text-amber-800">Not matched: {state.missing.join(", ")}</p>}
        </div>
      )}
    </form>
  );
}

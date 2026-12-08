"use client";

import { useState } from "react";
import { Bookmark } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { saveReport } from "@/app/(app)/reports/hr/actions";

/** Save this report (with its filters, and a custom report's columns) to the HR report library. */
export function SaveReportForm({ base, columns, id, name, shared, query }: { base: string; columns?: string; id?: string; name?: string; shared?: boolean; query: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 w-full items-center justify-center gap-2 rounded-md border border-line text-sm font-medium hover:bg-canvas">
        <Bookmark className="size-4" /> {id ? "Update saved report" : "Save this report"}
      </button>
    );
  }
  return (
    <ActionForm action={saveReport} onSuccess={() => setOpen(false)} className="space-y-2 rounded-lg bg-canvas p-3">
      <input type="hidden" name="base" value={base} />
      <input type="hidden" name="query" value={query} />
      {columns && <input type="hidden" name="columns" value={columns} />}
      {id && <input type="hidden" name="id" value={id} />}
      <input name="name" required defaultValue={name} placeholder="Report name, e.g. Lahore joiners" className="input h-9 w-full" autoFocus />
      <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" name="shared" defaultChecked={shared} /> Share with everyone who can open HR reports</label>
      <p className="text-xs text-muted">Saves the filters you have on now{columns ? " and your chosen columns" : ""}.</p>
      <div className="flex gap-2">
        <SubmitButton className="h-9 flex-1">Save</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-md px-3 text-sm text-muted hover:text-ink">Cancel</button>
      </div>
    </ActionForm>
  );
}

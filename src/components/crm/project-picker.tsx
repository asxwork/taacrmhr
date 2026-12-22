"use client";

import { useState } from "react";

/** Project on a lead: pick one from the Inventory list, or choose "Other" and type a name that isn't in the list. */
export function ProjectPicker({ projects, projectId, projectName }: { projects: { id: string; name: string }[]; projectId?: string | null; projectName?: string | null }) {
  const [value, setValue] = useState(projectId ?? (projectName ? "__other" : ""));
  const [add, setAdd] = useState(true);
  return (
    <div className="space-y-2">
      <select name="projectId" value={value} onChange={(e) => setValue(e.target.value)} className="input" aria-label="Project">
        <option value="">—</option>
        {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        <option value="__other">Other (type the name)…</option>
      </select>
      {value === "__other" && (
        <div className="space-y-2 rounded-lg border border-line p-2.5">
          <input name="projectName" defaultValue={projectName ?? ""} required maxLength={190} placeholder="Project name, e.g. Askari VI" className="input" autoFocus aria-label="Project name" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="addProject" checked={add} onChange={(e) => setAdd(e.target.checked)} className="accent-navy-900" /> Add it to Inventory → Projects</label>
          {add && <div className="grid gap-2 sm:grid-cols-2">
            <input name="newProjectDeveloper" maxLength={120} placeholder="Developer (optional)" className="input" aria-label="Developer" />
            <input name="newProjectArea" maxLength={80} placeholder="Area, e.g. DHA Phase 8 (optional)" className="input" aria-label="Area" />
          </div>}
          {add && <p className="text-xs text-muted">The project manager is told, to add photos, prices and the payment plan.</p>}
        </div>
      )}
    </div>
  );
}

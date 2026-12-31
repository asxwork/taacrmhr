import { disabledFeatures } from "@/lib/features";
import { LeakWatch } from "@/components/leak/leak-watch";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { memo } from "@/lib/memo";
import { can, requirePermission, scopeFor } from "@/lib/permissions";
import { assignableUsers, usersInScope } from "@/lib/crm";
import { filtersFrom, loadLeadList } from "@/lib/lead-list";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Drawer, Field } from "@/components/ui";
import { LeadsWorkspace } from "@/components/crm/leads-workspace";
import { cleanColumns, DEFAULT_LEAD_COLUMNS } from "@/lib/lead-columns";
import type { FilterPreset } from "@/components/crm/lead-filter-bar";
import { hrefWith } from "@/components/crm/bits";
import { describe, parseConfig } from "@/lib/automations";
import { importLeads, importLeadsFull } from "./actions";

export const metadata = { title: "Leads" };

type SP = Record<string, string | undefined>;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("crm.leads");
  const sp = await searchParams;
  if (sp.new) redirect("/crm/leads/new");
  const view = sp.view === "board" ? "board" : "list";
  const page = Math.max(1, Number(sp.page) || 1);
  // The view a Super Admin pinned for everyone applies when Leads is opened with no filter ("all=1" = really all leads).
  const pinnedRaw = (await db.setting.findUnique({ where: { key: "leads.pinnedView" } }))?.value;
  const pinned = pinnedRaw ? (JSON.parse(pinnedRaw) as { name: string; query: string }) : null;
  const noFilter = !Object.keys(filtersFrom(sp)).length;
  const filters = pinned && noFilter ? filtersFrom(Object.fromEntries(new URLSearchParams(pinned.query))) : filtersFrom(sp);

  const [statuses, sources, projects, typedProjects, owners, assignees, saved, automations, initial, branches, colRows, offFeatures] = await Promise.all([
    db.leadStatus.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    db.leadSource.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    db.project.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    // Typed project names across all leads: a full scan, so kept for 5 minutes.
    memo("leadProjectNames", 300_000, () => db.lead.groupBy({ by: ["projectName"], where: { projectName: { not: null } } })),
    usersInScope(user, "crm.leads", "view"),
    assignableUsers(user, "crm.leads"),
    db.savedFilter.findMany({ where: { module: "crm.leads", OR: [{ userId: user.id }, { shared: true }] }, orderBy: [{ folder: "asc" }, { name: "asc" }] }),
    // Reshuffle / bulk automations: Super Admin only (owner, Dec 2026).
    user.isSuperAdmin ? db.automation.findMany({ where: { active: true, entity: "lead" }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    loadLeadList(user, filters, view, page, Number(sp.size) || undefined),
    db.branch.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.setting.findMany({ where: { key: { in: [`leadcols:user:${user.id}`, "leadcols:default"] } } }),
    disabledFeatures(),
  ]);
  const newStage = statuses.find((x) => x.systemKey === "new");
  const leakOn = !offFeatures.has("leak-guard") && !user.isSuperAdmin;
  if (leakOn && initial.rows.length) void (await import("@/lib/leak-guard")).recordLeak(user, "list", null, `${initial.rows.length} leads, page ${page}`);
  const manageShared = user.isSuperAdmin || can(user, "settings.company", "edit");
  // Grouped in the filter menu by section; saved filters by their folder (team ones are shared by managers).
  // Same list and order as the team's Bitrix filters: quick ones, projects, sources, reports, reshuffle.
  const projectNames = [...new Set([...projects.map((x) => x.name), ...typedProjects.map((x) => x.projectName!).filter(Boolean)].map((n) => n.trim()))].sort((a, b) => a.localeCompare(b));
  const presets: FilterPreset[] = [
    { name: "All leads", query: pinned ? "all=1" : "", section: "Quick" },
    ...(pinned ? [{ name: `${pinned.name} (standard)`, query: pinned.query, section: "Quick" }] : []),
    { name: "Reshuffle", query: "group=open&activity=none", section: "Quick" },
    { name: "My leads", query: "owner=me", section: "Quick" },
    { name: "Yesterday leads", query: "modified=yesterday", section: "Quick" },
    { name: "Yesterday created date", query: "created=yesterday", section: "Quick" },
    { name: "Leads in progress", query: "group=open", section: "Quick" },
    { name: "Not contacted 7+ days", query: "stale=7", section: "Quick" },
    ...projectNames.map((n) => ({ name: n, query: `pname=${encodeURIComponent(n)}`, section: "Projects" })),
    ...sources.map((x) => ({ name: x.name, query: `source=${x.id}`, section: "Sources" })),
    ...(newStage ? [{ name: "New Request report", query: `stage=${newStage.id}`, section: "Reports" }] : []),
    ...branches.map((b) => ({ name: `${b.name} lead report`, query: `branch=${b.id}&group=open`, section: "Reports" })),
    { name: "Agent lead report", query: "", href: "/reports/agents", section: "Reports" },
    ...branches.map((b) => ({ name: `${b.name} all leads`, query: `branch=${b.id}`, section: "Reports" })),
    { name: "Reshuffled", query: "reshuffled=1", section: "Reshuffle" },
    { name: "Reshuffle check", query: "activity=none&reshuffled=1", section: "Reshuffle" },
    { name: "Today's leads", query: "created=today", section: "More" },
    { name: "Overdue activities", query: "activity=overdue", section: "More" },
    { name: "Completed (converted)", query: "group=converted", section: "More" },
    { name: "Not interested / not valid", query: "group=junk", section: "More" },
    ...saved.map((x) => ({ id: x.id, name: x.name, query: x.query, section: x.folder || (x.shared ? "Team filters" : "My filters"), shared: x.shared, canDelete: x.userId === user.id || (x.shared && manageShared) })),
  ];

  // Active automations, described in plain words for the run confirmation.
  const automationOptions = automations.map((a) => {
    const c = parseConfig(a.config);
    return {
      id: a.id, name: a.name, assign: c.assign, userIds: c.userIds, deletes: c.deleteHistory || c.deleteOpen,
      steps: describe(c, { stage: statuses.find((st) => st.id === c.stageId)?.name, users: assignees.filter((u) => c.userIds.includes(u.id)).map((u) => u.name) }),
    };
  });
  const canCreate = can(user, "crm.leads", "create");
  const canAssign = assignees.length > 1;
  const closeHref = hrefWith("/crm/leads", { ...filters, view: sp.view, page: sp.page }, {});

  // Columns this person chose (gear button), else the company default, else the standard set.
  const colRaw = colRows.find((r) => r.key === `leadcols:user:${user.id}`)?.value ?? colRows.find((r) => r.key === "leadcols:default")?.value;
  const columns = colRaw ? cleanColumns(JSON.parse(colRaw)) : DEFAULT_LEAD_COLUMNS;
  return (
    <>
      {leakOn && <LeakWatch where="Leads list" />}
      <LeadsWorkspace
        key={JSON.stringify({ filters, view, page })}
        initial={initial}
        initialFilters={filters}
        initialView={view}
        initialColumns={columns}
        extraColumns={(await (await import("@/lib/lead-fields")).leadFields()).filter((f) => f.showInList && (user.isSuperAdmin || !f.view.length || f.view.some((r) => user.roleIds?.includes(r)))).map((f) => ({ key: `cf_${f.id}`, label: f.label }))}
        presets={presets}
        pinnedView={pinned}
        filterOptions={{ stages: statuses.map((s) => ({ id: s.id, name: s.name })), sources, projects, owners, branches, canShare: manageShared,
          csrAgents: (await (await import("@/lib/lead-pick-lists")).leadPickLists()).csrAgents,
          customFields: (await (await import("@/lib/lead-fields")).leadFields()).filter((f) => user.isSuperAdmin || !f.view.length || f.view.some((r) => user.roleIds?.includes(r))).map((f) => ({ id: f.id, label: f.label, kind: f.kind, opts: f.opts })) }}
        stages={statuses.map((s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind, systemKey: s.systemKey }))}
        assignees={assignees.map((u) => ({ id: u.id, name: u.name }))}
        automations={automationOptions}
        perms={{
          canCreate,
          canEdit: can(user, "crm.leads", "edit"),
          canDelete: can(user, "crm.leads", "delete"),
          canExport: can(user, "crm.leads", "export"),
          canAssign,
          canAddActivity: can(user, "crm.activities", "create"),
          canBulk: can(user, "crm.leads", "bulk"),
          canImport: canCreate && can(user, "crm.leads", "import"),
          canTrash: can(user, "crm.leads", "delete") && !offFeatures.has("crm-trash"),
          canMerge: can(user, "crm.merge"), canConfigure: can(user, "settings.company"), canRoles: can(user, "settings.roles"),
          isSuperAdmin: user.isSuperAdmin,
        }}
      />

      {sp.import && canCreate && can(user, "crm.leads", "import") && (
        <Drawer title="Import leads" closeHref={closeHref}>
          <ActionForm action={importLeads} className="space-y-4">
            <p className="text-sm text-muted">
              Upload an <b className="font-medium text-ink">Excel (.xlsx)</b> or <b className="font-medium text-ink">CSV</b> file, up to 50,000 rows. First row = headers. Recognised columns:{" "}
              <span className="text-ink">name (or first + last name), phone, phone 2, email, source, campaign, interest, property type, location, budget, notes</span>.
              Every row with a name, phone or email comes in; afterwards you see how many were imported and which rows were skipped.
            </p>
            <Field label="File">
              <input name="file" type="file" accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white" />
            </Field>
            <Field label="Source (when the file has none)">
              <select name="sourceId" className="input" defaultValue="">
                <option value="">—</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            {canAssign && (
              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-1.5 text-xs font-medium text-ink/80">Assign to</legend>
                <select name="assign" className="input" defaultValue={user.id}>
                  {assignees.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  <option value="rr">Round-robin across selected people ↓</option>
                </select>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-line p-2.5">
                  {assignees.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="rr" value={u.id} className="accent-navy-900" /> {u.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="skipDuplicates" defaultChecked className="accent-navy-900" /> Skip rows whose phone already exists
            </label>
            <SubmitButton pendingText="Importing…">Import</SubmitButton>
          </ActionForm>

          {(user.isSuperAdmin || scopeFor(user, "crm.leads", "edit") === "all") && (
            <ActionForm action={importLeadsFull} className="mt-8 space-y-4 border-t border-line pt-6">
              <div>
                <h3 className="font-medium">Restore from Excel (with activities)</h3>
                <p className="mt-1 text-sm text-muted">
                  Upload a file from <b className="font-medium text-ink">Export → Excel with activities</b>, edited or not. Leads whose ID already exists are updated,
                  new IDs are created with the same number, and activities are added (ones already here are skipped, so importing twice is safe).
                </p>
              </div>
              <Field label="Excel file (.xlsx)">
                <input name="file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white" />
              </Field>
              <SubmitButton pendingText="Importing…" variant="secondary">Import with activities</SubmitButton>
            </ActionForm>
          )}
        </Drawer>
      )}
    </>
  );
}

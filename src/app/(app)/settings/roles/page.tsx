import Link from "@/components/link";
import { ArrowRight, Briefcase, Building2, ChartBar, Check, LayoutGrid, Plus, Rows3, Search, Settings2, ShieldCheck, Target, Users, Wallet, X } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { ACTION_LABELS, MODULES, type ModuleDef } from "@/lib/rbac";
import { cn, initials } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Drawer, Field, PageHeader } from "@/components/ui";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { ExpandAll, Legend, ModuleBlock } from "./perm-matrix";
import { SectionNav } from "./section-nav";
import { addPresetRole, createRole, setRoleMembers } from "./actions";
import { DEPTS, ROLE_PRESETS, deptOf } from "@/lib/role-presets";

export const metadata = { title: "Access permissions" };

const KNOWN_GROUPS: { key: ModuleDef["group"]; icon: typeof Target; tone: string }[] = [
  { key: "CRM", icon: Target, tone: "bg-emerald-500" },
  { key: "Inventory", icon: Building2, tone: "bg-sky-500" },
  { key: "HR", icon: Briefcase, tone: "bg-violet-500" },
  { key: "Finance", icon: Wallet, tone: "bg-lime-600" },
  { key: "Reports", icon: ChartBar, tone: "bg-amber-500" },
  { key: "Settings", icon: Settings2, tone: "bg-slate-500" },
];
// Every app's permissions show here: a new app's group appears automatically even before it gets its own icon.
const GROUPS = [...KNOWN_GROUPS, ...[...new Set(MODULES.map((m) => m.group))].filter((g) => !KNOWN_GROUPS.some((k) => k.key === g)).map((key) => ({ key, icon: Settings2, tone: "bg-slate-400" }))];
// Bitrix's five first, then the original roles, then custom ones A–Z.
const ORDER = ["Administrator", "Supervisor", "Deputy supervisor", "Agent", "Observer", "Sales Manager", "HR Manager", "Employee"];

/** Bitrix-style access matrix: roles across, permissions down, every cell editable in place. */
export default async function AccessPermissionsPage({ searchParams }: { searchParams: Promise<{ q?: string; members?: string; new?: string; show?: string; view?: string }> }) {
  const actor = await requirePermission("settings.roles");
  const sp = await searchParams;
  const canEdit = can(actor, "settings.roles", "edit");
  const canCreate = can(actor, "settings.roles", "create");
  const [rolesRaw, users, superAdmins] = await Promise.all([
    db.role.findMany({ include: { permissions: true, users: { include: { user: { select: { id: true, name: true, active: true } } } } } }),
    sp.members ? db.user.findMany({ where: { active: true }, select: { id: true, name: true, email: true, title: true }, orderBy: { name: "asc" } }) : [],
    db.user.count({ where: { isSuperAdmin: true, active: true } }),
  ]);
  const rank = (n: string) => (ORDER.includes(n) ? ORDER.indexOf(n) : ORDER.length);
  const allRoles = rolesRaw.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  // Role bar: every role (Super Admin is a user flag, not a role). Pick some to compare side by side; none picked = all.
  const picked = new Set((sp.show ?? "").split(",").filter(Boolean));
  const roles = picked.size ? allRoles.filter((r) => picked.has(r.id)) : allRoles;
  const toggleHref = (id: string) => {
    const next = new Set(picked); if (next.has(id)) next.delete(id); else next.add(id);
    const qs = new URLSearchParams({ view: "grid", ...(sp.q && { q: sp.q }), ...(next.size && { show: [...next].join(",") }) });
    return `/settings/roles?${qs}`;
  };
  const q = sp.q?.trim().toLowerCase();
  const modules = MODULES.filter((m) => !q || m.label.toLowerCase().includes(q) || m.group.toLowerCase().includes(q));
  const membersRole = sp.members ? allRoles.find((r) => r.id === sp.members) : null;
  const grid = sp.view === "grid";
  const base = grid ? "/settings/roles?view=grid" : "/settings/roles";

  return (
    <>
      <PageHeader
        title="Access permissions"
        description={grid ? "Every role side by side: roles across the top, sections down the side. Click a pill to change it; changes save at once." : "A role is a job (agent, team head, HR, finance…). It decides what people with that role can see and do in each app. Give people roles, or add a ready-made one."}
        actions={
          <span className="inline-flex overflow-hidden rounded-lg border border-line bg-surface text-sm">
            <Link href="/settings/roles" className={cn("inline-flex items-center gap-1.5 px-3 py-2", !grid ? "bg-navy-900 text-white" : "hover:bg-canvas")}><Rows3 className="size-4" /> Roles</Link>
            <Link href="/settings/roles?view=grid" className={cn("inline-flex items-center gap-1.5 border-l border-line px-3 py-2", grid ? "bg-navy-900 text-white" : "hover:bg-canvas")}><LayoutGrid className="size-4" /> Compare all</Link>
          </span>
        }
      />

      {!grid && <SimpleRoles roles={allRoles} q={q} superAdmins={superAdmins} canEdit={canEdit} canCreate={canCreate} />}
      {grid && (

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[13rem_minmax(0,1fr)]">
        {/* Sections: as tall as the grid, scrolls on its own, follows the grid */}
        <SectionNav groups={GROUPS.map((g) => ({ key: g.key, modules: modules.filter((m) => m.group === g.key).map((m) => ({ key: m.key, label: m.label })) })).filter((g) => g.modules.length)} />

        <div className="min-w-0 space-y-3">
          <AutoFilterForm className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value="grid" />
            <label className="relative min-w-56 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
              <input name="q" defaultValue={sp.q} placeholder="Find a section, e.g. Leads, Payroll" className="input pl-9" />
            </label>
            <ExpandAll />
            <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-muted">
              <ShieldCheck className="size-4 text-gold-600" /> {superAdmins} Super Admin{superAdmins === 1 ? "" : "s"} always have full access
            </span>
          </AutoFilterForm>

          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface p-2">
            <span className="px-1.5 text-xs font-medium text-muted">Roles {allRoles.length}:</span>
            <Link href={`/settings/roles?view=grid${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`} className={cn("rounded-full border px-2.5 py-1 text-xs", !picked.size ? "border-navy-900 bg-navy-900 text-white" : "border-line text-muted hover:text-ink")}>All</Link>
            {allRoles.map((r) => (
              <Link key={r.id} href={toggleHref(r.id)} title={picked.has(r.id) ? "Hide from the grid" : "Show in the grid"} className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs", picked.has(r.id) ? "border-navy-900 bg-navy-900 text-white" : "border-line hover:bg-canvas")}>
                {r.name}<span className={cn("rounded-full px-1.5 text-[10px]", picked.has(r.id) ? "bg-white/20" : "bg-canvas text-muted")}>{r.users.length}</span>
              </Link>
            ))}
            {!picked.size && allRoles.length > 4 && <span className="ml-auto px-1.5 text-[11px] text-muted">Tip: pick 2–4 roles to compare, or scroll the grid sideways →</span>}
          </div>
          <Card className="overflow-hidden">
            <div id="perm-scroll" className="h-[calc(100vh-15rem)] min-h-[24rem] overflow-auto overscroll-contain">
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    <th className="sticky left-0 top-0 z-30 min-w-52 border-b border-r border-line bg-surface px-4 py-3 text-left font-medium">Roles <span className="font-normal text-muted">{roles.length}</span></th>
                    {roles.map((r) => (
                      <th key={r.id} id={`role-${r.id}`} className="sticky top-0 z-20 min-w-[6.5rem] border-b border-r border-line bg-surface px-3 py-3 text-center align-top font-normal">
                        <Link href={`/settings/roles/${r.id}`} className="block truncate font-medium hover:underline" title={r.description ? `${r.name}: ${r.description}` : r.name}>{r.name}</Link>
                        <div className="mt-1.5 flex items-center justify-center gap-1">
                          <span className="flex -space-x-1.5">
                            {r.users.slice(0, 4).map((u) => (
                              <span key={u.user.id} title={u.user.name} className="flex size-6 items-center justify-center rounded-full bg-navy-900/10 text-[9px] font-semibold text-navy-900 ring-2 ring-surface">{initials(u.user.name)}</span>
                            ))}
                          </span>
                          {r.users.length > 4 && <span className="text-xs text-muted">+{r.users.length - 4}</span>}
                          {canEdit && (
                            <Link href={`/settings/roles?view=grid&members=${r.id}`} scroll={false} title="Choose who has this role" aria-label={`Members of ${r.name}`}
                              className="flex size-6 items-center justify-center rounded-full text-navy-900 ring-1 ring-navy-900/30 hover:bg-navy-900 hover:text-white">
                              <Plus className="size-3.5" />
                            </Link>
                          )}
                        </div>
                      </th>
                    ))}
                    {canCreate && (
                      <th className="sticky top-0 z-20 min-w-28 border-b border-line bg-surface px-3 py-3 align-top font-normal">
                        <Link href="/settings/roles?view=grid&new=1" scroll={false} className="inline-flex items-center gap-1 text-sm text-navy-900 hover:underline"><Plus className="size-4" /> New role</Link>
                      </th>
                    )}
                  </tr>
                </thead>
                {GROUPS.map((g) => {
                  const mods = modules.filter((m) => m.group === g.key);
                  if (!mods.length) return null;
                  return [
                    <tbody key={g.key} id={`g-${g.key}`} className="scroll-mt-28">
                      <tr>
                        <td colSpan={roles.length + 2} className="sticky left-0 border-b border-line bg-canvas px-4 py-2">
                          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                            <span className={cn("flex size-5 items-center justify-center rounded-full text-white", g.tone)}><g.icon className="size-3" /></span>{g.key}
                          </span>
                        </td>
                      </tr>
                    </tbody>,
                    ...mods.map((m) => (
                      <ModuleBlock key={m.key} moduleKey={m.key} label={m.label} scoped={m.scoped} extraCol={canCreate} canEdit={canEdit} defaultOpen={!!q}
                        actions={m.actions.map((a) => ({ key: a, label: ACTION_LABELS[a] }))} roles={roles.map((r) => ({ id: r.id, name: r.name }))}
                        initial={Object.fromEntries(roles.map((r) => [r.id, Object.fromEntries(m.actions.map((a) => [a, r.permissions.find((p) => p.module === m.key && p.action === a)?.scope ?? "none"]))]))} />
                    )),
                  ];
                })}
              </table>
            </div>
          </Card>
          <Legend />
          <p className="text-xs text-muted">
            <b className="font-medium text-ink">Only their own items</b> = records they&apos;re responsible for · <b className="font-medium text-ink">Their team&apos;s items</b> = theirs plus everyone who reports to them (set &quot;Reports to&quot; on the employee or user) · <b className="font-medium text-ink">Their branch&apos;s items</b> = their branch. A user with several roles gets the widest access of them all.
          </p>
        </div>
      </div>
      )}

      {membersRole && canEdit && (
        <Drawer title={`Who has “${membersRole.name}”`} closeHref={base}>
          <ActionForm action={setRoleMembers} className="space-y-4">
            <input type="hidden" name="roleId" value={membersRole.id} />
            <p className="text-sm text-muted">Tick everyone who should have this role. People can have several roles; they get the widest access across them.</p>
            <ul className="divide-y divide-line rounded-lg border border-line">
              {users.map((u) => (
                <li key={u.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-canvas">
                    <input type="checkbox" name="userIds" value={u.id} defaultChecked={membersRole.users.some((x) => x.user.id === u.id)} className="size-4 accent-navy-900" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{u.name}</span>
                      <span className="block truncate text-xs text-muted">{[u.title, u.email].filter(Boolean).join(" · ")}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <SubmitButton>Save members</SubmitButton>
          </ActionForm>
        </Drawer>
      )}

      {sp.new && canCreate && (
        <Drawer title="New role" closeHref={base}>
          <ActionForm action={createRole} className="space-y-4">
            <Field label="Role name"><input name="name" required className="input" placeholder="e.g. Team Lead, Call Centre" autoFocus /></Field>
            <Field label="Description"><input name="description" className="input" /></Field>
            <Field label="Start from" hint="Pick a ready-made job or copy a role, then adjust it on the next page.">
              <select name="copyFrom" className="input">
                <option value="">Nothing (no access)</option>
                <optgroup label="Ready-made jobs">{ROLE_PRESETS.map((p) => <option key={p.key} value={`preset:${p.key}`}>{p.name}</option>)}</optgroup>
                <optgroup label="Copy an existing role">{allRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
              </select>
            </Field>
            <SubmitButton>Create role</SubmitButton>
          </ActionForm>
        </Drawer>
      )}
    </>
  );
}


type RoleRow = Awaited<ReturnType<typeof db.role.findMany<{ include: { permissions: true; users: { include: { user: { select: { id: true; name: true; active: true } } } } } }>>>[number];
const REACH: Record<string, { word: string; tone: string }> = {
  own: { word: "Own", tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  team: { word: "Team", tone: "bg-orange-50 text-orange-800 ring-orange-200" },
  branch: { word: "Branch", tone: "bg-sky-50 text-sky-800 ring-sky-200" },
  all: { word: "All", tone: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
};
const RANK: Record<string, number> = { none: 0, own: 1, team: 2, branch: 3, all: 4 };
const APPS = GROUPS.map((g) => g.key);

/** What a role reaches in one app: the widest "view" (or only action) across its sections, and how many sections are on. */
function appAccess(r: RoleRow, app: string) {
  const mods = MODULES.filter((m) => m.group === app);
  let best = "none", on = 0;
  for (const m of mods) {
    const ps = r.permissions.filter((p) => p.module === m.key && (p.action === "view" || !m.actions.includes("view")));
    if (!ps.length) continue;
    on++;
    // Company-wide on/off sections (templates, org chart…) don't say how far the role reaches.
    if (m.scoped) for (const p of ps) if (RANK[p.scope]! > RANK[best]!) best = p.scope;
  }
  return { scope: best, on, total: mods.length, scoped: best !== "none" };
}

/** The everyday view: roles as cards grouped by department, each with its access per app in plain words, plus ready-made jobs. */
function SimpleRoles({ roles, q, superAdmins, canEdit, canCreate }: { roles: RoleRow[]; q?: string; superAdmins: number; canEdit: boolean; canCreate: boolean }) {
  const shown = roles.filter((r) => !q || r.name.toLowerCase().includes(q) || r.users.some((u) => u.user.name.toLowerCase().includes(q)));
  const byDept = DEPTS.map((d) => ({ ...d, roles: shown.filter((r) => deptOf(r.name, r.permissions) === d.key) })).filter((d) => d.roles.length);
  const names = new Set(roles.map((r) => r.name.toLowerCase()));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <AutoFilterForm className="min-w-56 flex-1">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={q} placeholder="Find a role or a person…" className="input pl-9" />
          </label>
        </AutoFilterForm>
        <span className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-muted"><ShieldCheck className="size-4 text-gold-600" /> {superAdmins} Super Admin{superAdmins === 1 ? "" : "s"} always see everything</span>
        {canCreate && <Link href="/settings/roles?new=1" scroll={false} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-700"><Plus className="size-4" /> New role</Link>}
      </div>

      <div className="flex flex-wrap gap-2 text-xs text-muted">
        <span className="font-medium text-ink">Reach:</span>
        {Object.entries({ own: "only their own records", team: "theirs + everyone reporting to them", branch: "their branch", all: "the whole company" }).map(([k, t]) => (
          <span key={k} className={cn("rounded-full px-2 py-0.5 ring-1 ring-inset", REACH[k]!.tone)}><b className="font-semibold">{REACH[k]!.word}</b> = {t}</span>
        ))}
        <span>· Someone with several roles gets the widest access of them.</span>
      </div>

      {byDept.map((d) => (
        <section key={d.key}>
          <p className="mb-2 flex items-baseline gap-2"><span className="text-sm font-semibold uppercase tracking-wide text-navy-900">{d.key}</span><span className="text-xs text-muted">{d.about}</span></p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {d.roles.map((r) => {
              const access = APPS.map((a) => ({ app: a, ...appAccess(r, a) }));
              const on = access.filter((a) => a.on), off = access.filter((a) => !a.on);
              const people = r.users.filter((u) => u.user.active);
              return (
                <Card key={r.id} className="flex flex-col p-4">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <Link href={`/settings/roles/${r.id}`} className="font-semibold text-navy-900 hover:underline">{r.name}</Link>
                      {r.description && <p className="line-clamp-2 text-xs text-muted">{r.description}</p>}
                    </div>
                    {canEdit && (
                      <Link href={`/settings/roles?members=${r.id}`} scroll={false} title="Choose who has this role" className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line px-2 py-1 text-xs hover:bg-canvas">
                        <span className="flex -space-x-1.5">{people.slice(0, 3).map((u) => <span key={u.user.id} title={u.user.name} className="flex size-5 items-center justify-center rounded-full bg-navy-900/10 text-[8px] font-semibold text-navy-900 ring-2 ring-surface">{initials(u.user.name)}</span>)}</span>
                        <Users className="size-3.5 text-muted" />{people.length}
                      </Link>
                    )}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {on.length ? on.map((a) => (
                      <span key={a.app} title={`${a.on} of ${a.total} sections`} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ring-1 ring-inset", REACH[a.scoped ? a.scope : "all"]?.tone)}>
                        <b className="font-semibold">{a.app}</b>{a.scoped ? REACH[a.scope]?.word : "On"}{a.on < a.total && <span className="opacity-60">· {a.on}/{a.total}</span>}
                      </span>
                    )) : <span className="text-xs text-muted">My Space only</span>}
                  </div>
                  {off.length > 0 && on.length > 0 && <p className="mt-1.5 text-[11px] text-muted">No access: {off.map((a) => a.app).join(", ")}</p>}
                  <Link href={`/settings/roles/${r.id}`} className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-medium text-navy-900 hover:underline">{canEdit ? "Change access" : "See access"} <ArrowRight className="size-3.5" /></Link>
                </Card>
              );
            })}
          </div>
        </section>
      ))}
      {!byDept.length && <Card className="p-6 text-center text-sm text-muted">No role or person matches “{q}”.</Card>}

      {canCreate && (
        <section className="rounded-2xl border border-dashed border-navy-900/20 bg-surface/60 p-4">
          <p className="text-sm font-semibold">Ready-made roles</p>
          <p className="mb-3 text-xs text-muted">One click adds the role with recommended access for that job. You can change anything afterwards.</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {ROLE_PRESETS.map((p) => (
              <form key={p.key} action={addPresetRole} className="flex flex-col rounded-xl border border-line bg-surface p-3.5">
                <input type="hidden" name="preset" value={p.key} />
                <p className="flex items-center gap-2"><span className="font-semibold">{p.name}</span><span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-medium text-muted ring-1 ring-line">{p.dept}</span></p>
                <p className="text-xs text-muted">{p.description}</p>
                <ul className="mt-2 space-y-0.5 text-xs">
                  {p.can.map((c) => <li key={c} className="flex gap-1.5"><Check className="mt-0.5 size-3 shrink-0 text-emerald-600" />{c}</li>)}
                  {p.cannot.map((c) => <li key={c} className="flex gap-1.5 text-muted"><X className="mt-0.5 size-3 shrink-0 text-red-500" />{c}</li>)}
                </ul>
                <div className="mt-auto pt-3">
                  <button className="inline-flex h-8 items-center gap-1 rounded-lg border border-navy-900/30 px-3 text-xs font-medium text-navy-900 hover:bg-navy-900 hover:text-white"><Plus className="size-3.5" /> {names.has(p.name.toLowerCase()) ? "Add another copy" : "Add this role"}</button>
                </div>
              </form>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

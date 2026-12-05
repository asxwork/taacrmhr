import Link from "@/components/link";
import { ListLink } from "@/components/list-memory";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { ACTION_LABELS, MODULES, permKey, type Action } from "@/lib/rbac";
import { ROLE_PRESETS, presetMap } from "@/lib/role-presets";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { FIELD_DEFS, FIELD_MODE_LABELS } from "@/lib/field-defs";
import { DAY_NAMES } from "@/lib/security";
import { Button, Card, Field, PageHeader } from "@/components/ui";
import { RoleEditor } from "./role-editor";
import { deleteRole, saveRolePermissions } from "../actions";

export const metadata = { title: "Edit role" };

const ORDERED = ["CRM", "Inventory", "Calls", "HR", "Finance", "Reports", "Settings"];
// Every app's permissions: groups not in the list above are added at the end automatically.
const GROUPS = [...ORDERED, ...[...new Set(MODULES.map((m) => m.group))].filter((g) => !ORDERED.includes(g))];

export default async function RoleEditPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("settings.roles");
  const { id } = await params;
  const role = await db.role.findUnique({
    where: { id },
    include: { permissions: true, fieldRules: true, users: { include: { user: { select: { name: true } } } } },
  });
  if (!role) notFound();

  const current = Object.fromEntries(role.permissions.map((p) => [permKey(p.module, p.action as Action), p.scope]));
  const editable = can(actor, "settings.roles", "edit");

  return (
    <>
      <ListLink href="/settings/roles" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Roles
      </ListLink>
      <PageHeader
        title={role.name}
        description={`${role.description ? role.description + " · " : ""}${role.users.length ? `Given to ${role.users.map((u) => u.user.name).join(", ")}` : "Not given to anyone yet."}`}
        actions={editable ? <Link href={`/settings/roles?members=${role.id}`} className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-sm font-medium hover:bg-canvas">Who has this role</Link> : undefined}
      />
      <p className="mb-4 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
        For each section pick <b className="font-medium text-ink">whose records</b> they reach (<i>only their own</i>, <i>their team</i> = them and everyone reporting to them, <i>their branch</i>, or <i>everyone&apos;s</i>) and <b className="font-medium text-ink">what they can do</b>. Use <b className="font-medium text-ink">Whole app</b> to switch a whole app (HR, Finance…) on or off at once.
      </p>

      <ActionForm action={saveRolePermissions} successMessage="Permissions saved. Changes apply on the user's next page load.">
        <input type="hidden" name="roleId" value={role.id} />
        <fieldset disabled={!editable} className="min-w-0 space-y-6">
          <Card className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <Field label="Role name">
              <input name="name" defaultValue={role.name} required className="input" />
            </Field>
            <Field label="Description">
              <input name="description" defaultValue={role.description ?? ""} className="input" />
            </Field>
          </Card>

          <RoleEditor disabled={!editable} initial={current}
            presets={ROLE_PRESETS.map((p) => ({ key: p.key, name: p.name, map: presetMap(p) }))}
            groups={GROUPS.map((g) => ({ key: g, modules: MODULES.filter((m) => m.group === g).map((m) => ({ key: m.key, label: m.label, group: m.group, scoped: m.scoped, actions: m.actions.map((a) => ({ key: a, label: ACTION_LABELS[a] })) })) })).filter((g) => g.modules.length)} />

          <Card className="p-5">
            <p className="text-sm font-semibold">Sign-in hours</p>
            <p className="mb-3 text-xs text-muted">Leave empty for any time. Outside these hours people with only this role can’t sign in or keep working (Super Admins are never limited). Someone with several roles gets the most generous hours.</p>
            <div className="flex flex-wrap items-end gap-4">
              <Field label="From"><input name="loginFrom" type="time" defaultValue={role.loginFrom ?? ""} className="input h-9 w-32" /></Field>
              <Field label="To"><input name="loginTo" type="time" defaultValue={role.loginTo ?? ""} className="input h-9 w-32" /></Field>
              <fieldset className="min-w-0">
                <legend className="mb-1.5 text-[13px] font-medium text-ink/85">Days</legend>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_NAMES.slice(1).map((d, i) => (
                    <label key={d} className="cursor-pointer">
                      <input type="checkbox" name="loginDays" value={i + 1} defaultChecked={(role.loginDays ?? "1,2,3,4,5,6,7").split(",").includes(String(i + 1))} className="peer sr-only" />
                      <span className="flex h-9 w-11 items-center justify-center rounded-md border border-line text-xs font-medium peer-checked:border-navy-900 peer-checked:bg-navy-900 peer-checked:text-white">{d}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-line bg-canvas/60 px-5 py-3">
              <p className="text-sm font-semibold">Field rules</p>
              <p className="text-xs text-muted">Hide or mask sensitive fields for this role, even on records they can open. Someone with several roles gets the most open rule.</p>
            </div>
            <div className="divide-y divide-line">
              {FIELD_DEFS.map((f) => (
                <div key={f.key} className="grid grid-cols-1 items-center gap-2 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_240px]">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{f.label} <span className="ml-1 text-xs font-normal text-muted">{f.group}</span></p>
                    {f.about && <p className="text-xs text-muted">{f.about}</p>}
                  </div>
                  <select name={`f:${f.key}`} defaultValue={role.fieldRules.find((r) => r.field === f.key)?.mode ?? "full"} className="input h-9" aria-label={`${f.label} access`}>
                    {f.modes.map((m) => <option key={m} value={m}>{FIELD_MODE_LABELS[m]}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </Card>

          {editable && (
            <div className="sticky bottom-4 flex justify-end">
              <SubmitButton className="shadow-lg">Save permissions</SubmitButton>
            </div>
          )}
        </fieldset>
      </ActionForm>

      {can(actor, "settings.roles", "delete") && (
        <Card className="mt-10 flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <p className="font-medium">Delete role</p>
            <p className="text-sm text-muted">{role.users.length ? "Remove this role from all users before deleting it." : "This cannot be undone."}</p>
          </div>
          <form action={deleteRole}>
            <input type="hidden" name="roleId" value={role.id} />
            <Button variant="danger" disabled={role.users.length > 0}>Delete role</Button>
          </form>
        </Card>
      )}
    </>
  );
}

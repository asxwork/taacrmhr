import { isHrAdmin } from "@/lib/permissions";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { loginLinkReport } from "@/lib/login-links";
import { Card, PageHeader } from "@/components/ui";
import { CreateHr, Hide, LinkPicker, Unlink } from "./buttons";

export const metadata = { title: "Logins & HR profiles" };

/**
 * HR → Employees → Logins & HR profiles: people with an HR profile but no AMS login, logins with no HR profile,
 * and pairs that look wrongly joined. One click links the two (same email / phone / name suggested first).
 */
export default async function LoginLinksPage() {
  const user = await requireUser();
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) redirect("/hr/employees");
  const canLink = isHrAdmin(user) || can(user, "settings.users", "edit");
  const canCreateLogin = isHrAdmin(user) || can(user, "settings.users", "create");
  const { hrOnly, loginOnly, doubtful, ignored, freeLogins, freeEmployees } = await loginLinkReport();
  const loginOpts = freeLogins.map((u) => ({ id: u.id, label: `${u.name} · ${u.email}` }));
  const empOpts = freeEmployees.map((e) => ({ id: e.id, label: `${e.fullName} · ${e.code}` }));
  const seen = (d: Date | null) => (d ? `active ${formatDistanceToNowStrict(d, { addSuffix: true })}` : "never signed in");

  const Section = ({ title, hint, count, children }: { title: string; hint: string; count: number; children: React.ReactNode }) => (
    <Card className="mb-5 p-0">
      <div className="border-b border-line px-5 py-4"><h2 className="font-medium">{title} <span className="ml-1 rounded-full bg-canvas px-2 py-0.5 text-xs text-muted">{count}</span></h2><p className="mt-0.5 text-sm text-muted">{hint}</p></div>
      {count ? <div className="divide-y divide-line">{children}</div> : <p className="px-5 py-4 text-sm text-emerald-700">All good — nobody here.</p>}
    </Card>
  );

  return (
    <>
      <PageHeader title="Logins & HR profiles" description="Everyone should be one person in AMS: their HR profile (attendance, payslips, documents) joined to their login (CRM, calls, My Space). Link the ones that belong together." />
      <div className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[["HR profile, no login", hrOnly.length], ["Login, no HR profile", loginOnly.length], ["Linked — please check", doubtful.length]].map(([k, v]) => (
          <Card key={k as string} className="px-4 py-3"><p className="text-xs text-muted">{k}</p><p className={`text-xl font-semibold tabular-nums ${v ? "text-amber-600" : "text-emerald-600"}`}>{v}</p></Card>
        ))}
      </div>

      <Section title="HR profile, but no login" hint="They're in HR but can't sign in to AMS. Link the login they already have, or create one." count={hrOnly.length}>
        {hrOnly.map(({ emp, matches }) => (
          <div key={emp.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
            <div className="min-w-0"><Link href={`/hr/employees/${emp.id}`} className="font-medium hover:underline">{emp.fullName}</Link>
              <p className="text-xs text-muted">{[emp.code, emp.designation?.name, emp.department?.name, emp.officialEmail ?? emp.personalEmail, emp.phone].filter(Boolean).join(" · ")}</p></div>
            <div className="flex flex-wrap items-start gap-2">
              {canLink && <LinkPicker side="emp" id={emp.id} suggested={matches[0] && { id: matches[0].user.id, label: matches[0].user.email, why: matches[0].why }} options={loginOpts} />}
              {canCreateLogin && <Link href={`/hr/employees/${emp.id}?login=1`} className="inline-flex h-8 items-center rounded-lg border border-line px-2.5 text-xs font-medium hover:bg-canvas">Create login</Link>}
            </div>
          </div>
        ))}
      </Section>

      <Section title="Login, but no HR profile" hint="They sign in to AMS but HR has no record (no attendance, leave or payslips). Link their HR profile, or make one from the login." count={loginOnly.length}>
        {loginOnly.map(({ user: u, matches }) => (
          <div key={u.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
            <div className="min-w-0"><Link href={`/settings/users?q=${encodeURIComponent(u.email)}`} className="font-medium hover:underline">{u.name}</Link>
              <p className="text-xs text-muted">{[u.email, u.roles.map((r) => r.role.name).join(", ") || (u.isSuperAdmin ? "Super Admin" : "No role"), seen(u.lastSeenAt ?? u.lastLoginAt)].join(" · ")}</p></div>
            <div className="flex flex-wrap items-start gap-2">
              {canLink && <LinkPicker side="user" id={u.id} suggested={matches[0] && { id: matches[0].emp.id, label: `${matches[0].emp.fullName} (${matches[0].emp.code})`, why: matches[0].why }} options={empOpts} />}
              <CreateHr userId={u.id} />
              {canLink && <Hide userId={u.id} hide />}
            </div>
          </div>
        ))}
      </Section>

      <Section title="Linked — please check" hint="The login's name and email don't look like the HR profile. If they're different people, unlink them." count={doubtful.length}>
        {doubtful.map((e) => (
          <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <p className="text-sm"><Link href={`/hr/employees/${e.id}`} className="font-medium hover:underline">{e.fullName}</Link> <span className="text-muted">({e.code})</span> ↔ <b className="font-medium">{e.user!.name}</b> <span className="text-muted">· {e.user!.email}</span></p>
            {canLink && <Unlink employeeId={e.id} />}
          </div>
        ))}
      </Section>

      {ignored.length > 0 && (
        <details className="text-sm"><summary className="cursor-pointer text-muted">Hidden shared / system logins ({ignored.length})</summary>
          <div className="mt-2 divide-y divide-line rounded-xl border border-line bg-surface">{ignored.map((u) => <div key={u.id} className="flex items-center justify-between px-4 py-2"><span>{u.name} <span className="text-muted">· {u.email}</span></span><Hide userId={u.id} hide={false} /></div>)}</div>
        </details>
      )}
    </>
  );
}

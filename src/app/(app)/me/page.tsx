import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Avatar, Badge, Card, Field, PageHeader } from "@/components/ui";
import { changePassword, saveMyAppearance } from "./actions";
import { AppearanceForm } from "@/components/appearance-form";
import { getCompanyAppearance } from "@/lib/appearance-server";
import { MyEmployment } from "./my-employment";

export const metadata = { title: "My Profile" };

export default async function MePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await requireUser();
  const [user, company] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: session.id }, include: { branch: true, manager: true, employee: { select: { photo: true } } } }),
    getCompanyAppearance(),
  ]);

  const rows: [string, React.ReactNode][] = [
    ["Email", user.email],
    ["Phone", user.phone || "—"],
    ["Branch", user.branch?.name || "—"],
    ["Reports to", user.manager?.name || "—"],
    ["Member since", fmtDate(user.createdAt)],
  ];

  return (
    <>
      <PageHeader title="My Profile" />
      <MyEmployment userId={user.id} tab={(await searchParams).tab} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <Card className="p-6">
          <div className="mb-6 flex items-center gap-4">
            <Avatar name={user.name} src={user.employee?.photo ? `/api/files/${user.employee.photo}?w=160` : null} className="size-14 text-base" />
            <div>
              <p className="text-lg font-semibold">{user.name}</p>
              <p className="text-sm text-muted">{user.title || "—"}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {session.roleNames.map((r) => (
                  <Badge key={r} tone="navy">{r}</Badge>
                ))}
              </div>
            </div>
          </div>
          <dl className="divide-y divide-line">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between py-2.5 text-sm">
                <dt className="text-muted">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          
        </Card>

        <Card className="p-6">
          <h2 className="mb-4 font-medium" id="password">Change password</h2>
          {user.mustChangePassword && <p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Please choose your own password before you continue. Your current password is the one your administrator gave you.</p>}
          <ActionForm action={changePassword} className="space-y-4" successMessage="Password updated.">
            <Field label="Current password">
              <input name="current" type="password" required className="input" autoComplete="current-password" />
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              <input name="next" type="password" required minLength={8} className="input" autoComplete="new-password" />
            </Field>
            <Field label="Confirm new password">
              <input name="confirm" type="password" required className="input" autoComplete="new-password" />
            </Field>
            <SubmitButton>Update password</SubmitButton>
          </ActionForm>
        </Card>
      </div>


      <Card className="mt-6 p-6">
        <h2 className="mb-1 font-medium">Appearance</h2>
        <p className="mb-5 text-sm text-muted">Personalise how the app looks for you. Only you see these choices.</p>
        <AppearanceForm action={saveMyAppearance} values={{ theme: user.theme, accent: user.accent, wallpaper: user.wallpaper, density: user.density, ui: user.ui }} inherit={company} />
      </Card>
    </>
  );
}

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isHrAdmin } from "@/lib/permissions";
import { format } from "date-fns";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { termsSettings } from "@/lib/terms";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, Field, PageHeader } from "@/components/ui";
import { saveTerms } from "./actions";

export const metadata = { title: "Terms on first login" };

/** HR → Settings → Terms: the text everyone must accept before using AMS, and who has accepted it. */
export default async function TermsSettings() {
  // HR admins run HR settings; others need Settings → Company.
  const user = await requireUser();
  if (!isHrAdmin(user) && !can(user, "settings.company")) redirect("/no-access");
  const canEdit = isHrAdmin(user) || can(user, "settings.company", "edit");
  const [t, users] = await Promise.all([
    termsSettings(),
    db.user.findMany({ where: { active: true, isSuperAdmin: false }, select: { id: true, name: true, email: true, termsVersion: true, termsAcceptedAt: true, termsIp: true }, orderBy: { name: "asc" } }),
  ]);
  const accepted = users.filter((u) => u.termsVersion === t.version);
  const waiting = users.filter((u) => u.termsVersion !== t.version);
  return (
    <>
      <PageHeader title="Terms on first login" description="Everyone (except Super Admins) reads and accepts these before they can use AMS. Update them and tick “ask everyone again” to collect a fresh acceptance." />
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <Card className="p-5">
          <ActionForm action={saveTerms} className="space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="on" defaultChecked={t.on} disabled={!canEdit} className="accent-navy-900" /> Ask people to accept these terms
            </label>
            <Field label="Title"><input name="title" defaultValue={t.title} maxLength={120} disabled={!canEdit} className="input" /></Field>
            <Field label="Terms" hint="Plain text. Line breaks are kept. E.g. code of conduct, data privacy, use of company devices, confidentiality.">
              <textarea name="text" defaultValue={t.text} rows={16} disabled={!canEdit} className="input font-mono text-[13px]" />
            </Field>
            {canEdit && (
              <>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="again" className="mt-0.5 accent-navy-900" />
                  <span>Ask everyone to accept again (makes this version {t.version + 1}; people who accepted version {t.version} are asked once more)</span>
                </label>
                <SubmitButton>Save</SubmitButton>
              </>
            )}
          </ActionForm>
        </Card>
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Version {t.version}</p>
            <div className="flex gap-1.5"><Badge tone="green">{accepted.length} accepted</Badge><Badge tone="amber">{waiting.length} waiting</Badge></div>
          </div>
          <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto text-sm">
            {[...waiting, ...accepted].map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="min-w-0"><span className="block truncate font-medium">{u.name}</span><span className="block truncate text-xs text-muted">{u.email}</span></span>
                {u.termsVersion === t.version && u.termsAcceptedAt
                  ? <span className="shrink-0 text-right text-xs text-muted">{format(u.termsAcceptedAt, "d MMM yyyy, h:mm a")}{u.termsIp ? <><br />{u.termsIp}</> : null}</span>
                  : <Badge tone="amber">{u.termsVersion ? `accepted v${u.termsVersion}` : "not yet"}</Badge>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}

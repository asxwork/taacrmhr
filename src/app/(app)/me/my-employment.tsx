import Link from "@/components/link";
import { db } from "@/lib/db";
import { loadProfile, profileOptions } from "@/lib/employee-profile";
import { ProfileView } from "@/components/hr/profile-view";
import { Card } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { VaultSection } from "@/components/hr/vault-section";

/** Self-service: the signed-in user's own employee record, documents and change requests. */
export async function MyEmployment({ userId, tab }: { userId: string; tab?: string }) {
  const row = await db.employee.findUnique({ where: { userId }, select: { id: true } });
  if (!row) return null;
  // Profile, pending change request and form options in one round.
  const [p, pending, options] = await Promise.all([
    loadProfile(row.id),
    db.approvalRequest.findFirst({ where: { employeeId: row.id, type: "profile_update", status: "pending" } }),
    profileOptions(),
  ]);
  if (!p) return null;
  const { emp } = p;
  const me = await getCurrentUser();


  return (
    <div className="mb-6">
      <ProfileView
        p={p} options={options} canEdit={false} canSalary={false} showSalary={false} initialTab={tab ?? "info"}
        self
        extraTabs={me && !(await disabledFeatures()).has("hr-vault") ? [{ key: "credentials", label: "My work logins", content: <VaultSection user={me} emp={{ id: emp.id, userId: emp.userId, branchId: emp.branchId }} /> }] : undefined}
        banner={
          <p className="mb-4 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm text-muted">
            Your profile shows what HR has on record. To change your picture or any detail, edit it and press “Send to HR for approval”; it updates once HR approves.
            {pending && <> Changes waiting for HR (anything else you send is added to them) — <Link href={`/approvals?tab=mine&open=${pending.id}`} className="font-medium text-navy-900 underline">view request</Link>.</>}
          </p>
        }
        docsTab={
          // HR keeps employees' files (Dec 2026); they ask for what they need in My Space → HR documents.
          <Card className="p-6">
            <h2 className="mb-1 font-medium">Documents are kept by HR</h2>
            <p className="mb-4 text-sm text-muted">Need a copy of a document, a letter, a certificate or a payslip? Ask HR and it appears in HR documents when it&apos;s ready.</p>
            <Link href="/me/documents" className="inline-flex h-9 items-center rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800">Ask HR for a document</Link>
          </Card>
        }
      />
    </div>
  );
}

import { isHrAdmin } from "@/lib/permissions";
import { notFound } from "next/navigation";
import Link from "@/components/link";
import { requireUser } from "@/lib/auth";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { importResourceInn } from "./actions";

export const metadata = { title: "Import from ResourceInn" };

export default async function ResourceInnImportPage() {
  const user = await requireUser();
  if (!isHrAdmin(user)) notFound();
  const boxes = [
    ["punches", "Punches AMS doesn't have", "ResourceInn mobile app, approved attendance requests and HR's manual punches, with Check in / Check out. Punches already in AMS (same minute) are skipped."],
    ["shifts", "Each person's ResourceInn shift", "Moves people to the shift they have in ResourceInn (an AMS shift with the same times is reused) and adds their other scheduled days. People ResourceInn doesn't schedule (e.g. the CEO) become attendance exempt; an earlier ResourceInn joining date is used."],
    ["sundayOff", "Sunday off on every shift", "Unticks Sunday as a working day on all shifts."],
    ["holidays", "Holidays", "Adds ResourceInn's holidays that AMS doesn't have."],
    ["leaves", "Leave days", "Marks ResourceInn's leave days as Leave, unless HR already set that day in AMS."],
  ] as const;
  return (
    <>
      <PageHeader title="Import from ResourceInn" description="Brings ResourceInn's attendance into AMS so both show the same timesheet. Safe to run again: only what's new is added. Every import is written to the Change log." />
      <Card className="max-w-2xl p-5">
        <ActionForm action={importResourceInn} className="space-y-4">
          <label className="block text-sm font-medium">ResourceInn file (.json)<input type="file" name="file" accept=".json,application/json" required className="mt-1 block w-full text-sm" /></label>
          <div className="space-y-2.5">
            {boxes.map(([k, label, about]) => (
              <label key={k} className="flex gap-3 rounded-lg border border-line p-3 text-sm"><input type="checkbox" name={k} defaultChecked className="mt-0.5 accent-navy-900" /><span><b>{label}</b><span className="block text-xs text-muted">{about}</span></span></label>
            ))}
          </div>
          <div className="flex items-center gap-3"><SubmitButton>Import</SubmitButton><Link href="/hr/attendance/logs?tab=changes" className="text-sm text-muted underline">Change log</Link></div>
        </ActionForm>
      </Card>
    </>
  );
}

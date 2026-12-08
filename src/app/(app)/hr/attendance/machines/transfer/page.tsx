import { ArrowRight, Cloud, Fingerprint, PlugZap, Search } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { cn, fmtDateTime } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { transferToMachine } from "../actions";

export const metadata = { title: "Transfer between machines" };
type SP = { from?: string; q?: string };

const STATUS: Record<string, string> = { pending: "bg-amber-50 text-amber-800", done: "bg-emerald-50 text-emerald-700", failed: "bg-rose-50 text-rose-700" };

/**
 * Machines → Transfer: put an employee on another attendance machine (new branch, second door) with the same machine
 * ID, so their punches on either machine count for them. Optionally take them off the first machine.
 */
export default async function MachineTransferPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("hr.attendance");
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.attendance", "edit") === "all";
  const sp = await searchParams;
  const machines = await db.attendanceMachine.findMany({ where: { status: { not: "blocked" } }, orderBy: [{ name: "asc" }, { serial: "asc" }] });
  const name = (id: string) => { const m = machines.find((x) => x.id === id); return m ? m.name ?? m.serial : "Removed machine"; };
  const from = machines.find((m) => m.id === sp.from) ?? machines[0];
  const q = (sp.q ?? "").trim().toLowerCase();
  const [users, employees, history] = await Promise.all([
    from ? db.machineUser.findMany({ where: { machineId: from.id } }) : [],
    db.employee.findMany({ select: { id: true, fullName: true, code: true, status: true } }),
    db.machineTransfer.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const emp = new Map(employees.map((e) => [e.id, e]));
  const rows = users
    .map((u) => ({ ...u, e: u.employeeId ? emp.get(u.employeeId) : undefined }))
    .filter((u) => !q || `${u.e?.fullName ?? ""} ${u.e?.code ?? ""} ${u.name ?? ""} ${u.deviceUserId}`.toLowerCase().includes(q))
    .sort((a, b) => Number(!a.e) - Number(!b.e) || (a.e?.fullName ?? a.name ?? "").localeCompare(b.e?.fullName ?? b.name ?? ""));
  const targets = machines.filter((m) => m.id !== from?.id);
  const kind = (m: (typeof machines)[number]) => (m.mode === "pull" ? "Direct connection" : "Cloud (push)");

  return (
    <>
      <PageHeader eyebrow="Attendance machines" title="Transfer between machines" description="Add employees to another machine with the same machine ID and mapping, so their punches there count straight away. Tick “remove” to move them instead of copying." />

      {machines.length < 2 ? (
        <EmptyState title="You need two machines" description="Add or approve a second machine first, then you can transfer employees between them." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="p-4">
            <form className="mb-3 flex flex-wrap items-center gap-2">
              <select name="from" defaultValue={from?.id} className="input h-10 min-w-0 flex-1" aria-label="From machine">
                {machines.map((m) => <option key={m.id} value={m.id}>From: {m.name ?? m.serial} · {kind(m)}</option>)}
              </select>
              <div className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" /><input name="q" defaultValue={sp.q} placeholder="Search name, code or machine ID" className="input h-10 w-full pl-9" /></div>
              <button className="h-10 rounded-lg border border-line px-3 text-sm hover:bg-canvas">Show</button>
            </form>

            {!canEdit ? <p className="text-sm text-muted">You can see transfers, but only HR with company-wide attendance edit rights can make them.</p> : (
              <ActionForm action={transferToMachine} className="space-y-3">
                <input type="hidden" name="fromId" value={from?.id ?? ""} />
                <div className="max-h-[480px] overflow-y-auto rounded-xl border border-line">
                  {rows.length === 0 ? <p className="p-6 text-center text-sm text-muted">No users on this machine{q ? " match" : " yet — sync or upload its users first"}.</p> : rows.map((u) => (
                    <label key={u.id} className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2 last:border-0 hover:bg-canvas">
                      <input type="checkbox" name="mu" value={u.id} className="size-4" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{u.e ? u.e.fullName : u.name || "No name"}{u.e?.status === "left" && <span className="ml-1 text-xs text-muted">(left)</span>}</span>
                        <span className="block truncate text-xs text-muted">{u.e ? `${u.e.code} · on machine as “${u.name || "no name"}”` : "Not mapped to an employee"}</span>
                      </span>
                      <span className="rounded-md bg-canvas px-2 py-0.5 font-mono text-xs tabular-nums">#{u.deviceUserId}</span>
                    </label>
                  ))}
                </div>
                <div className="grid gap-2 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
                  <span className="hidden text-muted md:block"><ArrowRight className="size-4" /></span>
                  <select name="toId" required defaultValue="" className="input h-10 min-w-0" aria-label="To machine">
                    <option value="" disabled>To machine…</option>
                    {targets.map((m) => <option key={m.id} value={m.id}>{m.name ?? m.serial} · {kind(m)}{m.status !== "approved" ? " (not approved)" : ""}</option>)}
                  </select>
                  <SubmitButton className="h-10">Transfer</SubmitButton>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="remove" className="size-4" /> Also remove them from {from ? from.name ?? from.serial : "this machine"} (move instead of copy)</label>
              </ActionForm>
            )}
          </Card>

          <Card className="space-y-3 p-4 text-sm">
            <h2 className="font-semibold">How it works</h2>
            <p className="flex gap-2"><Cloud className="mt-0.5 size-4 shrink-0 text-muted" /><span><b>Cloud machines</b> pick the change up on their next check-in (usually within a minute). The row below turns <i>Done</i> once the machine confirms. Fingerprints are copied too when both machines are cloud machines.</span></p>
            <p className="flex gap-2"><PlugZap className="mt-0.5 size-4 shrink-0 text-muted" /><span><b>Direct-connection machines</b> are written to straight away; the machine must be reachable from AMS.</span></p>
            <p className="flex gap-2"><Fingerprint className="mt-0.5 size-4 shrink-0 text-amber-600" /><span>Fingerprints can&apos;t be copied to or from a direct-connection machine. The person punches with a card or ID there, or enrolls their finger once on the new machine.</span></p>
          </Card>
        </div>
      )}

      <Card className="mt-5 overflow-hidden">
        <h2 className="border-b border-line px-4 py-3 text-sm font-semibold">Recent transfers</h2>
        {history.length === 0 ? <p className="p-6 text-center text-sm text-muted">No transfers yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-canvas text-left text-xs text-muted"><tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Employee</th><th className="px-4 py-2">From → to</th><th className="px-4 py-2">Status</th></tr></thead>
              <tbody>
                {history.map((t) => {
                  const e = t.employeeId ? emp.get(t.employeeId) : undefined;
                  return (
                    <tr key={t.id} className="border-t border-line align-top">
                      <td className="whitespace-nowrap px-4 py-2 text-muted">{fmtDateTime(t.createdAt)}</td>
                      <td className="px-4 py-2"><span className="font-medium">{e?.fullName ?? t.name ?? "No name"}</span> <span className="font-mono text-xs text-muted">#{t.deviceUserId}</span></td>
                      <td className="px-4 py-2">{name(t.fromMachineId)} → {name(t.toMachineId)}{t.removeFromSource && <span className="ml-1 text-xs text-muted">(moved)</span>}</td>
                      <td className="px-4 py-2"><span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", STATUS[t.status] ?? "bg-canvas")}>{t.status === "pending" ? "Waiting for machine" : t.status === "done" ? "Done" : "Failed"}</span>{t.note && <p className="mt-1 text-xs text-muted">{t.note}</p>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

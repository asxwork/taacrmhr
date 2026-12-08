import Link from "@/components/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, Download, FileUp, Link2, RefreshCw, Sparkles, Upload, UserMinus, Users, XCircle } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { suggestEmployee } from "@/lib/machine-users";
import { cn } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { autoMapUsers, mapMachineUser, syncMachineUsers, unmapMachineUser, uploadMachineLogs, uploadMapping } from "../actions";

export const metadata = { title: "Machine user mapping" };
type SP = { q?: string; show?: string };

/**
 * Machines → Mapping: which machine user is which employee. Current and old (left) employees can both be mapped, so
 * old punches still on the machine land on the right person. Each unmapped user can be mapped right in its row, with
 * the likely employee already picked.
 */
export default async function MachineMappingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const user = await requirePermission("hr.attendance");
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.attendance", "edit") === "all";
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const m = await db.attendanceMachine.findUnique({ where: { id } });
  if (!m) notFound();
  const [users, employees, logCounts] = await Promise.all([
    db.machineUser.findMany({ where: { machineId: id } }),
    db.employee.findMany({ select: { id: true, fullName: true, code: true, status: true, deviceUserId: true }, orderBy: { fullName: "asc" } }),
    db.machineLog.groupBy({ by: ["deviceUserId"], where: { machineId: id }, _count: true }),
  ]);
  const empById = new Map(employees.map((e) => [e.id, e]));
  const current = employees.filter((e) => e.status !== "left"), old = employees.filter((e) => e.status === "left");
  const punches = new Map(logCounts.map((c) => [c.deviceUserId, c._count]));
  const label = (u: (typeof users)[number]) => `${u.name || "No name"} · #${u.deviceUserId}`;
  const byNum = (a: (typeof users)[number], b: (typeof users)[number]) => (Number(a.deviceUserId) || 0) - (Number(b.deviceUserId) || 0) || a.deviceUserId.localeCompare(b.deviceUserId);
  const isMapped = (u: (typeof users)[number]) => !!u.employeeId && empById.has(u.employeeId);
  const q = (sp.q ?? "").trim().toLowerCase();
  const show = sp.show === "current" || sp.show === "left" ? sp.show : "all";
  const allMapped = users.filter(isMapped);
  const leftMapped = allMapped.filter((u) => empById.get(u.employeeId!)!.status === "left").length;
  const mapped = allMapped
    .filter((u) => show === "all" || (show === "left") === (empById.get(u.employeeId!)!.status === "left"))
    .filter((u) => !q || `${empById.get(u.employeeId!)!.fullName} ${empById.get(u.employeeId!)!.code} ${label(u)}`.toLowerCase().includes(q))
    .sort((a, b) => empById.get(a.employeeId!)!.fullName.localeCompare(empById.get(b.employeeId!)!.fullName));
  const unmapped = users.filter((u) => !isMapped(u)).sort((a, b) => (punches.get(b.deviceUserId) ?? 0) - (punches.get(a.deviceUserId) ?? 0) || byNum(a, b));
  const taken = new Set(allMapped.map((u) => u.employeeId!));
  const free = employees.filter((e) => !taken.has(e.id));
  const waiting = unmapped.reduce((s, u) => s + (punches.get(u.deviceUserId) ?? 0), 0);
  const total = users.length, done = allMapped.length;
  const btn = "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium";
  const href = (o: Partial<SP>) => { const p = new URLSearchParams(Object.entries({ q: sp.q, show: show === "all" ? undefined : show, ...o }).filter(([, v]) => v) as [string, string][]); return `/hr/attendance/machines/${id}${p.size ? `?${p}` : ""}`; };
  const empOptions = (mark: boolean) => (
    <>
      <optgroup label="Current employees">{current.map((e) => <option key={e.id} value={e.id}>{e.fullName} · {e.code}{mark && taken.has(e.id) ? " (mapped)" : ""}</option>)}</optgroup>
      {old.length > 0 && <optgroup label="Old employees (left)">{old.map((e) => <option key={e.id} value={e.id}>{e.fullName} · {e.code} (left){mark && taken.has(e.id) ? " (mapped)" : ""}</option>)}</optgroup>}
    </>
  );

  return (
    <>
      <Link href="/hr/attendance/machines" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" /> Machines</Link>
      <PageHeader eyebrow="Machine mapping" title={m.name ?? m.serial} description="Map each person on the machine to their AMS employee once (current or old); their punches then count for that employee, including earlier ones."
        actions={<>
          <a href={`/api/attendance/machine-mapping?machine=${id}`} className={`${btn} border border-line bg-surface hover:bg-canvas`}><Download className="size-4" /> Sample CSV</a>
          {canEdit && m.mode === "pull" && <ActionForm action={syncMachineUsers}><input type="hidden" name="machineId" value={id} /><SubmitButton className="h-9" variant="secondary"><RefreshCw className="size-4" /> Sync users</SubmitButton></ActionForm>}
          {canEdit && <Link href={`/hr/attendance/machines/transfer?from=${id}`} className={`${btn} border border-line bg-surface hover:bg-canvas`}><ArrowRightLeft className="size-4" /> Transfer</Link>}
          {canEdit && <ActionForm action={autoMapUsers}><input type="hidden" name="machineId" value={id} /><SubmitButton className="h-9"><Sparkles className="size-4" /> Auto-map</SubmitButton></ActionForm>}
        </>} />

      {/* Progress and what's waiting */}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="col-span-2 p-4">
          <div className="flex items-baseline justify-between"><p className="text-xs text-muted">Users mapped</p><p className="text-xs text-muted">{total ? Math.round((done / total) * 100) : 0}%</p></div>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{done}<span className="text-base text-muted"> / {total}</span></p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
        </Card>
        <Card className={cn("p-4", unmapped.length && "border-amber-200")}><p className="text-xs text-muted">Not mapped yet</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", unmapped.length ? "text-amber-700" : "text-muted")}>{unmapped.length}</p><p className="text-xs text-muted">{waiting.toLocaleString()} punches waiting</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Old employees mapped</p><p className="mt-1 text-2xl font-semibold tabular-nums">{leftMapped}</p><p className="text-xs text-muted">{old.length} employees have left</p></Card>
      </div>

      {canEdit && (
        <Card className="mb-5 p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Link2 className="size-4 text-muted" /> Map a user</h2>
          <ActionForm action={mapMachineUser} className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"><input type="hidden" name="machineId" value={id} />
            <select name="machineUserId" required defaultValue="" className="input h-10 min-w-0" aria-label="Machine user">
              <option value="" disabled>Machine user…</option>
              {[...users].sort(byNum).map((u) => <option key={u.id} value={u.id}>{label(u)}{isMapped(u) ? ` → ${empById.get(u.employeeId!)!.fullName}` : ""}</option>)}
            </select>
            <select name="employeeId" required defaultValue="" className="input h-10 min-w-0" aria-label="Employee">
              <option value="" disabled>Employee (current or old)…</option>
              {empOptions(true)}
            </select>
            <SubmitButton className="h-10">Map</SubmitButton>
          </ActionForm>
          <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
            <details className="relative">
              <summary className={`${btn} cursor-pointer list-none border border-line hover:bg-canvas`}><Upload className="size-4" /> Upload mapping CSV</summary>
              <div className="absolute left-0 z-20 mt-2 w-80 rounded-xl border border-line bg-surface p-4 shadow-xl">
                <ActionForm action={uploadMapping} className="space-y-3"><input type="hidden" name="machineId" value={id} />
                  <p className="text-xs text-muted">CSV with <b>employee_code</b> and <b>machine_user_id</b>. Old employees&apos; codes work too.</p>
                  <input type="file" name="file" accept=".csv,text/csv" required className="block w-full text-sm" />
                  <SubmitButton className="h-9 w-full">Upload</SubmitButton>
                </ActionForm>
              </div>
            </details>
            <details className="relative">
              <summary className={`${btn} cursor-pointer list-none border border-line hover:bg-canvas`}><FileUp className="size-4" /> Upload machine log file</summary>
              <div className="absolute left-0 z-20 mt-2 w-80 rounded-xl border border-line bg-surface p-4 shadow-xl">
                <ActionForm action={uploadMachineLogs} className="space-y-3"><input type="hidden" name="machineId" value={id} />
                  <p className="text-xs text-muted">The attendance log from the machine&apos;s USB download (attlog.dat / .txt). Mapped users&apos; punches go into attendance; the rest wait here until mapped.</p>
                  <input type="file" name="file" accept=".dat,.txt,.csv" required className="block w-full text-sm" />
                  <SubmitButton className="h-9 w-full">Upload logs</SubmitButton>
                </ActionForm>
              </div>
            </details>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="mr-auto flex items-center gap-2 text-sm font-semibold"><Users className="size-4 text-muted" /> Mapped</h2>
            <div className="flex rounded-lg bg-black/5 p-0.5 text-xs">
              {([["all", "All", done], ["current", "Current", done - leftMapped], ["left", "Old (left)", leftMapped]] as const).map(([k, l, n]) => (
                <Link key={k} href={href({ show: k === "all" ? undefined : k })} className={cn("rounded-md px-2.5 py-1", show === k ? "bg-surface font-medium shadow-xs" : "text-muted hover:text-ink")}>{l} <span className="tabular-nums text-muted">{n}</span></Link>
              ))}
            </div>
            <form action={`/hr/attendance/machines/${id}`}>{show !== "all" && <input type="hidden" name="show" value={show} />}<input name="q" defaultValue={sp.q} placeholder="Search name or code" className="input h-8 w-48 text-sm" aria-label="Search mappings" /></form>
          </div>
          {mapped.length === 0 ? <EmptyState title={done ? "No match" : "Nobody mapped yet"} description={done ? "Try another search or filter." : total ? "Use Auto-map, map users from the list on the right, or upload the sample CSV." : m.mode === "pull" ? "Click Sync users to read the people on the machine." : "Users appear when the machine sends punches, or upload its log file."} /> : (
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted"><tr><th className="px-4 py-2.5">Employee</th><th className="px-4 py-2.5">Machine user</th><th className="px-4 py-2.5 text-right">Punches</th><th className="w-12 px-2 py-2.5" /></tr></thead>
              <tbody className="divide-y divide-line">
                {mapped.map((u) => {
                  const e = empById.get(u.employeeId!)!;
                  const left = e.status === "left";
                  return (
                    <tr key={u.id} className={cn("hover:bg-canvas/40", left && "bg-canvas/30")}>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-2.5">
                          <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold", left ? "bg-slate-200 text-slate-600" : "bg-navy-900 text-white")}>{e.fullName.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                          <span className="min-w-0"><Link href={`/hr/employees/${e.id}`} className={cn("block truncate font-medium hover:underline", left && "text-muted")}>{e.fullName}</Link><span className="text-xs text-muted">{e.code}{left && <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-px text-[10px] font-semibold uppercase text-slate-600">Left</span>}</span></span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5"><span className="font-mono text-xs text-muted">#{u.deviceUserId}</span> {u.name || <span className="text-muted">No name</span>}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-muted">{(punches.get(u.deviceUserId) ?? 0).toLocaleString()}</td>
                      <td className="px-2 py-2 text-right">{canEdit && <form action={unmapMachineUser}><input type="hidden" name="id" value={u.id} /><button title="Remove mapping" aria-label={`Remove mapping for ${e.fullName}`} className="rounded-full p-1 text-muted hover:bg-red-50 hover:text-red-600"><XCircle className="size-5" /></button></form>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>

        <Card className="overflow-hidden xl:sticky xl:top-6">
          <div className="border-b border-line px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><UserMinus className="size-4 text-muted" /> Not mapped yet ({unmapped.length})</h2>
            {unmapped.length > 0 && canEdit && <p className="text-xs text-muted">Most punches first. The likely employee is picked for you; check it and press Map.</p>}
          </div>
          {unmapped.length === 0 ? <p className="px-4 py-8 text-center text-sm text-muted">{total ? "Everyone on this machine is mapped. 🎉" : "No machine users yet."}</p> : (
            <ul className="max-h-[70vh] divide-y divide-line overflow-y-auto">
              {unmapped.map((u) => {
                const guess = suggestEmployee(u, free.filter((e) => e.status !== "left")) ?? suggestEmployee(u, free.filter((e) => e.status === "left"));
                return (
                  <li key={u.id} className="px-4 py-2.5">
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate"><span className="font-mono text-xs text-muted">#{u.deviceUserId}</span> <span className="font-medium">{u.name || "No name"}</span></span>
                      <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-xs tabular-nums text-muted">{(punches.get(u.deviceUserId) ?? 0).toLocaleString()} punches</span>
                    </div>
                    {canEdit && (
                      <ActionForm action={mapMachineUser} className="flex gap-1.5"><input type="hidden" name="machineId" value={id} /><input type="hidden" name="machineUserId" value={u.id} />
                        <select name="employeeId" required defaultValue={guess?.id ?? ""} className={cn("input h-8 min-w-0 flex-1 py-0 text-xs", guess && "border-emerald-300 bg-emerald-50/40")} aria-label={`Employee for machine user ${u.deviceUserId}`}>
                          <option value="" disabled>Choose employee…</option>
                          {empOptions(false)}
                        </select>
                        <SubmitButton className="h-8 px-3 text-xs">Map</SubmitButton>
                      </ActionForm>
                    )}
                    {guess && canEdit && <p className="mt-1 text-[11px] text-emerald-700">Suggested: {guess.fullName}{guess.status === "left" ? " (left)" : ""}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

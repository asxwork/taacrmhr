import Link from "@/components/link";
import { headers } from "next/headers";
import { format, formatDistanceToNow } from "date-fns";
import { ArrowRightLeft, CheckCircle2, Cpu, Fingerprint, KeyRound, Network, Users, Pencil, Plus, Power, RefreshCw, Route, Trash2, X } from "lucide-react";
import { db } from "@/lib/db";
import { requirePermission, scopeFor } from "@/lib/permissions";
import { MACHINE_TIME_ZONES } from "@/lib/attendance-shared";
import { cn } from "@/lib/utils";
import { Card, EmptyState, PageHeader } from "@/components/ui";
import { AutoRefresh } from "@/components/auto-refresh";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { deleteMachine, saveMachine, setMachineActive, syncMachineNow, updateMachine } from "./actions";

export const metadata = { title: "Attendance machines" };

type SP = { show?: string; new?: string; edit?: string };

/**
 * Attendance → Machines, laid out like ResourceInn: Machines / Logs tabs, a table with All / Active / Inactive, and a
 * Create / Edit form in the same sections (machine information, connection, routing, authentication).
 */
export default async function MachinesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission("hr.attendance");
  const sp = await searchParams;
  const canEdit = user.isSuperAdmin || scopeFor(user, "hr.attendance", "edit") === "all";
  const h = await headers();
  const appHost = (process.env.APP_URL ? new URL(process.env.APP_URL).host : h.get("x-forwarded-host") ?? h.get("host") ?? "your-domain.com").replace(/:\d+$/, "");
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const [machines, branches, userCounts, mappedCounts, todayCounts] = await Promise.all([
    db.attendanceMachine.findMany({ orderBy: [{ status: "asc" }, { createdAt: "asc" }] }),
    db.branch.findMany({ where: { active: true }, select: { id: true, name: true, address: true }, orderBy: { name: "asc" } }),
    db.machineUser.groupBy({ by: ["machineId"], _count: true }),
    db.machineUser.groupBy({ by: ["machineId"], where: { employeeId: { not: null } }, _count: true }),
    db.machineLog.groupBy({ by: ["machineId"], where: { at: { gte: dayStart } }, _count: true }),
  ]);
  const usersOf = (id: string) => userCounts.find((c) => c.machineId === id)?._count ?? 0;
  const mappedOf = (id: string) => mappedCounts.find((c) => c.machineId === id)?._count ?? 0;
  const todayOf = (id: string) => todayCounts.find((c) => c.machineId === id)?._count ?? 0;
  const online = (d: Date | null) => !!d && Date.now() - d.getTime() < 15 * 60_000;
  const isActive = (s: string) => s === "approved";
  const show = sp.show === "active" || sp.show === "inactive" ? sp.show : "all";
  const shown = machines.filter((m) => show === "all" || (show === "active") === isActive(m.status));
  const editing = canEdit ? (sp.edit ? machines.find((m) => m.id === sp.edit) ?? null : null) : null;
  const formOpen = canEdit && (sp.new === "1" || !!editing);
  const counts = { all: machines.length, active: machines.filter((m) => isActive(m.status)).length, inactive: machines.filter((m) => !isActive(m.status)).length };

  return (
    <>
      {!formOpen && <AutoRefresh seconds={30} />}
      <PageHeader title="Machines" description="Manage attendance machines from one place." actions={canEdit ? (<>
        <Link href="/hr/attendance/machines/transfer" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-surface px-4 text-sm font-medium hover:bg-canvas"><ArrowRightLeft className="size-4" /> Transfer employees</Link>
        <Link href="/hr/attendance/machines?new=1" scroll={false} className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-navy-900 px-4 text-sm font-medium text-white hover:bg-navy-800"><Plus className="size-4" /> Create</Link>
      </>) : undefined} />

      {machines.length > 0 && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([
            ["Machines", `${counts.active} active`, machines.length, ""],
            ["Online now", "read in the last 15 min", machines.filter((m) => online(m.lastSeenAt)).length, "text-emerald-700"],
            ["Punches today", "across all machines", todayCounts.reduce((a, c) => a + c._count, 0), "text-sky-700"],
            ["Users not mapped", "punches wait until mapped", machines.reduce((a, m) => a + usersOf(m.id) - mappedOf(m.id), 0), machines.some((m) => usersOf(m.id) > mappedOf(m.id)) ? "text-amber-700" : "text-muted"],
          ] as const).map(([l, sub, v, tone]) => <Card key={l} className="p-4"><p className="text-xs text-muted">{l}</p><p className={cn("mt-1 text-2xl font-semibold tabular-nums", tone)}>{v}</p><p className="text-xs text-muted">{sub}</p></Card>)}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-1">
        {([["all", "All"], ["active", "Active"], ["inactive", "Inactive"]] as const).map(([k, l]) => (
          <Link key={k} href={k === "all" ? "/hr/attendance/machines" : `/hr/attendance/machines?show=${k}`} className={cn("inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm", show === k ? "bg-navy-900 font-medium text-white" : "text-muted hover:bg-canvas hover:text-ink")}>
            {l}<span className={cn("rounded-full px-1.5 text-xs tabular-nums", show === k ? "bg-white/20" : "bg-black/5")}>{counts[k]}</span>
          </Link>
        ))}
        <Link href="/hr/attendance/logs/machine" className="ml-auto text-sm text-muted hover:text-ink">Raw punches →</Link>
        <Link href="/hr/attendance/logs/fetches" className="ml-3 text-sm text-muted hover:text-ink">Fetch history →</Link>
      </div>

      {shown.length === 0 ? (
        <Card><EmptyState title={machines.length ? "No machines here" : "No machines yet"} description={machines.length ? "Try the All tab." : "Click Create and enter the machine's public IP and port (usually 4370), like in ResourceInn."} /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((m) => {
            const branch = branches.find((b) => b.id === m.branchId);
            const on = online(m.lastSeenAt);
            const nUsers = usersOf(m.id), nMapped = mappedOf(m.id);
            const iconBtn = "flex size-8 items-center justify-center rounded-lg text-muted hover:bg-canvas hover:text-ink";
            return (
              <Card key={m.id} className={cn("flex flex-col", !isActive(m.status) && "opacity-75")}>
                <div className="flex items-start gap-3 p-4">
                  <span className={cn("relative flex size-11 shrink-0 items-center justify-center rounded-xl", on ? "bg-emerald-50 text-emerald-700" : "bg-canvas text-muted")}>
                    <Fingerprint className="size-5" />
                    <span className={cn("absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-surface", on ? "bg-emerald-500" : "bg-slate-300")} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/hr/attendance/machines/${m.id}`} className="truncate font-semibold hover:underline">{m.name ?? m.serial}</Link>
                      {m.status === "pending" ? <span className="rounded bg-amber-100 px-1.5 py-px text-[11px] font-semibold text-amber-800">Waiting approval</span> : <span className={cn("rounded px-1.5 py-px text-[11px] font-semibold", isActive(m.status) ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700")}>{isActive(m.status) ? "Active" : "Inactive"}</span>}
                      <span className={cn("text-xs", on ? "text-emerald-700" : "text-muted")}>{on ? "Online" : "Offline"}</span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted">{[branch?.name, "ZKTeco", m.mode === "push" ? `Cloud Server · SN ${m.serial}` : `Direct ${m.host ?? m.ip ?? ""}:${m.port ?? 4370}${m.transport ? ` · ${m.transport.toUpperCase()}` : ""}`].filter(Boolean).join(" · ")}</p>
                  </div>
                  {canEdit && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {m.mode === "pull" && isActive(m.status) && <ActionForm action={syncMachineNow}><input type="hidden" name="id" value={m.id} /><button title="Fetch logs now" aria-label="Fetch logs now" className={iconBtn}><RefreshCw className="size-4" /></button></ActionForm>}
                      <Link href={`/hr/attendance/machines?edit=${m.id}`} scroll={false} title="Edit" aria-label="Edit machine" className={iconBtn}><Pencil className="size-4" /></Link>
                      {m.status === "pending" && <form action={updateMachine}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="status" value="approved" /><button title="Approve" aria-label="Approve machine" className={cn(iconBtn, "text-emerald-600")}><CheckCircle2 className="size-4" /></button></form>}
                      {m.status !== "pending" && <form action={setMachineActive}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="active" value={isActive(m.status) ? "0" : "1"} /><button title={isActive(m.status) ? "Make inactive" : "Make active"} aria-label={isActive(m.status) ? "Make inactive" : "Make active"} className={iconBtn}><Power className="size-4" /></button></form>}
                      {user.isSuperAdmin && <form action={deleteMachine}><input type="hidden" name="id" value={m.id} /><button title="Delete" aria-label="Delete machine" className={cn(iconBtn, "hover:text-red-600")}><Trash2 className="size-4" /></button></form>}
                    </div>
                  )}
                </div>
                <dl className="grid grid-cols-3 gap-px border-y border-line bg-line text-sm">
                  <div className="bg-surface px-4 py-2.5"><dt className="text-[11px] uppercase tracking-wide text-muted">Last read</dt><dd className="truncate font-medium">{m.lastSeenAt ? formatDistanceToNow(m.lastSeenAt, { addSuffix: true }) : "Never"}</dd></div>
                  <div className="bg-surface px-4 py-2.5"><dt className="text-[11px] uppercase tracking-wide text-muted">Today</dt><dd className="font-medium tabular-nums">{todayOf(m.id)} punches</dd></div>
                  <div className="bg-surface px-4 py-2.5"><dt className="text-[11px] uppercase tracking-wide text-muted">Total</dt><dd className="font-medium tabular-nums">{m.punches.toLocaleString("en-PK")}</dd></div>
                </dl>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div>
                    <div className="mb-1 flex justify-between text-xs"><span className="text-muted">Users mapped to employees</span><span className="font-medium tabular-nums">{nMapped} / {nUsers}</span></div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-canvas"><div className={cn("h-full rounded-full", nUsers && nMapped === nUsers ? "bg-emerald-500" : "bg-amber-400")} style={{ width: `${nUsers ? (nMapped / nUsers) * 100 : 0}%` }} /></div>
                  </div>
                  {m.lastError && m.mode === "pull" && <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-xs text-red-700">Last fetch {m.lastSyncAt ? format(m.lastSyncAt, "d MMM h:mm a") : ""} failed: {m.lastError}</p>}
                  <Link href={`/hr/attendance/machines/${m.id}`} className={cn("mt-auto inline-flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium", nUsers > nMapped ? "bg-amber-50 text-amber-900 hover:bg-amber-100" : "border border-line hover:bg-canvas")}>
                    <Users className="size-4" /> {nUsers > nMapped ? `Map ${nUsers - nMapped} user${nUsers - nMapped === 1 ? "" : "s"} (current or old employees)` : "Employee mapping"}
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <details className="mt-6 rounded-xl border border-line bg-surface">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-sm font-semibold"><Fingerprint className="size-4" /> Help: machine sends to AMS (Cloud Server) instead</summary>
        <div className="border-t border-line px-5 py-4 text-sm">
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">A machine can send to only one Cloud Server. If ResourceInn already uses this setting, don’t change it; use Create (direct IP) instead.</p>
          <ol className="list-decimal space-y-2 pl-5">
            <li>On the machine: <b>Menu → Comm. → Cloud Server Setting</b> (ADMS) → server <span className="font-mono">{appHost}</span>, port 443 (or 80), domain name ON, proxy OFF.</li>
            <li>Restart it. It appears in the table as <b>Waiting</b>; check the serial number and choose <b>Approve</b> from the ⋮ menu.</li>
            <li>Set each employee’s device user ID so their punches count.</li>
          </ol>
        </div>
      </details>

      {formOpen && <MachineForm m={editing} branches={branches} />}
    </>
  );
}

type M = Awaited<ReturnType<typeof db.attendanceMachine.findMany>>[number];

/** Create / Edit dialog with ResourceInn's sections. */
function MachineForm({ m, branches }: { m: M | null; branches: { id: string; name: string; address: string | null }[] }) {
  const row = (label: string, req: boolean, field: React.ReactNode, hint?: string) => (
    <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center sm:gap-4">
      <span className="text-sm font-medium">{label}{req && <span className="text-red-600"> *</span>}</span>
      <div>{field}{hint && <p className="mt-1 text-xs text-muted">{hint}</p>}</div>
    </div>
  );
  const section = (Icon: React.ComponentType<{ className?: string }>, title: string) => <h3 className="mb-1 mt-6 flex items-center gap-2 border-b border-line pb-2 text-sm font-semibold first:mt-0"><Icon className="size-4 text-muted" /> {title}</h3>;
  const push = m?.mode === "push";
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={m ? "Edit machine" : "Create machine"}>
      <Link href="/hr/attendance/machines" scroll={false} className="absolute inset-0 bg-navy-950/40" aria-label="Close" />
      <div className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-2xl sm:max-w-3xl sm:rounded-2xl">
        <header className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-lg font-semibold">Machine <span className="font-normal text-muted">{m ? "Edit" : "Create"}</span></h2>
          <Link href="/hr/attendance/machines" scroll={false} className="rounded-lg p-2 text-muted hover:bg-canvas" aria-label="Close"><X className="size-4" /></Link>
        </header>
        <ActionForm action={saveMachine} successHref="/hr/attendance/machines" className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {m && <input type="hidden" name="id" value={m.id} />}
            {section(Cpu, "Machine information")}
            {row("Company", false, <input value="The Advisor Associates" readOnly className="input bg-canvas/60" aria-label="Company" />)}
            {row("Branch", false, <select name="branchId" defaultValue={m?.branchId ?? ""} className="input"><option value="">—</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>)}
            {row("Location", false, <input name="location" defaultValue={m?.location ?? ""} placeholder={branches[0]?.address ?? "Office address"} className="input" />)}
            {row("Time zone", true, <select name="timeZone" defaultValue={m?.timeZone ?? "Asia/Karachi"} className="input">{MACHINE_TIME_ZONES.map((t) => <option key={t}>{t}</option>)}</select>)}
            {row("Machine name", true, <input name="name" required defaultValue={m?.name ?? ""} placeholder="e.g. TAA-DHA" className="input" />)}
            {row("Machine type", true, <select name="type" defaultValue="zkteco" className="input"><option value="zkteco">ZKTeco (K40, K50, F18, iClock, MB…)</option></select>)}
            {row("Integration method", false, <p className="text-sm">{push ? "Push" : "Pull"} <span className="block text-xs text-muted">Set automatically from the deployment mode below.</span></p>)}

            {section(Network, "Connection configuration")}
            {row("Machine IP", !push, <input name="host" required={!push} defaultValue={m?.host ?? ""} placeholder="Public IP, e.g. 154.57.213.75" className="input font-mono" />, "Used only for pull (direct) machines. The office router must forward this port to the machine.")}
            {row("Machine port", !push, <input name="port" type="number" defaultValue={m?.port ?? 4370} className="input w-32" />)}

            {section(Route, "Integration routing")}
            {row("Deployment mode", true, (
              <select name="mode" defaultValue={push ? "push" : "pull"} className="input">
                <option value="pull">Direct: AMS connects to the machine (like ResourceInn)</option>
                <option value="push">Cloud Server: the machine sends to AMS</option>
              </select>
            ), "Direct works alongside ResourceInn: AMS only reads punches and changes nothing on the machine.")}

            {section(KeyRound, "Authentication")}
            <label className="flex items-center gap-3 py-2 text-sm font-medium">
              <input type="checkbox" name="requiresAuth" defaultChecked={m?.requiresAuth || !!m?.commKeyEnc} className="peer size-4 accent-navy-900" /> Machine requires authentication
              <span className="hidden text-xs font-normal text-muted sm:inline">(a Comm Key / Comm Password is set on the machine)</span>
            </label>
            {row("Comm Key", false, <input name="commKey" inputMode="numeric" autoComplete="off" placeholder={m?.commKeyEnc ? "•••••• (saved, type to change)" : "Numbers only, e.g. 123456"} className="input w-56" />, "Only when the box above is ticked. Read it on the machine: Menu → Comm. → Connection (or Security) → Comm Key. Unticked = no password (key 0), like ResourceInn.")}
          </div>
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-3">
            <Link href="/hr/attendance/machines" scroll={false} className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-sm hover:bg-canvas">Cancel</Link>
            <SubmitButton>{push ? "Save" : "Save & test connection"}</SubmitButton>
          </footer>
        </ActionForm>
      </div>
    </div>
  );
}

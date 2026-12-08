// Machines → Transfer: copy or move an employee's enrollment from one attendance machine to another (ResourceInn
// "Transfer employee"). Push (cloud/ADMS) machines get commands queued here and pick them up on their next poll of
// /iclock/getrequest, answering on /iclock/devicecmd. Direct-connection machines are written to straight away.
import { db } from "./db";
import { deletePullUsers, writePullUsers } from "./attendance-machine";

const clean = (s: string | null | undefined) => (s ?? "").replace(/[\t\r\n]/g, " ").trim();

/** Adds a command to a push machine's queue. */
export async function queueCommand(machineId: string, cmd: string, transferId?: string | null) {
  const last = await db.machineCommand.findFirst({ where: { machineId }, orderBy: { seq: "desc" }, select: { seq: true } });
  return db.machineCommand.create({ data: { machineId, seq: (last?.seq ?? 0) + 1, cmd, transferId: transferId ?? null } });
}

/** Commands for the machine's poll, in ZKTeco's "C:<id>:<command>" form (empty = nothing to do). */
export async function nextCommands(machineId: string) {
  // A command sent but never answered (machine restarted) is sent again after 10 minutes.
  const stale = new Date(Date.now() - 10 * 60_000);
  const list = await db.machineCommand.findMany({
    where: { machineId, OR: [{ status: "pending" }, { status: "sent", sentAt: { lt: stale } }] },
    orderBy: { seq: "asc" }, take: 20,
  });
  if (!list.length) return "";
  await db.machineCommand.updateMany({ where: { id: { in: list.map((c) => c.id) } }, data: { status: "sent", sentAt: new Date() } });
  return list.map((c) => `C:${c.seq}:${c.cmd}`).join("\n");
}

/** The machine's answers ("ID=12&Return=0&CMD=DATA", one per line). Return 0 or more = done. */
export async function ackCommands(machineId: string, body: string) {
  const touched = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    const p = new URLSearchParams(line.trim());
    const seq = Number(p.get("ID")), ret = Number(p.get("Return") ?? "0");
    if (!Number.isFinite(seq) || !p.has("ID")) continue;
    const c = await db.machineCommand.findFirst({ where: { machineId, seq } });
    if (!c) continue;
    const okay = Number.isFinite(ret) && ret >= 0;
    await db.machineCommand.update({ where: { id: c.id }, data: { status: okay ? "done" : "failed", result: line.slice(0, 190), doneAt: new Date() } });
    if (c.transferId) touched.add(c.transferId);
  }
  for (const id of touched) await settleTransfer(id);
}

/** A transfer is done once every command for it was carried out; failed if the machine refused one. */
async function settleTransfer(id: string) {
  const cmds = await db.machineCommand.findMany({ where: { transferId: id }, select: { status: true, cmd: true } });
  // The fingerprint request is answered by the machine uploading the prints, not by a result code that matters.
  const real = cmds.filter((c) => !c.cmd.startsWith("DATA QUERY"));
  if (real.some((c) => c.status === "failed")) await db.machineTransfer.update({ where: { id }, data: { status: "failed", note: "The machine refused the change.", doneAt: new Date() } });
  else if (real.length && real.every((c) => c.status === "done")) await db.machineTransfer.updateMany({ where: { id, status: "pending" }, data: { status: "done", doneAt: new Date() } });
}

/**
 * Fingerprints a push machine uploaded after we asked for them (OPERLOG "FP PIN=…" lines, or BIODATA on newer
 * firmware) are passed on to the push machines the employee is being transferred to.
 */
export async function forwardFingerprints(machineId: string, body: string) {
  const prints = body.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^(FP|BIODATA) PIN=/.test(l));
  if (!prints.length) return 0;
  const since = new Date(Date.now() - 2 * 86_400_000);
  const open = await db.machineTransfer.findMany({ where: { fromMachineId: machineId, createdAt: { gte: since } } });
  let n = 0;
  for (const line of prints) {
    const pin = line.match(/PIN=([^\t]+)/)?.[1]?.trim();
    const t = open.find((x) => x.deviceUserId === pin);
    if (!t) continue;
    const target = await db.attendanceMachine.findUnique({ where: { id: t.toMachineId }, select: { mode: true } });
    if (target?.mode === "pull") continue;
    const [kind, ...rest] = line.split(" ");
    await queueCommand(t.toMachineId, `DATA UPDATE ${kind === "FP" ? "FINGERTMP" : "BIODATA"} ${rest.join(" ")}`, t.id);
    n++;
  }
  return n;
}

type MU = { deviceUserId: string; name: string | null; cardNo: string | null; role: number | null; employeeId: string | null };

/**
 * Copies machine users to another machine (and optionally removes them from the first). Returns one line per person.
 * The machine user ID stays the same, so punches on both machines land on the same employee.
 */
export async function transferMachineUsers(opts: { fromId: string; toId: string; users: MU[]; remove: boolean; userId: string }) {
  const [from, to] = await Promise.all([
    db.attendanceMachine.findUnique({ where: { id: opts.fromId } }),
    db.attendanceMachine.findUnique({ where: { id: opts.toId } }),
  ]);
  if (!from || !to) throw new Error("Machine not found.");
  if (from.id === to.id) throw new Error("Choose a different machine to transfer to.");
  if (to.status === "blocked") throw new Error(`${to.name ?? to.serial} is blocked.`);
  if (to.mode === "pull" && !to.host) throw new Error(`${to.name ?? to.serial} has no address to connect to.`);

  const onTarget = await db.machineUser.findMany({ where: { machineId: to.id } });
  const results: { name: string; ok: boolean; note: string }[] = [];
  const go: { mu: MU; transferId: string }[] = [];
  for (const mu of opts.users) {
    const name = mu.name || `#${mu.deviceUserId}`;
    const sameId = onTarget.find((u) => u.deviceUserId === mu.deviceUserId);
    if (sameId?.employeeId && mu.employeeId && sameId.employeeId !== mu.employeeId) { results.push({ name, ok: false, note: `ID ${mu.deviceUserId} is already someone else on that machine.` }); continue; }
    const other = mu.employeeId ? onTarget.find((u) => u.employeeId === mu.employeeId && u.deviceUserId !== mu.deviceUserId) : null;
    if (other) { results.push({ name, ok: false, note: `Already on that machine as #${other.deviceUserId}.` }); continue; }
    const t = await db.machineTransfer.create({ data: { employeeId: mu.employeeId, deviceUserId: mu.deviceUserId, name: mu.name, fromMachineId: from.id, toMachineId: to.id, removeFromSource: opts.remove, createdById: opts.userId } });
    go.push({ mu, transferId: t.id });
  }

  // 1) Ask a push source for its fingerprints first, so they can follow the user to a push target.
  if (from.mode !== "pull" && to.mode !== "pull") for (const g of go) await queueCommand(from.id, `DATA QUERY FINGERTMP PIN=${g.mu.deviceUserId}`, g.transferId);

  // 2) Add the users to the target.
  const failed = new Map<string, string>();
  if (to.mode === "pull") {
    const res = await writePullUsers(to.id, go.map((g) => ({ userId: g.mu.deviceUserId, name: clean(g.mu.name), role: g.mu.role ?? 0, cardNo: g.mu.cardNo ?? "" }))).catch((e: Error) => Object.fromEntries(go.map((g) => [g.mu.deviceUserId, connectionNote(e)])));
    for (const [id, err] of Object.entries(res)) if (err) failed.set(id, err);
  } else {
    for (const g of go) {
      const card = g.mu.cardNo && g.mu.cardNo !== "0" ? g.mu.cardNo : "";
      await queueCommand(to.id, `DATA UPDATE USERINFO PIN=${g.mu.deviceUserId}\tName=${clean(g.mu.name)}\tPri=${g.mu.role === 14 ? 14 : 0}\tPasswd=\tCard=${card}\tGrp=1\tTZ=0000000000000000\tVerify=0`, g.transferId);
    }
  }

  // 3) Remove from the source, only for users that made it onto the target.
  const moved = go.filter((g) => !failed.has(g.mu.deviceUserId));
  if (opts.remove && moved.length) {
    if (from.mode === "pull") {
      const res = await deletePullUsers(from.id, moved.map((g) => g.mu.deviceUserId)).catch((e: Error) => Object.fromEntries(moved.map((g) => [g.mu.deviceUserId, `Added, but not removed from ${from.name ?? from.serial}: ${connectionNote(e)}`])));
      for (const [id, err] of Object.entries(res)) if (err) failed.set(id, err);
    } else for (const g of moved) await queueCommand(from.id, `DATA DELETE USERINFO PIN=${g.mu.deviceUserId}`, g.transferId);
  }

  // 4) Map the user on the target to the same employee, and record the outcome.
  for (const g of go) {
    const err = failed.get(g.mu.deviceUserId);
    const added = !err || err.startsWith("Added,");
    if (added) {
      if (g.mu.employeeId) await db.machineUser.updateMany({ where: { machineId: to.id, employeeId: g.mu.employeeId, deviceUserId: { not: g.mu.deviceUserId } }, data: { employeeId: null } });
      await db.machineUser.upsert({
        where: { machineId_deviceUserId: { machineId: to.id, deviceUserId: g.mu.deviceUserId } },
        update: { name: g.mu.name, cardNo: g.mu.cardNo, role: g.mu.role, ...(g.mu.employeeId ? { employeeId: g.mu.employeeId } : {}) },
        create: { machineId: to.id, deviceUserId: g.mu.deviceUserId, name: g.mu.name, cardNo: g.mu.cardNo, role: g.mu.role, employeeId: g.mu.employeeId },
      });
    }
    const usesQueue = to.mode !== "pull" || (opts.remove && from.mode !== "pull");
    const status = err && !added ? "failed" : usesQueue && !err ? "pending" : err ? "failed" : "done";
    await db.machineTransfer.update({ where: { id: g.transferId }, data: { status, note: err ?? null, ...(status === "pending" ? {} : { doneAt: new Date() }) } });
    results.push({ name: g.mu.name || `#${g.mu.deviceUserId}`, ok: added, note: err ?? (status === "pending" ? "Waiting for the machine to pick it up." : "Done.") });
  }
  return results;
}

function connectionNote(e: Error) {
  return /COMMKEY_/.test(e.message) ? "The machine refused the Comm Key." : /TIMEOUT|ETIMEDOUT|ECONNREFUSED|EHOSTUNREACH/i.test(e.message) ? "Couldn't reach the machine." : e.message.slice(0, 150);
}

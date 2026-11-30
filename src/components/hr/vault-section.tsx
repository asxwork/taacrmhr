import { format } from "date-fns";
import { db } from "@/lib/db";
import type { SessionUser } from "@/lib/auth";
import { vaultAccess, vaultReady } from "@/lib/vault";
import { VaultList } from "./vault-list";

/** The Credentials tab of a profile (no password ever leaves the server here; reveals go through an action). */
export async function VaultSection({ user, emp }: { user: SessionUser; emp: { id: string; userId: string | null; branchId: string | null } }) {
  const [view, add, edit, del] = await Promise.all((["view", "create", "edit", "delete"] as const).map((a) => vaultAccess(user, emp, a)));
  if (!view) return null;
  const [items, logs] = await Promise.all([
    db.employeeCredential.findMany({ where: { employeeId: emp.id }, select: { id: true, title: true, username: true, url: true }, orderBy: { title: "asc" } }),
    db.credentialLog.findMany({ where: { employeeId: emp.id }, orderBy: { at: "desc" }, take: 30 }),
  ]);
  return <VaultList employeeId={emp.id} items={items} canAdd={add} canEdit={edit} canDelete={del} ready={vaultReady()}
    log={logs.map((l) => ({ id: l.id, text: `${l.userName ?? "Someone"} ${l.action} “${l.title ?? "a login"}” · ${format(l.at, "d MMM yyyy, h:mm a")}${l.ip ? ` · ${l.ip}` : ""}` }))} />;
}

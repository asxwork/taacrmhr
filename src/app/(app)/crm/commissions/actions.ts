"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { can, requirePermission, scopeFor } from "@/lib/permissions";
import { parseAmount } from "@/lib/crm-shared";
import { audit } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { str, type FormState } from "@/lib/utils";

const isManager = (u: Awaited<ReturnType<typeof requirePermission>>) => scopeFor(u, "crm.deals", "edit") === "all";
const done = (dealId?: string) => { revalidatePath("/crm/commissions"); revalidatePath("/crm/deals"); if (dealId) revalidatePath(`/crm/deals/${dealId}`); revalidatePath("/finance/entries"); };

/** Managers mark a deal's commission received from the developer / client (or undo it). */
export async function markCommission(fd: FormData) {
  const user = await requirePermission("crm.deals", "edit");
  if (!isManager(user)) return;
  const id = str(fd, "id"), what = str(fd, "what");
  if (what === "received") await db.deal.update({ where: { id }, data: { commissionReceivedAt: new Date() } });
  else if (what === "unreceived") await db.deal.update({ where: { id }, data: { commissionReceivedAt: null } });
  else if (what === "unpaid") {
    const r = await (await import("@/lib/commission-release")).undoRelease(id);
    if ("error" in r) return;
  } else return;
  await audit(user.id, "update", "deal", id, `Commission: ${what}`);
  done(id);
}

/** Release the commission: the agent is paid and the expense is recorded in Finance from the chosen money holder. */
export async function releaseCommissionAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requirePermission("crm.deals", "edit");
  if (!isManager(user)) return { error: "Only managers who see all deals can release commission." };
  if (!user.isSuperAdmin && !can(user, "finance", "create")) return { error: "Releasing records a payment in Finance: you need Finance access to add entries." };
  const dateStr = str(fd, "date");
  const r = await (await import("@/lib/commission-release")).releaseCommission({
    dealId: str(fd, "id"), userId: user.id, amount: parseAmount(str(fd, "amount")), accountId: str(fd, "accountId"),
    date: dateStr ? new Date(`${dateStr}T12:00:00+05:00`) : undefined, note: str(fd, "note").slice(0, 300) || null,
  });
  if ("error" in r) return { error: r.error };
  if (r.agentId && r.agentId !== user.id) await notify(r.agentId, "Commission released", { body: `Your commission for "${r.title}" (Rs ${Math.round(r.amount).toLocaleString("en-PK")}) has been released.`, link: "/crm/commissions" }).catch(() => {});
  await audit(user.id, "update", "deal", str(fd, "id"), `Commission released: Rs ${r.amount} (Finance entry ${r.entryId})`);
  done(str(fd, "id"));
  return { ok: true, message: `Released Rs ${Math.round(r.amount).toLocaleString("en-PK")} and recorded it in Finance.` };
}

import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { RECYCLED } from "@/lib/recycle";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { hideUndo, undoDelete } from "@/app/(app)/settings/recycle-bin/actions";

/**
 * After someone deletes several records at once (bulk delete, delete all, an import that replaced entries…), a bar
 * at the bottom offers Undo for 30 minutes: one click brings the whole lot back from the recycle bin.
 */
export async function UndoBar({ userId }: { userId: string }) {
  const since = new Date(Date.now() - 30 * 60_000);
  const rows = await db.recycleItem.groupBy({ by: ["batchId", "model"], where: { deletedById: userId, restoredAt: null, deletedAt: { gte: since }, batchId: { not: null } }, _count: true, _max: { deletedAt: true } }).catch(() => []);
  const hidden = (await cookies()).get("undo-hide")?.value;
  const last = rows.filter((r) => r._count >= 2 && r.batchId !== hidden).sort((a, b) => +(b._max.deletedAt ?? 0) - +(a._max.deletedAt ?? 0))[0];
  if (!last?.batchId) return null;
  const mins = Math.max(1, Math.round((Date.now() - +(last._max.deletedAt ?? new Date())) / 60_000));
  return (
    <div role="status" className="fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-2xl bg-navy-950 px-4 py-3 text-sm text-white shadow-2xl print:hidden">
      <span className="min-w-0 flex-1">You deleted <b>{last._count.toLocaleString()}</b> {RECYCLED[last.model] ?? last.model} record(s) {mins} min ago.</span>
      <ActionForm action={undoDelete} review={false}><input type="hidden" name="batch" value={last.batchId} /><SubmitButton pendingText="Undoing…">Undo</SubmitButton></ActionForm>
      <form action={hideUndo}><input type="hidden" name="batch" value={last.batchId} /><button type="submit" className="text-xs text-white/70 hover:text-white">Hide</button></form>
    </div>
  );
}

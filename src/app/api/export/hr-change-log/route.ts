import { format } from "date-fns";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { toCsv } from "@/lib/reports";
import { KIND_LABEL, TYPES, loadHrChangeLog, type SP } from "@/lib/hr-change-log";

/** /api/export/hr-change-log — the HR change log as a spreadsheet (Super Admin only). */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user?.isSuperAdmin) return new Response("Not allowed", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams) as SP;
  const { rows, from, to } = await loadHrChangeLog(sp);
  const data = [
    ["When", "Changed by", "What", "Type", "Employee", "Attendance day", "Change", "Before", "After"],
    ...rows.map((r) => [format(r.at, "yyyy-MM-dd HH:mm"), r.who, TYPES.find(([t]) => t === r.type)![1], (KIND_LABEL[r.kind] ?? [r.kind])[0], r.employee ?? "", r.day ? format(r.day, "yyyy-MM-dd") : "", r.summary, r.before ?? "", r.after ?? ""]),
  ];
  await audit(user.id, "export", "auditLog", null, `Downloaded HR change log ${format(from, "d MMM")} – ${format(to, "d MMM yyyy")}`);
  return new Response("\uFEFF" + toCsv(data), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="hr-change-log-${format(from, "yyyy-MM-dd")}-to-${format(to, "yyyy-MM-dd")}.csv"`, "Cache-Control": "no-store" } });
}

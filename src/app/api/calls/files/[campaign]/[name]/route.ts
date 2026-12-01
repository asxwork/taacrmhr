import { getCurrentUser } from "@/lib/auth";
import { importFile } from "@/lib/call-files";

/** Download a file exactly as it was imported into a calling campaign (by its id). Super Admin only. */
export async function GET(_: Request, { params }: { params: Promise<{ campaign: string; name: string }> }) {
  const user = await getCurrentUser();
  if (!user?.isSuperAdmin || user.viewAs) return new Response("Forbidden", { status: 403 });
  const { campaign, name } = await params;
  const f = await importFile(campaign, decodeURIComponent(name));
  if (!f) return new Response("Not found", { status: 404 });
  const type = /\.xlsx$/i.test(f.name) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : /\.xls$/i.test(f.name) ? "application/vnd.ms-excel" : /\.csv$/i.test(f.name) ? "text/csv" : "text/plain; charset=utf-8";
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${f.name.replace(/["\r\n]/g, "")}"`, "Cache-Control": "no-store" } });
}

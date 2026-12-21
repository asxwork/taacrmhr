import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getCurrentUser } from "@/lib/auth";
import { resolveUpload } from "@/lib/files";
import { db } from "@/lib/db";
import { employeeAllows } from "@/lib/hr";
import { can, scopeMatcher } from "@/lib/permissions";

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", gif: "image/gif", heic: "image/heic", webm: "audio/webm", ogg: "audio/ogg", m4a: "audio/mp4", mp3: "audio/mpeg", wav: "audio/wav" };

export async function GET(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const parts = (await params).path;
  if (parts.some((p) => p === ".." || p === "." || p.includes("\\"))) return new Response("Not found", { status: 404 });
  const rel = parts.join("/");
  // Signatures are only shown embedded in the signed letter / document (as images inside the page).
  if (rel.startsWith("signatures/")) return new Response("Not found", { status: 404 });
  // Call recordings are only served by /api/calls/recordings (Super Admin, audited).
  if (rel.startsWith("calls/")) return new Response("Not found", { status: 404 });
  // Lead backups (every phone and email) are downloaded only through /api/lead-backups, by a Super Admin.
  if (rel.startsWith("lead-backups/")) return new Response("Not found", { status: 404 });
  // Imported calling sheets: only through /api/calls/files, by a Super Admin.
  if (rel.startsWith("call-imports/")) return new Response("Not found", { status: 404 });
  // Bitrix backups: only through /api/bitrix-backup, by a Super Admin.
  if (rel.startsWith("bitrix-backups/")) return new Response("Not found", { status: 404 });
  // HR documents (CNIC scans, contracts…) are private: only the employee and people who can see their record.
  if (rel.startsWith("hr/")) {
    const doc = await db.employeeDocument.findUnique({ where: { path: rel }, include: { employee: { select: { userId: true, branchId: true } } } });
    // The employee opens only what HR sent them on request or asked them to sign (HR keeps the rest).
    const own = !!doc && doc.employee.userId === user.id && (doc.requireSign || !doc.verified
      || !!(await db.documentRequest.findFirst({ where: { documentId: doc.id, status: "sent" }, select: { id: true } })));
    if (!doc || !(own || (await employeeAllows(user, doc.employee, "view")))) return new Response("Not found", { status: 404 });
  }
  // Expense receipts: the claimant and people who can see their expenses.
  if (rel.startsWith("expenses/")) {
    const exp = await db.expense.findFirst({ where: { receipt: rel }, include: { employee: { select: { userId: true, branchId: true } } } });
    if (!exp || !(exp.employee.userId === user.id || (can(user, "hr.expenses") && (await scopeMatcher(user, "hr.expenses", "view"))({ ownerId: exp.employee.userId, branchId: exp.employee.branchId })))) return new Response("Not found", { status: 404 });
  }
  // Invoice signatures: people who can see invoices (the client sees them embedded in their own link).
  if (rel.startsWith("invoices/") && !can(user, "invoices")) return new Response("Not found", { status: 404 });
  // Messenger files: only people in that conversation (chat/<threadId>/…).
  if (rel.startsWith("chat/")) {
    if (!(await db.chatMember.findFirst({ where: { threadId: parts[1] ?? "", userId: user.id }, select: { id: true } }))) return new Response("Not found", { status: 404 });
  }
  // Finance bills and receipts: Finance users only (Sir personal ones: Sir personal access).
  if (rel.startsWith("finance/")) {
    const proof = await db.finProof.findFirst({ where: { path: rel }, select: { entry: { select: { personal: true } } } });
    const personal = proof?.entry.personal ?? !!(await db.finEntry.findFirst({ where: { receipt: rel, personal: true }, select: { id: true } }));
    if (!can(user, personal ? "finance.personal" : "finance") && !can(user, "finance.boss")) return new Response("Not found", { status: 404 });
  }
  // Deal papers (CNIC, booking form, agreement): people who can see deals.
  if (rel.startsWith("deals/") && !can(user, "crm.deals")) return new Response("Not found", { status: 404 });
  // Ad payment receipts: the marketing team and Finance.
  if (rel.startsWith("marketing/receipts/") && !can(user, "marketing") && !can(user, "finance")) return new Response("Not found", { status: 404 });
  // Check-in selfies: the person themselves and attendance managers.
  if (rel.startsWith("attendance/")) {
    const punch = await db.attendancePunch.findFirst({ where: { photo: rel }, select: { employee: { select: { userId: true, branchId: true } } } });
    if (!punch || !(punch.employee.userId === user.id || can(user, "hr.attendance"))) return new Response("Not found", { status: 404 });
  }
  // Daily report photos and voice notes (work-reports/<userId>/…): the person, their managers, the Boss.
  if (rel.startsWith("work-reports/") && !(await (await import("@/lib/work-report")).canSeeReportsOf(user, parts[1] ?? ""))) return new Response("Not found", { status: 404 });
  // CVs: recruitment team only.
  if (rel.startsWith("cvs/") && !can(user, "hr.recruitment") && !(await db.employeeDocument.findUnique({ where: { path: rel } }))) return new Response("Not found", { status: 404 });
  const abs = resolveUpload(rel);
  const type = TYPES[(rel.split(".").pop() ?? "").toLowerCase()];
  if (!abs || !type) return new Response("Not found", { status: 404 });
  // ?w=64…1200: a smaller copy of a photo (made once with sharp, kept next to the uploads), much lighter on phones.
  const w = Number(new URL(req.url).searchParams.get("w"));
  if (w && type.startsWith("image/")) {
    // HD: photos shown 400 px and wider get about twice that many pixels, so they're sharp on HD / retina screens.
    const want = w >= 400 ? w * 2 : w;
    const width = [64, 160, 400, 800, 1200, 1600, 2400].find((x) => x >= want) ?? 2400;
    try {
      const thumb = path.join(path.dirname(abs), ".thumbs", `${path.basename(abs)}.${width}.hd.webp`);
      let data = await readFile(thumb).catch(() => null);
      if (!data) {
        const sharp = (await import("sharp")).default;
        data = await sharp(await readFile(abs)).rotate().resize({ width, withoutEnlargement: true }).sharpen({ sigma: 0.6 }).webp({ quality: width >= 800 ? 84 : 80, smartSubsample: true }).toBuffer();
        await mkdir(path.dirname(thumb), { recursive: true }).catch(() => {});
        await writeFile(thumb, data).catch(() => {});
      }
      return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/webp", "Cache-Control": /^(hr|expenses|cvs|attendance)\//.test(rel) ? "private, no-store" : "private, max-age=604800", "X-Content-Type-Options": "nosniff" } });
    } catch { /* fall back to the original */ }
  }
  try {
    const data = await readFile(abs);
    const dl = new URL(req.url).searchParams.get("download");
    // Audio: answer byte ranges, which Safari / iPhone needs to play (and seek) a voice note.
    const range = type.startsWith("audio/") && req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const size = data.length;
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2] || 0));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      return new Response(new Uint8Array(data.subarray(start, end + 1)), { status: 206, headers: { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Cache-Control": "private, max-age=86400" } });
    }
    return new Response(new Uint8Array(data), {
      headers: { ...(dl && { "Content-Disposition": `attachment; filename="${(dl === "1" ? path.basename(abs) : dl).replace(/[^\w. -]/g, "_")}"` }), "Content-Type": type, ...(type.startsWith("audio/") && { "Accept-Ranges": "bytes" }), "Cache-Control": /^(hr|expenses|cvs)\//.test(rel) ? "private, no-store" : "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

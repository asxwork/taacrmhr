"use server";

import { revalidatePath } from "next/cache";
import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { saveUpload, UPLOAD_ROOT } from "@/lib/files";
import { parseJson, QUESTIONS_KEY, type ReportAnswer, type ReportFile } from "@/lib/work-report";
import { str, type FormState } from "@/lib/utils";

const MAX_FILES = 8;

/** A voice note, checked by its content: WebM/Ogg (Chrome, Android), MP4/M4A (iPhone), MP3, WAV. */
async function saveVoice(file: File, dir: string): Promise<{ path: string } | { error: string }> {
  if (file.size > 15_000_000) return { error: "A voice note can be up to 15 MB (about 15 minutes)." };
  const buf = Buffer.from(await file.arrayBuffer());
  const head = buf.subarray(0, 12);
  const ext = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3 ? "webm"
    : head.subarray(0, 4).toString() === "OggS" ? "ogg"
    : head.subarray(4, 8).toString() === "ftyp" ? "m4a"
    : head.subarray(0, 3).toString() === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) ? "mp3"
    : head.subarray(0, 4).toString() === "RIFF" && head.subarray(8, 12).toString() === "WAVE" ? "wav" : null;
  if (!ext) return { error: `${file.name} is not a voice recording.` };
  const rel = path.posix.join(dir, `${Date.now()}-${randomBytes(6).toString("hex")}.${ext}`);
  await mkdir(path.dirname(path.join(UPLOAD_ROOT, rel)), { recursive: true });
  await writeFile(path.join(UPLOAD_ROOT, rel), buf);
  return { path: rel };
}

/** My daily report: what I did, my department's questions, tomorrow's plan, blockers, photos and voice notes. */
export async function saveWorkReport(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.viewAs && !user.viewAs.edit) return { error: "Read-only." };
  const date = str(fd, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick the day." };
  const done = str(fd, "done").slice(0, 5000);
  if (done.length < 5) return { error: "Write what you did today." };
  const answers: ReportAnswer[] = fd.getAll("q").map((q, i) => ({ q: String(q).slice(0, 200), a: String(fd.getAll("a")[i] ?? "").trim().slice(0, 1000) }));

  const existing = await db.workReport.findUnique({ where: { userId_date: { userId: user.id, date } }, select: { files: true } });
  const keep = new Set(fd.getAll("keep").map(String));
  const files: ReportFile[] = parseJson<ReportFile[]>(existing?.files, []).filter((f) => keep.has(f.path));
  const dir = `work-reports/${user.id}`;
  for (const f of fd.getAll("files")) {
    if (!(f instanceof File) || !f.size) continue;
    if (files.length >= MAX_FILES) return { error: `Up to ${MAX_FILES} photos and voice notes per report.` };
    const voice = f.type.startsWith("audio/") || /\.(webm|ogg|m4a|mp3|wav)$/i.test(f.name);
    const r = voice ? await saveVoice(f, dir) : await saveUpload(f, dir, { maxBytes: 20_000_000 });
    if ("error" in r) return { error: r.error };
    files.push({ path: r.path, name: f.name.slice(0, 80) || (voice ? "Voice note" : "Photo"), kind: voice ? "voice" : "photo" });
  }

  const data = {
    done, tomorrow: str(fd, "tomorrow").slice(0, 3000) || null, blockers: str(fd, "blockers").slice(0, 2000) || null,
    answers: answers.some((a) => a.a) ? JSON.stringify(answers) : null, files: files.length ? JSON.stringify(files) : null,
  };
  await db.workReport.upsert({ where: { userId_date: { userId: user.id, date } }, update: data, create: { userId: user.id, date, ...data } });
  // The manager hears when there's something blocking.
  const managerId = (await db.user.findUnique({ where: { id: user.id }, select: { managerId: true } }))?.managerId;
  if (data.blockers && managerId) await (await import("@/lib/notify")).notify(managerId, `${user.name} is blocked`, { body: data.blockers.slice(0, 300), link: `/reports/day-reports?date=${date}&open=${user.id}` }).catch(() => {});
  revalidatePath("/me/report"); revalidatePath("/reports/day-reports");
  return { ok: true, message: "Report saved. Your manager can see it." };
}

/** Super Admin / HR: the questions each department answers on its daily report. */
export async function saveReportQuestions(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const { can } = await import("@/lib/permissions");
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) return { error: "Only Super Admin or HR can change the questions." };
  const out: Record<string, string[]> = {};
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith("dept:")) continue;
    const qs = String(v).split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 8).map((s) => s.slice(0, 200));
    if (qs.length) out[k.slice(5)] = qs;
  }
  await db.setting.upsert({ where: { key: QUESTIONS_KEY }, update: { value: JSON.stringify(out) }, create: { key: QUESTIONS_KEY, value: JSON.stringify(out) } });
  revalidatePath("/me/report");
  return { ok: true, message: "Questions saved." };
}

"use server";

import { revalidatePath } from "next/cache";
import { mkdir, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { saveUpload, UPLOAD_ROOT } from "@/lib/files";
import { parseJson, pkDayRange, QUESTIONS_KEY, TEMPLATES_KEY, type ReportAnswer, type ReportFile } from "@/lib/work-report";
import { connectMailbox, sendAsUser } from "@/lib/user-mail";
import { APP_URL } from "@/lib/notify";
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

/** The written parts of the report from the form (no files). */
function writtenParts(fd: FormData) {
  const done = str(fd, "done").slice(0, 5000);
  const answers: ReportAnswer[] = fd.getAll("q").map((q, i) => ({ q: String(q).slice(0, 200), a: String(fd.getAll("a")[i] ?? "").trim().slice(0, 1000) }));
  return {
    done, answers,
    data: { done, tomorrow: str(fd, "tomorrow").slice(0, 3000) || null, blockers: str(fd, "blockers").slice(0, 2000) || null, answers: answers.some((a) => a.a) ? JSON.stringify(answers) : null },
  };
}

/**
 * My daily report: what I did, my department's questions, tomorrow's plan, blockers, photos and voice notes.
 * "Save" keeps it as a draft (not sent, nobody told); "Send report" sends it to the manager (and by email).
 */
export async function saveWorkReport(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.viewAs && !user.viewAs.edit) return { error: "Read-only." };
  const date = str(fd, "date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick the day." };
  const asDraft = str(fd, "intent") === "draft";
  const { done, answers, data: written } = writtenParts(fd);
  // With a template (numbered list) the notes are optional; without one, say what you did.
  if (!asDraft && !answers.length && done.length < 5) return { error: "Write what you did today." };

  const existing = await db.workReport.findUnique({ where: { userId_date: { userId: user.id, date } }, select: { files: true, draft: true } });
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

  // A sent report stays sent when saved again; a draft becomes sent on "Send report" (sent time = now).
  const draft = asDraft ? (existing ? existing.draft : true) : false;
  const data = { ...written, files: files.length ? JSON.stringify(files) : null, draft, ...(existing?.draft && !draft ? { submittedAt: new Date() } : {}) };
  await db.workReport.upsert({ where: { userId_date: { userId: user.id, date } }, update: data, create: { userId: user.id, date, ...data } });
  revalidatePath("/me/report"); revalidatePath("/reports/day-reports");
  if (draft) return { ok: true, message: "Saved. It isn't sent yet: press Send report when you're done." };
  // The manager hears when there's something blocking.
  const managerId = (await db.user.findUnique({ where: { id: user.id }, select: { managerId: true } }))?.managerId;
  if (data.blockers && managerId) await (await import("@/lib/notify")).notify(managerId, `${user.name} is blocked`, { body: data.blockers.slice(0, 300), link: `/reports/day-reports?date=${date}&open=${user.id}` }).catch(() => {});
  if (fd.get("email") === "1") {
    const r = await emailReport(user.id, user.name, date, { ...data, answers });
    if (r.error) return { ok: true, message: `Report saved, but the email didn't go: ${r.error}` };
    return { ok: true, message: r.sent ? `Report sent and emailed to ${r.sent} ${r.sent === 1 ? "person" : "people"}.` : "Report sent. Email held (testing mode)." };
  }
  return { ok: true, message: "Report sent. Your manager can see it." };
}

/**
 * Auto-save while typing (once every line is filled in): keeps the words safe without sending anything.
 * A new report is saved as a draft; a sent one is just updated. Photos and voice notes are left as they are.
 */
export async function autosaveWorkReport(fd: FormData): Promise<{ at?: string; error?: string }> {
  const user = await requireUser();
  if (user.viewAs && !user.viewAs.edit) return { error: "Read-only." };
  const date = str(fd, "date");
  const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const oldest = new Date(Date.now() + 5 * 3_600_000 - 2 * 86_400_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < oldest) return { error: "This day can't be changed." };
  const { data } = writtenParts(fd);
  await db.workReport.upsert({ where: { userId_date: { userId: user.id, date } }, update: data, create: { userId: user.id, date, ...data, draft: true } });
  return { at: new Date().toISOString() };
}

/** The report by email from the person's own mailbox, to the Super Admins, Boss and their manager. */
async function emailReport(userId: string, name: string, date: string, r: { done: string; tomorrow: string | null; blockers: string | null; answers: ReportAnswer[] }) {
  const [admins, me, todos] = await Promise.all([
    db.user.findMany({ where: { active: true, id: { not: userId }, OR: [{ isSuperAdmin: true }, { roles: { some: { role: { key: "boss" } } } }] }, select: { email: true } }),
    db.user.findUnique({ where: { id: userId }, select: { manager: { select: { email: true, active: true } } } }),
    dayTodos(userId, date),
  ]);
  const to = [...admins.map((a) => a.email), ...(me?.manager?.active ? [me.manager.email] : [])].filter((x): x is string => !!x && x.includes("@"));
  if (!to.length) return { sent: 0, error: "No admin or manager email found." };
  const [y, m, d] = date.split("-");
  const body = [
    `${name} — daily report for ${d}-${m}-${y}`,
    r.answers.map((a, i) => `${i + 1}. ${a.q}: ${a.a || "—"}`).join("\n"),
    r.done && `Notes:\n${r.done}`,
    todos.filter((t) => t.doneAt).length ? `Done today:\n${todos.filter((t) => t.doneAt).map((t) => `✓ ${t.subject}`).join("\n")}` : "",
    todos.filter((t) => !t.doneAt).length ? `Still to do:\n${todos.filter((t) => !t.doneAt).map((t) => `• ${t.subject}`).join("\n")}` : "",
    r.tomorrow && `Plan for tomorrow:\n${r.tomorrow}`,
    r.blockers && `Blocked by:\n${r.blockers}`,
    `Open the report in AMS: ${APP_URL()}/reports/day-reports?date=${date}&open=${userId}`,
  ].filter(Boolean).join("\n\n");
  return sendAsUser(userId, to, `Daily report · ${name} · ${d}-${m}-${y}`, body);
}

/** My to-dos due on a day (Karachi time). */
async function dayTodos(userId: string, date: string) {
  const { start, end } = pkDayRange(date);
  return db.activity.findMany({ where: { ownerId: userId, type: "task", dueAt: { gte: start, lt: end } }, orderBy: { dueAt: "asc" }, select: { subject: true, doneAt: true } });
}

// ── To-do list in the daily report: the person's own tasks (so they also show in Tasks and the calendar) ──
export async function addTodo(fd: FormData) {
  const user = await requireUser();
  if (user.viewAs && !user.viewAs.edit) return { error: "Read-only." };
  const text = String(fd.get("text") ?? "").trim().slice(0, 200);
  const date = String(fd.get("date") ?? "");
  const time = String(fd.get("time") ?? "");
  if (!text) return { error: "Write the to-do." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick the day." };
  // Karachi time → UTC (no time = end of that day).
  const [hh, mm] = /^\d{2}:\d{2}$/.test(time) ? time.split(":").map(Number) : [23, 59];
  const dueAt = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh! - 5, mm!));
  await db.activity.create({ data: { type: "task", subject: text, dueAt, ownerId: user.id, createdById: user.id } });
  revalidatePath("/me/report");
  return {};
}
export async function toggleTodo(id: string) {
  const user = await requireUser();
  const t = await db.activity.findFirst({ where: { id, ownerId: user.id, type: "task" }, select: { doneAt: true } });
  if (!t) return { error: "Not found." };
  await db.activity.update({ where: { id }, data: { doneAt: t.doneAt ? null : new Date() } });
  revalidatePath("/me/report");
  return {};
}
export async function deleteTodo(id: string) {
  const user = await requireUser();
  await db.activity.deleteMany({ where: { id, ownerId: user.id, type: "task", leadId: null, dealId: null } });
  revalidatePath("/me/report");
  return {};
}

// ── My email (Hostinger mailbox) for sending the report ──
export async function saveMailbox(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.viewAs) return { error: "Only the person themselves can connect their email." };
  const email = str(fd, "email").toLowerCase();
  const pass = String(fd.get("password") ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter your email address." };
  if (!pass) return { error: "Enter your email password." };
  const r = await connectMailbox(user.id, email, pass);
  if ("error" in r) return { error: r.error };
  revalidatePath("/me/report");
  return { ok: true, message: `Connected ${email}. Your reports can now be emailed from it.` };
}
export async function removeMailbox() {
  const user = await requireUser();
  await db.userMailbox.deleteMany({ where: { userId: user.id } });
  revalidatePath("/me/report");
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

/** Super Admin / HR: the daily report templates (JSON from the editor). */
export async function saveReportTemplates(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const { can } = await import("@/lib/permissions");
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) return { error: "Only Super Admin or HR can change the templates." };
  let list: unknown;
  try { list = JSON.parse(String(fd.get("templates") ?? "")); } catch { return { error: "Couldn't read the templates." }; }
  if (!Array.isArray(list) || !list.length) return { error: "Keep at least one template." };
  const kinds = new Set(["number", "yesno", "time", "text"]);
  const clean = list.slice(0, 30).map((t, i) => ({
    id: String(t.id || `t${i}`).slice(0, 40), name: String(t.name || "Template").slice(0, 60),
    departments: (Array.isArray(t.departments) ? t.departments : []).map(String).slice(0, 50),
    designations: (Array.isArray(t.designations) ? t.designations : []).map(String).slice(0, 100),
    users: (Array.isArray(t.users) ? t.users : []).map(String).slice(0, 200),
    keywords: (Array.isArray(t.keywords) ? t.keywords : []).map((k: unknown) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 20),
    notes: !!t.notes,
    fields: (Array.isArray(t.fields) ? t.fields : []).filter((f: { label?: string }) => f?.label?.trim()).slice(0, 25).map((f: { label: string; kind?: string; auto?: string; target?: number }) => ({
      label: String(f.label).trim().slice(0, 80), kind: kinds.has(String(f.kind)) ? f.kind : "number",
      ...(f.auto ? { auto: String(f.auto) } : {}), ...(Number(f.target) > 0 ? { target: Math.round(Number(f.target)) } : {}),
    })),
  }));
  await db.setting.upsert({ where: { key: TEMPLATES_KEY }, update: { value: JSON.stringify(clean) }, create: { key: TEMPLATES_KEY, value: JSON.stringify(clean) } });
  await rememberSeen(clean.map((t) => t.id));
  revalidatePath("/me/report"); revalidatePath("/reports/day-reports/questions");
  return { ok: true, message: "Templates saved." };
}

/** Every template id ever saved, so a ready-made one deleted on purpose isn't added back. */
async function rememberSeen(ids: string[]) {
  const { DEFAULT_TEMPLATES } = await import("@/lib/report-templates");
  const key = `${TEMPLATES_KEY}.seen`;
  const cur = new Set<string>(JSON.parse((await db.setting.findUnique({ where: { key } }))?.value ?? "[]") as string[]);
  for (const id of [...ids, ...DEFAULT_TEMPLATES.map((d) => d.id)]) cur.add(id);
  await db.setting.upsert({ where: { key }, update: { value: JSON.stringify([...cur]) }, create: { key, value: JSON.stringify([...cur]) } });
}

/** Who gets which format: give a person one layout (taken off any other), or a custom copy just for them. */
export async function assignReportFormat(fd: FormData) {
  const user = await requireUser();
  const { can } = await import("@/lib/permissions");
  if (!user.isSuperAdmin && !can(user, "hr.employees", "edit")) return;
  const { reportTemplates } = await import("@/lib/work-report");
  const personId = String(fd.get("userId") ?? ""), choice = String(fd.get("templateId") ?? ""), op = String(fd.get("op") ?? "assign");
  const person = await db.user.findUnique({ where: { id: personId }, select: { id: true, name: true } });
  if (!person) return;
  let list = (await reportTemplates()).map((t) => ({ ...t, users: (t.users ?? []).filter((u) => u !== personId) }));
  if (op === "custom") {
    // A copy of their current layout, named for them, that only they get — edit its lines on Report templates.
    const base = list.find((t) => t.id === choice) ?? list.find((t) => t.id === "general") ?? list[0]!;
    const id = `p${Date.now().toString(36)}`;
    const copy = { ...base, id, name: `${person.name}'s report`, departments: [], designations: [], keywords: [], users: [personId] };
    const gi = list.findIndex((t) => t.id === "general");
    list = gi >= 0 ? [...list.slice(0, gi), copy, ...list.slice(gi)] : [...list, copy];
  } else if (choice) list = list.map((t) => (t.id === choice ? { ...t, users: [...(t.users ?? []), personId] } : t));
  await db.setting.upsert({ where: { key: TEMPLATES_KEY }, update: { value: JSON.stringify(list) }, create: { key: TEMPLATES_KEY, value: JSON.stringify(list) } });
  await rememberSeen(list.map((t) => t.id));
  revalidatePath("/reports/day-reports/questions"); revalidatePath("/me/report");
}

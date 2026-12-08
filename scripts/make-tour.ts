// Builds the full video tour (public/tutorials/ams-tour.mp4 + chapters.json + poster) from the narrated guide videos:
// for each chapter, its first two guides that have a video, joined end to end. Run after make-tutorial-videos.ts.
//   npx tsx scripts/make-tour.ts
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { TUTORIALS } from "../src/lib/tutorials";

const DIR = path.resolve("public/tutorials");
const SECTIONS = path.join(DIR, "sections");
/** Chapter order and titles (keys match each tutorial's `chapter`, which decides who may watch which part). */
const CHAPTERS: [string, string][] = [
  ["start", "Getting started"], ["leads", "Leads"], ["lead-page", "Inside a lead"], ["follow-ups", "Follow-ups & tasks"],
  ["deals", "Deals & payments"], ["property", "Contacts & inventory"], ["reports", "Reports"], ["calls", "Calls"],
  ["hr", "HR & employees"], ["attendance", "Attendance"], ["leave", "Leave"], ["payroll", "Payroll"],
  ["myspace", "My Space"], ["profile", "Your profile"], ["admin", "Admin & settings"],
];
const PER_CHAPTER = Number(process.env.PER_CHAPTER ?? 2);

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).toString();
const duration = (f: string) => Number(sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).trim());
const hasAudio = (f: string) => !!sh("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", f]).trim();

const tmp = mkdtempSync(path.join(tmpdir(), "tour-"));
const parts: string[] = [];
const chapters: { key: string; title: string; start: number }[] = [];
let at = 0;
for (const [key, title] of CHAPTERS) {
  const files = TUTORIALS.filter((t) => t.chapter === key).map((t) => path.join(SECTIONS, `${t.key}.mp4`)).filter(existsSync).slice(0, PER_CHAPTER);
  if (!files.length) continue;
  chapters.push({ key, title, start: Math.round(at * 10) / 10 });
  for (const f of files) {
    // Same size, frame rate and sound format for every part (a silent part gets a quiet track), so they join cleanly.
    const out = path.join(tmp, `p${parts.length}.mp4`);
    sh("ffmpeg", ["-v", "error", "-y", "-i", f, ...(hasAudio(f) ? [] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono"]),
      "-vf", "scale=1920:1080,fps=15,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-tune", "stillimage", "-crf", "30", "-g", "300",
      "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "1", "-shortest", out]);
    parts.push(`file '${out}'`);
    at += duration(out);
  }
}
writeFileSync(path.join(tmp, "list.txt"), parts.join("\n"));
const out = path.join(tmp, "tour.mp4");
sh("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", path.join(tmp, "list.txt"), "-c", "copy", "-movflags", "+faststart", out]);
renameSync(out, path.join(DIR, "ams-tour.mp4"));
// Poster: the opening title card, so the player never shows an empty white box before Play.
sh("ffmpeg", ["-v", "error", "-y", "-ss", "1", "-i", path.join(DIR, "ams-tour.mp4"), "-frames:v", "1", "-vf", "scale=1280:-1", "-q:v", "4", path.join(DIR, "ams-tour.jpg")]);
writeFileSync(path.join(DIR, "chapters.json"), JSON.stringify(chapters, null, 1));
rmSync(tmp, { recursive: true, force: true });
console.log(`Tour: ${Math.round(at / 60)} min, ${chapters.length} chapters, ${parts.length} guides. ${JSON.parse(readFileSync(path.join(DIR, "chapters.json"), "utf8")).length} chapters written.`);

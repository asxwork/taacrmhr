"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Mic, Square, X } from "lucide-react";
import { shrink } from "@/components/shrink-photos";
import type { ReportFile } from "@/lib/work-report";

/** Photos and voice notes on the daily report: pick photos, or record a voice note right here (phone or laptop mic). */
export function ReportAttachments({ existing }: { existing: ReportFile[] }) {
  const [kept, setKept] = useState(existing);
  const [added, setAdded] = useState<{ name: string; url: string; voice: boolean }[]>([]);
  const [rec, setRec] = useState<{ r: MediaRecorder; started: number } | null>(null);
  const [secs, setSecs] = useState(0);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // The files chosen so far (browser-only, so made on first use).
  const dt = useRef<DataTransfer | null>(null);
  const store = { get current() { return (dt.current ??= new DataTransfer()); }, set current(v: DataTransfer) { dt.current = v; } };

  useEffect(() => { if (!rec) return; const t = setInterval(() => setSecs(Math.round((Date.now() - rec.started) / 1000)), 500); return () => clearInterval(t); }, [rec]);

  const sync = () => { if (input.current) input.current.files = store.current.files; };
  const addFiles = async (list: FileList | File[]) => {
    // Big phone photos (and iPhone HEIC) are made smaller here, before they're sent.
    const ready = await Promise.all(Array.from(list).map((f) => (f.type.startsWith("image/") && (f.size > 1_500_000 || /hei[cf]/i.test(f.type)) ? shrink(f, 2400).catch(() => f) : f)));
    for (const f of ready) {
      store.current.items.add(f);
      setAdded((a) => [...a, { name: f.name, url: URL.createObjectURL(f), voice: f.type.startsWith("audio/") }]);
    }
    sync();
  };
  const removeAdded = (i: number) => {
    const next = new DataTransfer();
    Array.from(store.current.files).forEach((f, j) => j !== i && next.items.add(f));
    store.current = next; sync();
    setAdded((a) => a.filter((_, j) => j !== i));
  };

  async function start() {
    setErr("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = r.mimeType.split(";")[0] || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
        void addFiles([new File(chunks, `Voice note ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.${ext}`, { type })]);
      };
      r.start(); setSecs(0); setRec({ r, started: Date.now() });
    } catch { setErr("Couldn't use the microphone. Allow it in the browser, or attach a recording instead."); }
  }
  const stop = () => { rec?.r.stop(); setRec(null); };

  return (
    <div className="space-y-2">
      {kept.map((f) => <input key={f.path} type="hidden" name="keep" value={f.path} />)}
      {/* The real field the form sends; filled from the list below. A separate picker so each pick adds to it. */}
      <input ref={input} type="file" name="files" multiple className="hidden" tabIndex={-1} aria-hidden />
      <input ref={picker} type="file" multiple accept="image/*,.heic,.heif,audio/*" className="hidden" onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; if (f.length) void addFiles(f); }} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => picker.current?.click()} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><ImagePlus className="size-4" /> Add photos</button>
        {rec ? (
          <button type="button" onClick={stop} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-sm font-medium text-white"><Square className="size-3.5 fill-current" /> Stop · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</button>
        ) : (
          <button type="button" onClick={start} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm hover:bg-canvas"><Mic className="size-4" /> Record voice note</button>
        )}
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      {(kept.length > 0 || added.length > 0) && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {kept.map((f) => <Item key={f.path} voice={f.kind === "voice"} url={`/api/files/${f.path}`} name={f.name} onRemove={() => setKept((k) => k.filter((x) => x.path !== f.path))} />)}
          {added.map((f, i) => <Item key={f.url} voice={f.voice} url={f.url} name={f.name} fresh onRemove={() => removeAdded(i)} />)}
        </ul>
      )}
    </div>
  );
}

function Item({ voice, url, name, fresh, onRemove }: { voice: boolean; url: string; name: string; fresh?: boolean; onRemove: () => void }) {
  return (
    <li className="flex items-center gap-2 rounded-lg border border-line p-1.5">
      {voice ? <audio controls src={url} className="h-9 min-w-0 flex-1" /> : <><img src={fresh ? url : `${url}?w=160`} alt="" className="size-12 shrink-0 rounded-md object-cover" /><span className="min-w-0 flex-1 truncate text-xs">{name}</span></>}
      <button type="button" onClick={onRemove} aria-label="Remove" className="grid size-7 shrink-0 place-items-center rounded-full text-muted hover:bg-canvas hover:text-red-600"><X className="size-4" /></button>
    </li>
  );
}

/** Read-only: a report's photos and voice notes. */
export function ReportFilesView({ files }: { files: ReportFile[] }) {
  if (!files.length) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">{files.filter((f) => f.kind === "photo").map((f) => <a key={f.path} href={`/api/files/${f.path}`} target="_blank" rel="noopener"><img src={`/api/files/${f.path}?w=400`} alt={f.name} className="size-24 rounded-lg object-cover ring-1 ring-line" /></a>)}</div>
      {files.filter((f) => f.kind === "voice").map((f) => <audio key={f.path} controls preload="none" src={`/api/files/${f.path}`} className="h-10 w-full" />)}
    </div>
  );
}

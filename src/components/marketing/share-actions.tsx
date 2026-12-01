"use client";

import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Share2 } from "lucide-react";
import { ackPost } from "@/app/(app)/marketing/actions";

const btn = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-medium hover:bg-canvas";

/** Open / WhatsApp / Copy / Done for a post in the list (counts towards who engaged). */
export function PostActions({ id, url, title, done }: { id: string; url: string; title: string; done: boolean }) {
  const [copied, setCopied] = useState(false);
  const [isDone, setDone] = useState(done);
  return (
    <div className="flex flex-wrap gap-1.5">
      <a href={url} target="_blank" rel="noreferrer" onClick={() => void ackPost(id, "open")} className={btn}><ExternalLink className="size-3.5" /> Open</a>
      <a href={`https://wa.me/?text=${encodeURIComponent(`${title}\n${url}`)}`} target="_blank" rel="noreferrer" onClick={() => void ackPost(id, "open")} className={`${btn} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}>WhatsApp</a>
      <button type="button" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true))} className={btn}>{copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy"}</button>
      <button type="button" disabled={isDone} onClick={() => { setDone(true); void ackPost(id, "done"); }} className={`${btn} ${isDone ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "bg-navy-900 text-white hover:bg-navy-800"}`}><Check className="size-3.5" /> {isDone ? "Done" : "I've shared it"}</button>
    </div>
  );
}

/** Download / WhatsApp / Share for a library item. Phones share the file itself when they can. */
export function CreativeActions({ title, fileHref, link, fileName }: { title: string; fileHref: string | null; link: string | null; fileName: string }) {
  const [copied, setCopied] = useState(false);
  const absolute = (h: string) => (h.startsWith("http") ? h : `${location.origin}${h}`);
  const share = async () => {
    try {
      if (fileHref && navigator.canShare) {
        const blob = await (await fetch(fileHref)).blob();
        const file = new File([blob], fileName, { type: blob.type });
        if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title, text: title }); return; }
      }
      // Files need an AMS login, so clients get the file itself: on a computer it is saved to attach in WhatsApp.
      if (!link && fileHref) {
        const a = document.createElement("a"); a.href = `${fileHref}${fileHref.includes("?") ? "&" : "?"}download=${encodeURIComponent(fileName)}`; a.click();
        window.open("https://web.whatsapp.com/", "_blank");
        return;
      }
      if (navigator.share) await navigator.share({ title, text: title, url: link! });
      else window.open(`https://wa.me/?text=${encodeURIComponent(`${title}\n${link}`)}`, "_blank");
    } catch { /* cancelled */ }
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {fileHref && <a href={`${fileHref}${fileHref.includes("?") ? "&" : "?"}download=${encodeURIComponent(fileName)}`} download={fileName} className={btn} title="Download"><Download className="size-3.5" /> Save</a>}
      {link && <a href={link} target="_blank" rel="noreferrer" className={btn}><ExternalLink className="size-3.5" /> Open</a>}
      <button type="button" onClick={() => void share()} className={`${btn} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}><Share2 className="size-3.5" /> Share</button>
      {(link || fileHref) && <button type="button" onClick={() => void navigator.clipboard?.writeText(link ?? absolute(fileHref!)).then(() => setCopied(true))} className={btn} title="Copy link">{copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}</button>}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Check, Copy, ImageDown, Loader2, Share2 } from "lucide-react";

/**
 * Copy a report the way it looks: a picture of the dashboard (the element with id `target`) together with the report
 * text, in one copy. Paste into WhatsApp / email / Slack and the picture comes in (apps that only take text get the
 * text). Phones get "Share", which sends the picture with the text as its caption. "Picture" downloads the PNG.
 * Inside the target: [data-snap-hide] is left out of the picture, [data-snap-only] appears only in the picture.
 */
export async function snap(target: string) {
  const el = document.getElementById(target);
  if (!el) throw new Error("nothing to copy");
  const { default: html2canvas } = await import("html2canvas-pro");
  const canvas = await html2canvas(el, {
    scale: 2, useCORS: true, backgroundColor: "#f6f7f9", windowWidth: 1280,
    ignoreElements: (n) => n instanceof HTMLElement && n.dataset.snapHide !== undefined,
    onclone: (doc) => {
      const c = doc.getElementById(target);
      if (!c) return;
      c.style.width = "1180px"; c.style.padding = "28px"; c.style.background = "#f6f7f9";
      c.querySelectorAll<HTMLElement>("[data-snap-only]").forEach((n) => { n.style.display = n.dataset.snapOnly || "block"; });
      // Closed <details> would still be drawn by the renderer: keep only their summary line.
      c.querySelectorAll<HTMLDetailsElement>("details").forEach((d) => { if (!d.open) [...d.children].forEach((k) => { if (k.tagName !== "SUMMARY") k.remove(); }); });
    },
  });
  return new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error("no picture"))), "image/png"));
}

const btn = "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-canvas disabled:opacity-60";

export function CopyReport({ target, text, fileName }: { target: string; text: string; fileName: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "text">("idle");
  const [busyShare, setBusyShare] = useState(false);
  const canShareFiles = typeof navigator !== "undefined" && "canShare" in navigator && window.matchMedia?.("(pointer: coarse)").matches;
  const name = `${fileName.replace(/[^\w\- ]+/g, "").trim() || "report"}.png`;
  const flash = (s: typeof state) => { setState(s); setTimeout(() => setState("idle"), 2200); };

  const download = (blob: Blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  const copy = async () => {
    setState("busy");
    // The picture is made asynchronously; Safari wants the ClipboardItem built inside the click, so it gets a promise.
    const png = snap(target);
    try {
      const html = `<pre style="font-family:inherit;white-space:pre-wrap">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</pre>`;
      await navigator.clipboard.write([new ClipboardItem({
        "image/png": png,
        "text/plain": new Blob([text], { type: "text/plain" }),
        "text/html": new Blob([html], { type: "text/html" }),
      })]);
      flash("done");
    } catch {
      // This browser can't put a picture on the clipboard: copy the text and save the picture instead.
      await navigator.clipboard?.writeText(text).catch(() => {});
      try { download(await png); } catch { /* text only */ }
      flash("text");
    }
  };

  const share = async () => {
    setBusyShare(true);
    try {
      const file = new File([await snap(target)], name, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
      else await navigator.share({ text });
    } catch { /* cancelled */ } finally { setBusyShare(false); }
  };

  return (
    <>
      <button type="button" onClick={copy} disabled={state === "busy"} className={btn} title="Copies a picture of the report and its text">
        {state === "busy" ? <Loader2 className="size-4 animate-spin" /> : state === "idle" ? <Copy className="size-4" /> : <Check className="size-4 text-emerald-600" />}
        {state === "busy" ? "Making picture…" : state === "done" ? "Copied picture + text" : state === "text" ? "Text copied, picture saved" : "Copy report"}
      </button>
      {canShareFiles && (
        <button type="button" onClick={share} disabled={busyShare} className={btn}>
          {busyShare ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />} Share
        </button>
      )}
      <button type="button" onClick={async () => { try { download(await snap(target)); } catch { /* ignore */ } }} className={btn} title="Download the report as a picture">
        <ImageDown className="size-4" /> Picture
      </button>
    </>
  );
}

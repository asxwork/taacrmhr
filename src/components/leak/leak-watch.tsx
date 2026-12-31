"use client";

import { useEffect } from "react";

/** Leak guard: tells AMS when someone copies text or prints on this page (what was copied isn't sent, only how much). */
export function LeakWatch({ leadId, where }: { leadId?: string; where: string }) {
  useEffect(() => {
    let last = 0;
    const send = (kind: "copy" | "print", detail: string) => {
      // At most one event every 3 seconds (a held Ctrl+C counts once).
      if (Date.now() - last < 3000) return;
      last = Date.now();
      void fetch("/api/leak-guard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, leadId, detail }), keepalive: true }).catch(() => {});
    };
    const onCopy = () => send("copy", `${where}: ${String(window.getSelection() ?? "").length} characters`);
    const onPrint = () => send("print", where);
    document.addEventListener("copy", onCopy);
    window.addEventListener("beforeprint", onPrint);
    return () => { document.removeEventListener("copy", onCopy); window.removeEventListener("beforeprint", onPrint); };
  }, [leadId, where]);
  return null;
}

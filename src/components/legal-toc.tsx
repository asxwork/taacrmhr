"use client";

import { useEffect, useState } from "react";

/** "On this page": the policy's headings, built after load (each gets an anchor). */
export function LegalToc() {
  const [items, setItems] = useState<{ id: string; text: string }[]>([]);
  useEffect(() => {
    const hs = [...document.querySelectorAll<HTMLHeadingElement>("#legal h2")];
    hs.forEach((h) => { if (!h.id) h.id = (h.textContent ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); });
    setItems(hs.map((h) => ({ id: h.id, text: h.textContent ?? "" })));
  }, []);
  return (
    <aside className="hidden lg:block">
      <div className="sticky top-6 rounded-2xl bg-surface p-4 shadow-sm ring-1 ring-black/5">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">On this page</p>
        <ul className="space-y-1 text-sm">{items.map((i) => <li key={i.id}><a href={`#${i.id}`} className="block rounded-md px-2 py-1 text-ink/75 hover:bg-canvas hover:text-ink">{i.text}</a></li>)}</ul>
      </div>
    </aside>
  );
}

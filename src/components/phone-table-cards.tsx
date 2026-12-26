"use client";

import { useEffect } from "react";

/**
 * Phones: wide tables inside cards turn each row into a small card ("Label: value" lines) instead of half the
 * columns being cut off. Only tables with 4+ columns and simple rows; a table can opt out with data-no-stack.
 */
export function PhoneTableCards() {
  useEffect(() => {
    if (!window.matchMedia("(max-width: 639px)").matches) return;
    const run = () => {
      for (const t of document.querySelectorAll<HTMLTableElement>("main table:not([data-no-stack]):not([data-stacked])")) {
        const heads = [...t.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr:last-child > th")];
        if (heads.length < 4 || t.closest("[data-no-stack]")) continue;
        const labels = heads.map((h) => (h.textContent ?? "").trim());
        const rows = [...t.querySelectorAll<HTMLTableRowElement>(":scope > tbody > tr")];
        if (rows.some((r) => r.cells.length !== heads.length && r.cells.length > 1)) continue;
        for (const r of rows) [...r.cells].forEach((c, i) => { if (labels[i] && !c.dataset.label) c.dataset.label = labels[i]!; });
        t.dataset.stacked = "";
      }
    };
    run();
    const mo = new MutationObserver(() => run());
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return null;
}

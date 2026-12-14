"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** The page's own search box: the first visible search field in the main area (not the sidebar's global search). */
function pageSearch(): HTMLInputElement | null {
  const main = document.querySelector("main") ?? document.body;
  const boxes = main.querySelectorAll<HTMLInputElement>('input[type="search"], input[name="q"], input[aria-label="Search" i], input[placeholder^="Search" i]');
  for (const el of boxes) if (el.offsetParent !== null && !el.disabled && !el.closest("[role=dialog]")) return el;
  return null;
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Ctrl+K (⌘K on Mac) — or "/" when not typing — jumps to the search box of the page you're on (users, leads,
 * listings, entries…). The box shows the shortcut in its placeholder. Ctrl+E stays the whole-AMS search.
 */
export function PageSearchKey() {
  const path = usePathname();
  useEffect(() => {
    // Show the shortcut in the box (after the page has rendered).
    const t = setTimeout(() => {
      // Phones and tablets have no keyboard shortcut to show.
      if (!window.matchMedia("(pointer: fine)").matches) return;
      const el = pageSearch();
      const hint = isMac() ? "⌘K" : "Ctrl K";
      if (el && !el.placeholder.includes(hint)) el.placeholder = `${el.placeholder || "Search"}  (${hint})`;
    }, 300);
    return () => clearTimeout(t);
  }, [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable=true]");
      const combo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!combo && !slash) return;
      const el = pageSearch();
      if (!el) return;
      e.preventDefault();
      el.focus();
      el.select();
      el.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}

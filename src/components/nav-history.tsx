"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

// Every "←" back arrow in AMS goes to the page you actually came from (in this tab), not a fixed parent page.
// Forms you just saved (/new, ?new, ?edit…) are skipped. With no earlier page (a link opened fresh), the arrow's own
// link is used as before.
const KEY = "ams:nav";
const DRAWER = ["new", "edit", "open", "members", "convert", "correct", "editPunch", "a", "import"];
const skip = (u: string) => {
  const url = new URL(u, "http://x");
  return /\/new$/.test(url.pathname) || DRAWER.some((k) => url.searchParams.has(k)) || url.pathname === "/login";
};
const read = (): string[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as string[]; } catch { return []; } };
const write = (s: string[]) => { try { sessionStorage.setItem(KEY, JSON.stringify(s.slice(-60))); } catch { /* private mode */ } };

/** The page to go back to, or null when this tab has none. */
export function previousPage(): string | null {
  const s = read();
  const here = s.at(-1);
  const herePath = here ? new URL(here, "http://x").pathname : location.pathname;
  for (let i = s.length - 2; i >= 0; i--) {
    const u = s[i]!;
    if (skip(u) || new URL(u, "http://x").pathname === herePath) continue;
    return u;
  }
  return null;
}

export function NavHistory() {
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const url = `${path}${params.toString() ? `?${params}` : ""}`;

  // Record each page; going back to the page before (browser back or our arrow) drops the last one.
  useEffect(() => {
    const s = read();
    if (s.at(-1) === url) return;
    const at = s.lastIndexOf(url);
    if (at >= 0 && at >= s.length - 8 && sessionStorage.getItem(`${KEY}:back`) === url) { write(s.slice(0, at + 1)); sessionStorage.removeItem(`${KEY}:back`); return; }
    if (s.at(-2) === url) { write(s.slice(0, -1)); return; }
    write([...s, url]);
  }, [url]);

  // Any back arrow (a link starting with ← or holding the arrow-left icon): go where you came from.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.dataset.noBack != null) return;
      const isBack = !!a.querySelector("svg.lucide-arrow-left") || /^\s*←/.test(a.textContent ?? "");
      if (!isBack) return;
      // A drawer's "back" (closing it on the same page) keeps its own link.
      const href = a.getAttribute("href") ?? "";
      if (href && new URL(href, location.href).pathname === location.pathname) return;
      const prev = previousPage();
      if (!prev) return;
      e.preventDefault();
      sessionStorage.setItem(`${KEY}:back`, prev);
      router.push(prev);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [router]);
  return null;
}

"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { setMyTheme } from "@/app/(app)/me/actions";

const isDark = () => {
  const t = document.documentElement.dataset.theme;
  return t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
};

/** Dark mode on / off: switches at once, then saves the choice for this person. */
export function ThemeToggle({ className, iconClass = "size-[18px]" }: { className?: string; iconClass?: string }) {
  const [dark, setDark] = useState(false);
  const [, start] = useTransition();
  useEffect(() => setDark(isDark()), []);
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    setDark(!dark);
    start(() => { void setMyTheme(next); });
  };
  const label = dark ? "Dark mode off (light)" : "Dark mode on";
  return (
    <button type="button" onClick={flip} className={className} title={label} aria-label={label} aria-pressed={dark}>
      {dark ? <Sun className={iconClass} /> : <Moon className={iconClass} />}
    </button>
  );
}

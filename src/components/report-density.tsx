"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Report pages get the short, tight layout (globals.css: html[data-report]). */
const REPORT = /(^|\/)(reports?|agent-report|strength)(\/|$)/;

export function ReportDensity() {
  const path = usePathname();
  useEffect(() => {
    const on = REPORT.test(path);
    if (on) document.documentElement.dataset.report = "1";
    else delete document.documentElement.dataset.report;
  }, [path]);
  return null;
}

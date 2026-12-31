"use client";

import { useEffect } from "react";

/**
 * Makes the pressed button count on every form (Approve / Reject, a candidate's stage, Move / Delete…).
 *
 * React adds the pressed button's name and value through a temporary field tied to `form.id`. Most AMS forms have a
 * hidden field called "id", and then `form.id` is that field instead of the form's own id: the temporary field ends
 * up outside the form and the button's value never reaches the server (HR audit, Dec 2026: Reject was saved as
 * Approve). On those forms the value is copied in as a hidden field just before React reads the form.
 */
export function SubmitterFix() {
  useEffect(() => {
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      const btn = e.submitter as HTMLButtonElement | HTMLInputElement | null;
      if (!form || !btn?.name || typeof form.id === "string") return; // React handles forms whose id isn't hidden
      form.querySelectorAll("input[data-submitter-fix]").forEach((el) => el.remove());
      const hidden = document.createElement("input");
      hidden.type = "hidden"; hidden.name = btn.name; hidden.value = btn.value; hidden.dataset.submitterFix = "1";
      form.appendChild(hidden);
      setTimeout(() => hidden.remove(), 0);
    };
    // Capture on the document: runs before React reads the form (React listens lower down, on its root).
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);
  return null;
}

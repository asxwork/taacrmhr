"use client";

import { usePathname, useRouter } from "next/navigation";

import { useActionState, useContext, useEffect, useRef, useState } from "react";
import { AfterSaveContext, flash } from "./after-save";
import { useFormStatus } from "react-dom";
import type { FormState } from "@/lib/utils";
import { buttonClass } from "./ui";
import { reportSlow } from "./nav-progress";

export function SubmitButton({
  children,
  pendingText = "Saving…",
  variant = "primary",
  className,
  name,
  value,
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary" | "danger";
  className?: string;
  /** For forms with two save buttons (e.g. Save / Send): the server reads which one was pressed. */
  name?: string;
  value?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={buttonClass(variant, className)}>
      {pending ? pendingText : children}
    </button>
  );
}

/** True for the error a page loaded before a redeploy gets when it calls a server action that changed. */
export const isStaleDeployment = (e: unknown) =>
  (e as Error)?.name === "UnrecognizedActionError" || /was not found on the server|failed-to-find-server-action|Failed to find Server Action|older or newer deployment/i.test(String((e as Error)?.message ?? ""));

/** A save that throws shows a message on the form instead of replacing the whole page. */
function saveFailed(err: Error & { digest?: string }): FormState {
  if (isStaleDeployment(err)) {
    setTimeout(() => location.reload(), 1500);
    return { error: "AMS was just updated. Reloading the page… then please save again." };
  }
  const msg = err?.message ?? "";
  // The request never reached AMS or the answer never came back: their internet dropped, or AMS was restarting.
  const lost = /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(msg);
  // AMS answered with an error page instead of a save result: it was restarting, too busy, or the upload too big.
  const badReply = /unexpected response was received from the server/i.test(msg);
  const report = (message: string) => void fetch("/api/errors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message, stack: err?.stack, path: location.pathname }) }).catch(() => {});
  if (lost) {
    // Offline: nothing to report (the Speed log shows they were offline). Online: note it, grouped under one line.
    if (navigator.onLine) report(`Connection dropped while saving (their internet, or AMS restarting)`);
    return { error: navigator.onLine ? "The connection dropped while saving. Check your internet and press Save again." : "You're offline. Connect to the internet and press Save again." };
  }
  if (badReply) {
    report(`AMS gave no proper answer to a save (restarting, busy, or upload too big)`);
    return { error: "AMS didn't answer properly (it may have been restarting). Wait a few seconds and press Save again." };
  }
  report(msg || err?.digest || "Save failed");
  return { error: `Couldn't save this${err?.digest ? ` (ref ${err.digest})` : ""}. It has been reported — try again, and if it keeps happening tell your admin.` };
}

/** Form bound to a server action returning FormState; shows the action's error inline. */
export function ActionForm({
  action,
  children,
  className,
  successMessage,
  onSuccess,
  successHref,
  review,
  stayOpen,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  successMessage?: string;
  /** Called after a save that worked (e.g. close a panel). */
  onSuccess?: () => void;
  /** After a save that worked, go here (e.g. close a create dialog back to the list instead of leaving an empty form). */
  successHref?: string;
  /** Show a "Review before saving" step listing what was filled in. Default: on for HR / My Space create forms. */
  review?: boolean;
  /** Inside a drawer: keep it open after saving and just refresh the page under it (e.g. moving people one batch at a time). */
  stayOpen?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const formRef = useRef<HTMLFormElement>(null);
  const confirmed = useRef(false);
  const [reviewing, setReviewing] = useState<[string, string][] | null>(null);
  // Inside a drawer: close it after a save that worked (unless this form says where to go itself).
  const drawerClose = useContext(AfterSaveContext);
  const goTo = successHref ?? (stayOpen ? undefined : drawerClose) ?? undefined;
  const [state, formAction] = useActionState(async (prev: FormState, fd: FormData): Promise<FormState> => {
    const t0 = Date.now();
    try {
      const res = await action(prev, fd);
      const ms = Date.now() - t0;
      if (ms > 4000) reportSlow(`Slow save on ${location.pathname} took ${(ms / 1000).toFixed(1)}s`, location.pathname);
      return res;
    } catch (e) {
      const err = e as Error & { digest?: string };
      if (err?.digest?.startsWith("NEXT_")) throw e; // redirects and not-found are handled by Next
      return saveFailed(err);
    }
  }, undefined);
  const feedback = useRef<HTMLDivElement>(null);
  // React empties a form after its action runs. When the save didn't go through (an error or a "save anyway?"
  // question) everything typed is put back, so nobody has to fill the form in again.
  const typed = useRef<{ el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement; value: string; checked: boolean }[]>([]);
  useEffect(() => {
    if (!(state?.error || state?.confirm)) return;
    const restore = () => {
      for (const t of typed.current) {
        if (!t.el.isConnected) continue;
        if (t.el instanceof HTMLInputElement && (t.el.type === "checkbox" || t.el.type === "radio")) {
          if (t.el.checked !== t.checked) t.el.click();
        } else if (t.el.value !== t.value) {
          const proto = t.el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : t.el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(t.el, t.value);
          t.el.dispatchEvent(new Event(t.el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
        }
      }
    };
    restore();
    const again = setTimeout(restore, 0); // after React's own reset, if it lands later
    return () => clearTimeout(again);
  }, [state]);
  // Long forms submit from the bottom: bring the message into view so it is never missed.
  useEffect(() => {
    if (state?.error || state?.confirm) feedback.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [state]);
  useEffect(() => {
    if (!state?.ok) return;
    onSuccess?.();
    if (stayOpen && !successHref) router.refresh();
    if (goTo) {
      const text = state.message ?? successMessage;
      if (text) flash(text);
      router.push(goTo, { scroll: false });
      router.refresh();
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const okMessage = state?.ok ? state.message ?? successMessage : undefined;
  const remember = (form: HTMLFormElement) => {
    typed.current = [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea")]
      .filter((el) => !(el instanceof HTMLInputElement && ["file", "submit", "button", "password"].includes(el.type)) && el.name !== "confirm")
      .map((el) => ({ el, value: el.value, checked: el instanceof HTMLInputElement ? el.checked : false }));
  };
  // The button that was pressed (e.g. Approve / Reject, Local / Intl): its name and value are copied into the form
  // as a hidden field, so the server always gets them (see SubmitterFix: React loses it on forms with an "id" field;
  // a Reject click was saved as Approved, HR audit Dec 2026). The "Confirm & save" step re-sends the same button.
  const lastSubmitter = useRef<HTMLButtonElement | HTMLInputElement | null>(null);
  const keepSubmitter = (form: HTMLFormElement, submitter: HTMLButtonElement | HTMLInputElement | null) => {
    form.querySelectorAll("input[data-submitter], input[data-submitter-fix]").forEach((el) => el.remove());
    if (!submitter?.name) return;
    const hidden = document.createElement("input");
    hidden.type = "hidden"; hidden.name = submitter.name; hidden.value = submitter.value; hidden.dataset.submitter = "1";
    form.appendChild(hidden);
  };
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    const sub = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | HTMLInputElement | null) ?? null;
    if (!confirmed.current) lastSubmitter.current = sub;
    keepSubmitter(e.currentTarget, confirmed.current ? lastSubmitter.current : sub);
    remember(e.currentTarget);
    if (confirmed.current) { confirmed.current = false; return; }
    const items = reviewItems(e.currentTarget);
    const auto = /^\/(hr|me)(\/|$)/.test(pathname) && !e.currentTarget.querySelector('input[type="hidden"][name="id"]') && items.length >= 3;
    if (!(review ?? auto) || !items.length) return;
    e.preventDefault();
    setReviewing(items);
  };
  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className={className}>
      {reviewing && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:items-center" onMouseDown={(ev) => ev.target === ev.currentTarget && setReviewing(null)}>
          <div role="dialog" aria-modal="true" aria-label="Review before saving" className="my-6 w-full max-w-lg rounded-2xl bg-surface shadow-2xl">
            <div className="border-b border-line px-5 py-3.5"><h2 className="font-display text-lg font-semibold">Review before saving</h2><p className="text-sm text-muted">Check everything is right, then confirm.</p></div>
            <dl className="max-h-[60vh] divide-y divide-line overflow-y-auto px-5">
              {reviewing.map(([k, v], i) => <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-2 text-sm"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-wrap break-words font-medium">{v}</dd></div>)}
            </dl>
            <div className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
              <button type="button" onClick={() => setReviewing(null)} className={buttonClass("secondary")}>Back to edit</button>
              <button type="button" onClick={() => { confirmed.current = true; setReviewing(null); const sub = lastSubmitter.current; formRef.current?.requestSubmit(sub && sub.isConnected && sub.form === formRef.current ? sub : undefined); }} className={buttonClass("primary")}>Confirm &amp; save</button>
            </div>
          </div>
        </div>
      )}
      {(state?.error || state?.confirm || okMessage) && (
      <div ref={feedback} className="order-last col-span-full w-full basis-full">
      {state?.error && <p role="alert" className="mb-4 rounded-md border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.confirm && (
        <label role="alert" className="mb-4 flex gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          <input type="checkbox" name="confirm" className="mt-0.5 accent-amber-600" />
          <span>{state.confirm}</span>
        </label>
      )}
      {okMessage && <p role="status" className="mb-4 rounded-md border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{okMessage}</p>}
      </div>
      )}
      {children}
    </form>
  );
}

/** What a person filled in, as [label, value] pairs, for the review step (hidden, empty and unticked fields left out). */
function reviewItems(form: HTMLFormElement): [string, string][] {
  const out: [string, string][] = [];
  const seen = new Set<string>();
  const labelOf = (el: HTMLElement & { labels?: NodeListOf<HTMLLabelElement> | null; name?: string; placeholder?: string }) => {
    const l = el.labels?.[0];
    const span = l?.querySelector(":scope > span");
    const own = (span?.textContent || (l && [...l.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ")) || "").trim();
    return (own || el.getAttribute("aria-label") || el.placeholder || el.name || "").replace(/\s*\*$/, "").replace(/\s*\(optional\)$/i, "").trim();
  };
  for (const node of Array.from(form.elements)) {
    const el = node as HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement;
    const type = String(el.type);
    if (!el.name || el.disabled || ["hidden", "submit", "button", "reset"].includes(type) || el.closest("[hidden]")) continue;
    let value = "";
    if (type === "checkbox") { if (!el.checked) continue; value = "Yes"; }
    else if (type === "radio") {
      if (!el.checked || seen.has(el.name)) continue;
      seen.add(el.name);
      const label = el.closest("label")?.textContent?.trim() || el.value;
      const group = el.closest("fieldset")?.querySelector("legend")?.textContent?.trim();
      out.push([group || el.name, label.slice(0, 200)]); continue;
    }
    else if (el.tagName === "SELECT") value = Array.from(el.selectedOptions).filter((o) => o.value).map((o) => o.text).join(", ");
    else if (type === "file") value = Array.from(el.files ?? []).map((f) => f.name).join(", ");
    else if (type === "password") value = el.value ? "••••••" : "";
    else value = el.value.trim();
    if (!value) continue;
    const label = labelOf(el);
    if (type === "checkbox") {
      const box = el.closest("label")?.textContent?.trim();
      out.push([box && box !== label ? box.slice(0, 120) : label, "Yes"]); continue;
    }
    out.push([label || "Field", value.length > 300 ? `${value.slice(0, 300)}…` : value]);
  }
  return out;
}

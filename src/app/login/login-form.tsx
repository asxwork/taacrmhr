"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import { SubmitButton } from "@/components/action-form";
import type { FormState } from "@/lib/utils";

const REMEMBER = "ams.login.email";
const store = { get: () => { try { return localStorage.getItem(REMEMBER) ?? ""; } catch { return ""; } }, set: (v: string) => { try { if (v) localStorage.setItem(REMEMBER, v); else localStorage.removeItem(REMEMBER); } catch {} } };

/** Email and password (show/hide, Caps Lock warning, remember email), then the 6-digit code for two-step accounts. */
export function LoginForm({ action, resetAction, greeting = "Welcome" }: { action: (s: FormState, fd: FormData) => Promise<FormState>; resetAction: (s: FormState, fd: FormData) => Promise<FormState>; greeting?: string }) {
  const [state, formAction] = useActionState(action, undefined);
  const [resetState, resetFormAction] = useActionState(resetAction, undefined);
  const needCode = !!state?.needCode;
  // Kept in state: React resets a form after each submit, and the code step re-sends email and password.
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [remember, setRemember] = useState(true);
  const [forgot, setForgot] = useState(false);
  useEffect(() => { const e = store.get(); if (e) setEmail(e); }, []);
  // After a deploy: a sign-in page left open would send a sign-in the new version doesn't know. It checks the running
  // version every minute and reloads itself while nothing is typed; after an update reload it says so once.
  const [updated, setUpdated] = useState(false);
  const typed = useRef("");
  typed.current = password;
  useEffect(() => {
    try { if (sessionStorage.getItem("ams-updated")) { setUpdated(true); sessionStorage.removeItem("ams-updated"); } } catch {}
    let first: string | null = null;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const build = await fetch("/api/version", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => d?.build as string | undefined).catch(() => undefined);
      if (!build) return;
      if (first === null) { first = build; return; }
      if (build !== first && !typed.current) location.reload();
    };
    void check();
    const t = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, []);
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  // Forgot password: its own screen; after sending, a clear "check your inbox".
  if (forgot && resetState?.message) return (
    <div className="text-center">
      <span className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600"><Mail className="size-7" /></span>
      <h1 className="font-display text-3xl font-semibold tracking-tight">Check your inbox</h1>
      <p className="mx-auto mt-2 max-w-xs text-sm text-muted">{resetState.message}</p>
      <p className="mt-4 text-xs text-muted">No email after a few minutes? Check spam, or ask HR or your admin to reset it for you.</p>
      <button type="button" onClick={() => setForgot(false)} className="mt-8 inline-flex h-11 w-full items-center justify-center rounded-lg bg-navy-900 text-sm font-semibold text-white hover:bg-navy-800">Back to sign in</button>
    </div>
  );
  if (forgot) return (
    <form action={resetFormAction} className="space-y-4">
      <span className="mb-1 flex size-12 items-center justify-center rounded-2xl bg-gold-100 text-gold-700"><KeyRound className="size-6" /></span>
      <h1 className="font-display text-3xl font-semibold tracking-tight">Forgot password?</h1>
      <p className="text-sm text-muted">No problem. Enter your work email and we&apos;ll send you a link to choose a new one. The link works once, for a short time.</p>
      <label className="relative block">
        <span className="sr-only">Email</span>
        <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <input name="email" type="email" required defaultValue={email} placeholder="you@theadvisorassociates.com" className="input h-12 pl-10" />
      </label>
      {resetState?.message && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{resetState.message}</p>}
      {resetState?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{resetState.error}</p>}
      <SubmitButton className="h-12 w-full" pendingText="Sending…"><KeyRound className="size-4" /> Send reset link</SubmitButton>
      <button type="button" onClick={() => setForgot(false)} className="w-full text-center text-sm text-muted hover:text-ink">← Back to sign in</button>
    </form>
  );

  return (
    <form action={(fd) => { store.set(remember ? email.trim() : ""); formAction(fd); }} className="space-y-4">
      <div className="mb-5 lg:mb-6">
        <p className="text-sm font-medium text-gold-600">{greeting}</p>
        <h1 className="font-display text-[1.7rem] font-semibold tracking-tight lg:text-3xl">{needCode ? "One more step" : "Welcome back"}</h1>
        <p className="mt-1 text-sm text-muted lg:mt-1.5">{needCode ? "Enter the 6-digit code from your authenticator app." : "Sign in with your work email to continue."}</p>
      </div>
      {updated && <p role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">AMS was just updated. Please sign in again.</p>}
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Username or email</span>
        <span className="relative block">
          <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus={!needCode && !email} readOnly={needCode} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="e.g. admin or your name" className="input h-12 pl-10" />
        </span>
      </label>
      <label className="block">
        <span className="mb-1.5 flex items-center justify-between text-sm font-medium">Password
          <button type="button" onClick={() => setForgot(true)} className="text-xs font-normal text-navy-900 hover:underline dark:text-gold-300">Forgot password?</button>
        </span>
        <span className="relative block">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input name="password" type={show ? "text" : "password"} autoComplete="current-password" required autoFocus={!needCode && !!email} readOnly={needCode} value={password}
            onChange={(e) => setPassword(e.target.value)} onKeyDown={onKey} onKeyUp={onKey} placeholder="••••••••" className="input h-12 pl-10 pr-12" />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} title={show ? "Hide password" : "Show password"}
            className="absolute right-1.5 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink">
            {show ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
          </button>
        </span>
        {caps && <span className="mt-1.5 block text-xs font-medium text-amber-700">Caps Lock is on</span>}
      </label>
      {needCode && (
        <label className="block">
          <span className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"><ShieldCheck className="size-4 text-emerald-600" /> Authenticator code</span>
          <input name="code" autoComplete="one-time-code" pattern="[0-9 ]{6,7}|[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}" maxLength={9} required autoFocus autoCapitalize="characters" className="input h-12 text-center font-mono text-xl tracking-[0.4em]" placeholder="123456" />
          <span className="mt-1 block text-xs text-muted">From Google Authenticator or Microsoft Authenticator on your phone. Lost your phone? Type one of your backup codes (like 7KQ2-M9XD).</span>
        </label>
      )}
      {!needCode && (
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-navy-900" /> Remember my email on this device
        </label>
      )}
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {!state?.error && state?.message && <p role="status" className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800">{state.message}</p>}
      <SubmitButton className="group h-12 w-full text-base" pendingText="Signing in…">{needCode ? "Verify and sign in" : "Sign in"} <ArrowRight className="size-4 transition group-hover:translate-x-0.5" /></SubmitButton>
    </form>
  );
}

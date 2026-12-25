import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { Download } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentUser } from "@/lib/auth";
import { login, requestPasswordReset } from "./actions";
import { LoginForm } from "./login-form";


export const metadata = { title: "Sign in" };


export default async function LoginPage({ searchParams }: { searchParams: Promise<{ idle?: string; password?: string }> }) {
  const ua = (await headers()).get("user-agent") ?? "";
  const inApp = /AMSApp\//.test(ua);
  // The Windows app (desktop/) is Electron: don't offer the download inside it.
  const inDesktopApp = /Electron\//.test(ua);
  if (await getCurrentUser().catch(() => null)) redirect("/home");
  const sp = await searchParams;
  const reason = sp.idle ? "You were signed out after a period of inactivity." : null;
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Karachi" }).format(new Date()));
  const greeting = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";

  return (
    <AuthShell footer={<>
      {!inApp && <a href="/app/AMS.apk" className="mt-6 flex items-center gap-3 rounded-2xl border border-line bg-canvas/60 p-3 text-sm sm:hidden"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white"><Download className="size-5" /></span><span className="min-w-0 flex-1"><span className="block font-medium text-ink">Get the AMS app</span><span className="block text-xs text-muted">Faster on Android, with notifications</span></span><span className="text-xs font-medium text-navy-900">Install</span></a>}
      {!inApp && !inDesktopApp && <p className="mt-8 hidden text-center sm:block"><a href="/app/AMS-Windows.exe" download className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm text-navy-900 hover:bg-canvas"><Download className="size-4" /> Get the Windows app</a></p>}
    </>}>
      {reason && <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{reason}</p>}
      {sp.password === "set" && <p role="status" className="mb-4 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">Password set. You can sign in now.</p>}
      <LoginForm action={login} resetAction={requestPasswordReset} greeting={greeting} />
    </AuthShell>
  );
}

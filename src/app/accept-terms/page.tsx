import { redirect } from "next/navigation";
import { ScrollText } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { needsTerms, termsSettings } from "@/lib/terms";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { logout } from "../login/actions";
import { acceptTerms } from "./actions";

export const metadata = { title: "Accept the terms" };

/** Shown once (and again after HR updates the terms) before anyone can use AMS. */
export default async function AcceptTerms() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const t = await termsSettings();
  if (!needsTerms(user, t)) redirect("/home");
  const again = user.termsVersion != null;
  return (
    <main className="flex min-h-screen items-start justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-2xl rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-navy-900/10 text-navy-900" aria-hidden><ScrollText className="size-5" /></span>
        <h1 className="font-display text-2xl font-semibold tracking-tight">{t.title}</h1>
        <p className="mt-1 text-sm text-muted">{again ? "The terms have been updated. Please read and accept them to carry on." : `Welcome, ${user.name.split(" ")[0]}. Please read and accept these before you start using AMS.`}</p>
        <div className="mt-5 max-h-[55vh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas/50 p-4 text-sm leading-relaxed" tabIndex={0} aria-label="Terms text">{t.text}</div>
        <ActionForm action={acceptTerms} className="mt-5 space-y-4">
          <input type="hidden" name="version" value={t.version} />
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" name="agree" required className="mt-0.5 accent-navy-900" />
            <span>I have read and accept the terms above.</span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton pendingText="Saving…">Accept and continue</SubmitButton>
          </div>
        </ActionForm>
        <form action={logout} className="mt-3"><button className="text-sm text-muted underline-offset-2 hover:underline">Not now — sign out</button></form>
      </div>
    </main>
  );
}

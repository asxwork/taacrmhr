import Link from "next/link";
import { Briefcase, PhoneCall, ShieldCheck, Target, Wallet } from "lucide-react";
import { isTestSite } from "@/lib/test-site";
import { AuthClock } from "./auth-clock";

const APPS = [
  { icon: Target, name: "CRM", text: "Leads, deals, inventory", tone: "from-sky-500 to-blue-700" },
  { icon: Briefcase, name: "HR & payroll", text: "Attendance, leave, payslips", tone: "from-violet-500 to-fuchsia-700" },
  { icon: Wallet, name: "Finance", text: "Expenses with every bill", tone: "from-emerald-500 to-lime-700" },
  { icon: PhoneCall, name: "Calls", text: "Dialer, campaigns, recordings", tone: "from-rose-500 to-orange-600" },
];
// A quiet skyline along the bottom of the brand panel (heights in %).
const TOWERS = [34, 52, 28, 70, 44, 86, 58, 40, 64, 96, 50, 36, 74, 46, 60, 30, 54];

/** The sign-in / set-password frame: the navy brand panel on the left (desktop), the form on the right. */
export function AuthShell({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <main className="grid min-h-screen grid-cols-1 bg-surface lg:grid-cols-[1.15fr_1fr]">
      <section className="relative hidden overflow-hidden bg-navy-950 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.05] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:44px_44px]" />
        <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 size-[32rem] rounded-full bg-gold-400/20 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 size-[26rem] rounded-full bg-sky-500/10 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex h-56 items-end gap-1.5 px-8 opacity-40">
          {TOWERS.map((h, i) => <span key={i} className="flex-1 rounded-t-sm border-t border-gold-300/40 bg-gradient-to-b from-white/[0.09] to-white/[0.02] [background-image:repeating-linear-gradient(180deg,rgba(245,217,143,.18)_0_2px,transparent_2px_14px)]" style={{ height: `${h}%` }} />)}
        </div>
        <div className="relative flex items-start justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-gold.svg" alt="The Advisor Associates" className="h-16 w-auto" />
          <AuthClock />
        </div>
        <div className="relative max-w-lg">
          <p className="text-sm font-medium uppercase tracking-[0.25em] text-gold-300/90">Advisor Management System</p>
          <p className="mt-3 font-display text-[2.6rem] font-semibold leading-[1.15] text-white">Every client, deal, rupee and team member, <span className="text-gold-300">in one place.</span></p>
          <ul className="mt-10 grid grid-cols-2 gap-3">
            {APPS.map((a) => (
              <li key={a.name} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.05] p-3 backdrop-blur transition hover:border-gold-300/40 hover:bg-white/[0.08]">
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br ${a.tone} shadow-lg shadow-black/30`}><a.icon className="size-5 text-white" /></span>
                <span className="min-w-0"><span className="block text-sm font-medium text-white">{a.name}</span><span className="block truncate text-xs text-white/55">{a.text}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative flex items-center justify-between text-xs text-white/60">
          <span className="uppercase tracking-[0.2em] text-gold-300/80">Pakistan · UAE · KSA</span>
          <span className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1"><ShieldCheck className="size-3.5 text-emerald-400" /> Encrypted sign-in · two-step login</span>
        </div>
      </section>

      {/* Phones & tablets: the brand panel becomes a navy header with a curved edge; the form card rises over it. */}
      <section className="relative overflow-hidden bg-navy-950 px-6 pb-14 pt-[max(1.25rem,env(safe-area-inset-top))] lg:hidden [@media(max-height:620px)]:pb-12">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.05] [background-image:linear-gradient(rgba(255,255,255,.6)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.6)_1px,transparent_1px)] [background-size:36px_36px]" />
        <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-gold-400/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex h-20 items-end gap-1 px-4 opacity-40">
          {TOWERS.map((h, i) => <span key={i} className="flex-1 rounded-t-sm border-t border-gold-300/40 bg-gradient-to-b from-white/[0.09] to-white/[0.02] [background-image:repeating-linear-gradient(180deg,rgba(245,217,143,.18)_0_2px,transparent_2px_10px)]" style={{ height: `${h}%` }} />)}
        </div>
        <div className="relative flex items-start justify-between gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-gold.svg" alt="The Advisor Associates" className="h-10 w-auto" />
          <AuthClock compact />
        </div>
        <p className="relative mt-5 text-[11px] font-medium [@media(max-height:620px)]:hidden uppercase tracking-[0.25em] text-gold-300/90">Advisor Management System</p>
        <p className="relative mt-1.5 font-display text-xl [@media(max-height:620px)]:hidden font-semibold leading-snug text-white">Every client, deal and rupee, <span className="text-gold-300">in one place.</span></p>
      </section>

      <section className="relative -mt-10 flex flex-col rounded-t-[2rem] bg-surface px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 shadow-[0_-12px_30px_-12px_rgba(10,34,60,0.35)] lg:mt-0 lg:rounded-none lg:py-10 lg:shadow-none">
        <span aria-hidden className="mx-auto -mt-4 mb-4 block h-1.5 w-10 rounded-full bg-line lg:hidden" />
        <div className="relative hidden justify-end text-xs text-muted lg:flex"><a href="mailto:?subject=AMS%20sign-in%20help" className="rounded-full border border-line px-3 py-1 hover:bg-canvas hover:text-ink">Need help? Ask HR or your admin</a></div>
        <div className="relative flex flex-1 items-start justify-center lg:items-center lg:py-8">
          <div className="w-full max-w-sm [&_.input]:max-lg:h-13 [&_.input]:max-lg:text-base [&_button[type=submit]]:max-lg:h-13">
            {isTestSite() && <p className="mb-3 inline-block rounded-md bg-fuchsia-700 px-2.5 py-1 text-xs font-semibold text-white">TEST SITE · not the real AMS</p>}
            {children}
            {footer}
            <p className="mt-6 text-center text-xs text-muted lg:hidden">Trouble signing in? <a href="mailto:?subject=AMS%20sign-in%20help" className="font-medium text-navy-900 underline-offset-2 hover:underline">Ask HR or your admin</a></p>
          </div>
        </div>
        <p className="relative mt-8 flex items-center justify-center gap-1.5 text-center text-xs text-muted lg:mt-0"><ShieldCheck className="size-3.5 text-emerald-600 lg:hidden" />© {new Date().getFullYear()} The Advisor Associates · <Link href="/privacy" className="hover:underline">Privacy</Link> · <Link href="/terms" className="hover:underline">Terms</Link></p>
      </section>
    </main>
  );
}

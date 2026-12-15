import { SafeImg } from "./safe-img";
import { DrawerPortal } from "./drawer-portal";
import { AfterSave } from "./after-save";
import Link from "@/components/link";
import { Inbox, X } from "lucide-react";
import { cn, initials } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const buttonBase =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";
const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-navy-900 text-white shadow-sm shadow-navy-950/20 hover:bg-navy-800",
  secondary: "border border-line bg-surface text-ink shadow-xs hover:bg-canvas",
  ghost: "text-muted hover:bg-canvas hover:text-ink",
  danger: "border border-red-200 bg-surface text-red-600 hover:bg-red-50",
};

export function buttonClass(variant: ButtonVariant = "primary", className?: string) {
  return cn(buttonBase, buttonVariants[variant], className);
}

export function Button({
  variant = "primary",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button className={buttonClass(variant, className)} {...props} />;
}

export function LinkButton({
  variant = "primary",
  className,
  ...props
}: React.ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={buttonClass(variant, className)} {...props} />;
}

/** A form on its own page: back link, title, and a card. Opens fast because no list has to load behind it. */
/**
 * Full "Add new" page (Option B): breadcrumb ("Deals / New deal"), title, and the form below it. Forms lay themselves
 * out with FormBody / FormSection / LiveSummary / SaveBar (components/form-kit). `card` keeps a plain form in one card.
 */
export function FormPage({ title, backHref, backLabel, description, card, children }: { title: string; backHref: string; backLabel: string; description?: string; card?: boolean; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("mx-auto", card ? "max-w-3xl" : "max-w-6xl")}>
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px] text-muted print:hidden">
        <Link href={backHref} className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-canvas hover:text-ink">← {backLabel}</Link>
        <span aria-hidden="true">/</span>
        <span className="font-medium text-ink">{title}</span>
      </nav>
      <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[30px]">{title}</h1>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-5">{card ? <Card className="p-5 sm:p-6">{children}</Card> : children}</div>
    </div>
  );
}

export function Field({ label, hint, children, className }: { label: React.ReactNode; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-[13px] font-medium text-ink/85">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card rounded-xl border border-line bg-surface", className)} {...props} />;
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: React.ReactNode; eyebrow?: string }) {
  return (
    <div className="page-header mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-7 sm:gap-4">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-medium uppercase tracking-[0.14em] text-gold-700">{eyebrow}</p>}
        <h1 className="font-display text-[22px] font-semibold leading-tight tracking-tight text-ink sm:text-[30px]">{title}</h1>
        {/* Phones: the description is hidden to bring the content up (the ? in the top bar explains the page). */}
        {description && <p className="mt-1.5 hidden text-sm text-muted sm:block">{description}</p>}
      </div>
      {actions && <div className="page-actions flex max-w-full flex-wrap items-center gap-2 max-sm:w-full">{actions}</div>}
    </div>
  );
}

type Tone = "neutral" | "green" | "amber" | "red" | "navy" | "gold";
const tones: Record<Tone, string> = {
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
  green: "bg-emerald-50 text-emerald-800 border-emerald-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  red: "bg-red-50 text-red-800 border-red-200",
  navy: "bg-navy-900/[0.06] text-navy-900 border-navy-900/15",
  gold: "bg-gold-100 text-gold-700 border-gold-300/70",
};

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold", tones[tone])}>{children}</span>;
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-canvas text-muted" aria-hidden><Inbox className="size-5" /></span>
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Initials, or the person's photo (from their employee profile) when `src` is given. */
export function Avatar({ name, className, src }: { name: string; className?: string; src?: string | null }) {
  return (
    <span className={cn("relative inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-navy-900/8 text-xs font-semibold text-navy-900", className)} title={name}>
      {initials(name)}
      {/* A missing photo hides itself, so the initials show instead of a broken-image icon. */}
      {src && <SafeImg src={src} alt="" className="absolute inset-0 size-full object-cover" />}
    </span>
  );
}

/** Bitrix-style side panel. Opened via a search param; closing navigates to `closeHref`. */
/**
 * Centered pop-up (Finance "add entry", Option C): the page dims behind it, the content scrolls inside it, and on a
 * phone it fills the screen. `top` replaces the title row (e.g. an Expense / Money in / Transfer switch).
 */
export function Dialog({ title, closeHref, top, children, width = "sm:max-w-[640px]" }: { title: string; closeHref: string; top?: React.ReactNode; children: React.ReactNode; width?: string }) {
  return (
    <DrawerPortal>
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto overscroll-contain sm:items-center sm:p-4">
      <Link href={closeHref} scroll={false} aria-label="Close" className="anim-fade fixed inset-0 bg-navy-950/45" />
      <div role="dialog" aria-modal="true" aria-label={title} className={cn("anim-fade relative min-h-full w-full overflow-hidden bg-surface shadow-2xl sm:my-6 sm:min-h-0 sm:rounded-2xl", width)}>
        <div className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <div className="min-w-0">{top ?? <h2 className="font-semibold">{title}</h2>}</div>
          <Link href={closeHref} scroll={false} className="rounded-lg p-2 text-muted hover:bg-canvas hover:text-ink" aria-label="Close"><X className="size-5" /></Link>
        </div>
        <AfterSave href={closeHref}>{children}</AfterSave>
      </div>
    </div>
    </DrawerPortal>
  );
}

export function Drawer({ title, closeHref, children, width = "max-w-lg" }: { title: string; closeHref: string; children: React.ReactNode; width?: string }) {
  // "Salary · Aamir Hussain" → a heading and the person / thing it's about underneath.
  const [head, ...rest] = title.split(" · ");
  return (
    <DrawerPortal>
    <div className="fixed inset-0 z-40 flex justify-end overflow-hidden">
      <Link href={closeHref} scroll={false} aria-label="Close" className="anim-fade absolute inset-0 bg-navy-950/40 backdrop-blur-[2px]" />
      <aside role="dialog" aria-modal="true" aria-label={title} className={cn("drawer anim-slide-right relative flex h-full w-full flex-col bg-surface shadow-2xl sm:rounded-l-2xl", width)}>
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-navy-900 via-navy-700 to-gold-400 sm:rounded-tl-2xl" />
        <header className="flex items-start justify-between gap-3 px-5 pb-4 pt-6 sm:px-7">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold leading-tight tracking-tight">{head}</h2>
            {rest.length > 0 && <p className="mt-0.5 truncate text-sm text-muted">{rest.join(" · ")}</p>}
          </div>
          <Link href={closeHref} scroll={false} className="grid size-9 shrink-0 place-items-center rounded-full border border-line text-muted transition hover:bg-canvas hover:text-ink" aria-label="Close">
            <X className="size-4" />
          </Link>
        </header>
        <div className="mx-5 h-px bg-line sm:mx-7" />
        {/* Forms inside close the drawer after a successful save (and show the message as a toast). */}
        <div className="drawer-body flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-7"><AfterSave href={closeHref}>{children}</AfterSave></div>
      </aside>
    </div>
    </DrawerPortal>
  );
}

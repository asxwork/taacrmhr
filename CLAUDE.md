# AMS — standing rules from the owner

## Apps & features switches (always)
- Every app has a master on/off switch, and every feature inside it its own switch, in
  **Settings → Company → Apps & features** (`src/lib/features.ts`: `APP_SWITCHES` + `FEATURES`).
- When you add a new app: add it to `APP_SWITCHES` and an `app-<key>` entry in `FEATURES` with all its paths.
- When you add a new feature/section to any app: add a `FEATURES` entry with `app: "<app>"` and its paths, so it can be
  switched off on its own. Switched off = gone from every menu, pages show a notice, data kept.
- My Space, Tutorials and Settings stay always on.

## What's new (every release)
- Whenever something staff can see is shipped, add it at the top of `RELEASES` in `src/lib/whats-new.ts`: plain words,
  a "Show me" link, who it's for (`who` + `show`/`feature`) and `check` steps for the Super Admin. Staff see it once as
  a pop-up; Tutorials → What's new keeps the history.

## Emails
- Every email link is a button with the plain link under it ("Button not working? Copy this link…"). With
  `brandedEmail` just put the link on its own line (`Label: https://…`, or a line ending in `:` then the link);
  custom HTML emails use `emailButton()` from `src/lib/email-template.ts`.

## Working rules
- All work goes to the `dev` branch; commits are authored by ASX Labs with no AI attribution lines. Every push to
  `main` makes Hostinger rebuild and restart the live site, so `dev` is merged into `main` twice a day when almost
  nobody is using AMS (about 7 am and 7 pm Pakistan time, by a scheduled task). Only an urgent fix the owner asks for goes straight to `main`
  (then merge `main` back into `dev`).
- Never commit uploaded spreadsheets, CSVs or personal HR data (CNIC, salaries, IBANs) — only code and layouts.
- Hostinger runs `prisma db push` without accept-data-loss: only new nullable/defaulted columns or new tables; no new
  `@unique` on existing tables.
- Forms inside a Drawer close after a successful save (AfterSave context); create dialogs pass `successHref`.
- **Owner's rule (Dec 2026): do NOT push or merge to `main` until the owner says so.** By default not during office
  hours (11 am–2 pm and 3 pm–7 pm Pakistan time): wait for the gap or after 7 pm. But when the owner insists on
  pushing now ("push now", "now", urgent), push straight away — their direct word overrides the office-hours rule. The scheduled
  dev → main deploy is switched off until the owner asks for it back.
- The owner has auto-deployment on push to `main`: don't tell them to press Redeploy. Changes on `dev` go live with
  the next 7 am / 7 pm merge.

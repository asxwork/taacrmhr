// Tutorials (Help page): how to do everything in AMS, in plain steps. `chapter` links a topic to its part of the
// full video tour (public/tutorials/chapters.json). Client-safe.

import { FINANCE_TUTORIALS } from "./tutorials-finance";
import { ADMIN_EXTRA_TUTORIALS } from "./tutorials-admin";
import { NEW_TUTORIALS } from "./tutorials-new";
import { INVENTORY_IMPORT_TUTORIALS, MARKETING_TUTORIALS } from "./tutorials-marketing";

export type Tutorial = {
  key: string;
  group: "Getting started" | "CRM" | "Calls" | "HR" | "Finance" | "Marketing" | "My Space" | "Admin";
  title: string;
  who: string;
  summary: string;
  steps: string[];
  tips?: string[];
  /** Where to try it. Its path also decides which page shows this guide behind the "?" help button. */
  href?: string;
  /** Other pages that show this guide in their "?" help button (paths; a guide matches sub-pages too). */
  paths?: string[];
  /** Video chapter key, if the full tour covers it. */
  chapter?: string;
  /** Who sees this tutorial: people who can view `module` (with `action`), or Super Admins only. None = everyone. */
  module?: string; action?: import("./rbac").Action; superAdmin?: boolean;
};

export const TUTORIAL_GROUPS = ["Getting started", "CRM", "Calls", "HR", "Finance", "Marketing", "My Space", "Admin"] as const;

export const TUTORIALS: Tutorial[] = [
  // ── Getting started
  {
    key: "push", group: "Getting started", title: "Notifications on your phone", who: "Everyone", href: "/notifications",
    summary: "Get AMS notifications on your phone or computer, even when AMS is closed.",
    steps: [
      "On your phone, open AMS in Chrome (Android) — or on iPhone, first tap Share → Add to Home Screen and open AMS from the icon.",
      "Open the bell (Notifications) and tap Turn on, then Allow.",
      "From now on new leads, approvals, matches, kudos and reminders pop up like any other app notification. Tap one to open the page.",
      "Turn it off any time from the same switch. Each phone or computer is turned on separately.",
      "The Notifications page has a tab with an icon for each kind: All, Urgent, CRM, HR, Finance and System.",
      "Profile → Notifications: choose your emails, mute a kind you don't want, and (Super Admins and managers who see all leads) tick Every new lead to get a notification with sound for each new lead from the API, website, Facebook or portals, saying who it went to.",
      "For the sound, keep an AMS tab open, click once anywhere on the page after opening it, and keep Sound on (Profile → Notifications → Sound).",
    ],
    tips: ["Admins switch push on/off for everyone in Settings → Features → Phone push notifications."],
  },
  {
    key: "search", group: "Getting started", title: "Smart search (Ctrl + E)", who: "Everyone", href: "/dashboard",
    summary: "Find anything from one box: people, leads by number or phone, units by what the client wants, and how-tos.",
    steps: [
      "Press Ctrl + E (or tap the search icon on your phone). With the box empty, your apps show as tiles: click one to jump there.",
      "Type a page name, e.g. “my space” or “hr settings”. Under each result you see where it lives (Tutorials › My Space, HR › Payroll › Settings), so pages with the same name are easy to tell apart; apps are tagged App.",
      "Type a name, a lead number like #1234, or a phone number in any format (0300…, +92 300…, 92300…).",
      "Ask for property in plain words, e.g. “3 bed apartment DHA under 2 crore” or “shop for rent 50 lakh” — AMS shows matching available units and a link to all of them.",
      "Type a question like “leave” or “payslip” to get the matching how-to.",
      "Press Enter to open the highlighted result, or Shift + Enter to open it in a new browser tab (Ctrl + click a result does the same).",
    ],
    tips: ["Search only shows what you're allowed to open, and hides phone numbers your role can't see."],
  },
  {
    key: "login-alerts", group: "Getting started", title: "New-device sign-in alerts", who: "Everyone", href: "/profile/security",
    summary: "AMS tells you when your account signs in from a phone or computer it hasn't seen before.",
    steps: [
      "The first time you sign in from a new browser or device, you get a notification (and an email when email is set up) saying which device and when.",
      "If it was you, ignore it.",
      "If it wasn't, change your password straight away (My profile → Security) and tell your admin. Turning on two-step login stops this happening again.",
    ],
  },
  {
    key: "install-iphone", group: "Getting started", title: "Install AMS on your iPhone", who: "Everyone",
    summary: "Put AMS on your iPhone's home screen so it opens like an app, full screen, with no address bar.",
    steps: [
      "Open ams.theadvisorassociates.com in Safari (not Chrome) and sign in.",
      "Tap the Share button (the square with an arrow) at the bottom.",
      "Scroll down and tap “Add to Home Screen”.",
      "Tap “Add” at the top right.",
      "Open AMS from the Advisor icon on your home screen. You stay signed in.",
    ],
  },
  {
    key: "install-android", group: "Getting started", title: "Install AMS on your Android phone", who: "Everyone",
    summary: "Install AMS from Chrome so it opens like an app, full screen, from your home screen.",
    steps: [
      "Open ams.theadvisorassociates.com in Chrome and sign in.",
      "Tap ⋮ at the top right and scroll down the menu.",
      "Tap “Install and create shortcut”.",
      "Tap “Install” (not “Create shortcut”), then “Install” again.",
      "Open AMS from the Advisor icon on your home screen or in the app drawer. You stay signed in.",
    ],
  },
  {
    key: "sign-in", group: "Getting started", title: "Signing in", who: "Everyone", chapter: "start",
    summary: "Sign in with your username, your name or your work email. Your role decides which apps and screens you see.",
    steps: [
      "Open AMS. In “Username or email” type just your username (the part of your email before @, e.g. admin), your name (e.g. Huzaifa Khan), or the full email. Enter your password and press Sign in.",
      "If your administrator gave you a password from a format, AMS asks you to choose your own straight after signing in.",
      "If two-step login is on for you, type the 6-digit code from your authenticator app.",
      "Pick an app on the home screen (CRM, HR, My Space…). If you only have one app, it opens straight away.",
      "Forgot your password? Ask your administrator to reset it in Settings → Users.",
    ],
    tips: ["Some roles can only sign in during working hours. Outside them you'll see an “Outside working hours” page."],
  },
  {
    key: "find-your-way", group: "Getting started", title: "Finding your way around", who: "Everyone", chapter: "start",
    summary: "Apps, the menu on the left, tabs at the top of each section, and quick search.",
    steps: [
      "The menu on the left lists the sections of the app you're in. In CRM: Home, Leads, Deals, Calls, Contacts, Inventory, Reports.",
      "In HR the menu has two parts: section icons on the far left (Dashboard, People, Payroll, Attendance, Requests, Assessment, Recruitment, Reports, System Settings) and that section's pages next to them. Items with ▸ open a sub-menu (e.g. People → Compliance).",
      "Inside a section, the tabs across the top switch between its screens (for example Leads → All leads, My leads, Follow-ups, Tasks & calendar).",
      "Switch apps with the app name at the top of the menu, or go back to the home screen.",
      "Press Ctrl + E (⌘ E on Mac) anywhere to jump to a page or find a lead, deal, contact, unit or employee by name or phone.",
      "Click your name at the bottom of the menu to open My profile; the bell shows notifications.",
    ],
    tips: ["On a phone, the bar at the bottom has the main screens and a Menu button for the rest."],
  },
  {
    key: "my-profile", group: "Getting started", title: "My profile", who: "Everyone", href: "/profile", chapter: "profile",
    summary: "Your personal, employment, salary, documents and leave details — the same profile in every app.",
    steps: [
      "Click your name or photo at the bottom of the menu.",
      "Use the five tabs: Overview, Job & Pay, Documents, Time off & Attendance (and History for HR).",
      "To change something, open “Request a change” — HR approves it before it's saved.",
      "Download profile card gives a printable one-page summary.",
    ],
  },

  // ── CRM
  {
    key: "add-lead", group: "CRM", module: "crm.leads", title: "Adding a lead", who: "Agents, managers", href: "/crm/leads/new", chapter: "leads",
    summary: "Create a lead with the client's name and at least one phone number or email.",
    steps: [
      "Go to Leads and press Create (or use the + on the phone bar).",
      "Enter the client name and phone. Add more numbers or emails with “+ add”.",
      "Choose the source (Facebook, Zameen, walk-in…), what they're interested in, budget and location.",
      "Pick who is responsible (managers can assign to their team), then Save.",
      "If the phone or email already exists, AMS warns you and shows who owns it — tick “save anyway” only if it's really a new enquiry.",
    ],
    tips: ["Leads from Facebook, Zameen and your website arrive automatically and are shared out by rotation."],
  },
  {
    key: "leads-list", group: "CRM", module: "crm.leads", title: "Working the leads list", who: "Agents, managers", href: "/crm/leads", chapter: "leads",
    summary: "Filter, sort and move leads through stages; switch between list and Kanban board.",
    steps: [
      "Use the tabs: All leads, My leads, Follow-ups, Tasks & calendar, Converted, Closed.",
      "The list opens on All leads (every stage). Click the filter button left of the search box for the same filters as Bitrix: Reshuffle, My leads, Yesterday leads, Yesterday created date, Leads in progress, Not contacted 7+ days, each project and source, the New Request / branch / agent reports, Reshuffled and Reshuffle check. Or set your own on the right and save it.",
      "Open a lead and use Back: you return to the same filters, search and page. Inside a lead, the arrows at the top (or Alt + ← / →) go to the previous or next lead of your list.",
      "Move your mouse to the left or right edge of the table or Kanban board to slide it sideways; the page bar at the bottom shows how many leads match and how many per page.",
      "The counters show Overdue, Today and Nothing planned — click one to see those leads.",
      "Change a lead's stage straight from the list (click the stage) or drag cards on the Kanban board.",
      "Tick leads to reassign, change stage, add a task or run an automation on many at once (if your role allows bulk actions). Shift + click: tick one lead, then Shift + click another, and every lead between them is ticked.",
      "Deleting leads moves them to the Trash for 30 days (gear button → Trash): they can be restored with all their history.",
      "Export gives a CSV or an Excel file with all activities; the upload button next to Create imports a file.",
    ],
  },
  {
    key: "lead-page", group: "CRM", module: "crm.leads", title: "Inside a lead: calls, notes and follow-ups", who: "Agents, managers", chapter: "lead-page",
    summary: "Everything about one client: details on the left, the timeline and next steps on the right.",
    steps: [
      "Open a lead from the list. The call and WhatsApp buttons at the top dial straight away.",
      "Log what happened: call, note, WhatsApp, meeting or email from the box on the right.",
      "Always plan the next step (a follow-up with a date) — leads with nothing planned show up in Follow-ups.",
      "Move the lead along with the stage bar. To close it without a sale, press Close lead at the end of the bar: Not Interested, Not Valid or Junk. A closed lead shows its status there in red; click any stage to reopen it.",
      "The arrows next to the name (or Alt + ← / →) go to the previous or next lead of your list; Back returns to your list with the same filters.",
      "When the client has bought, press Close deal at the top: fill in the commission form (deal value, commission %, closing date, unit, community, project, developer, agent and company share, other agents, payment structure) and press Close deal. The deal is saved as Won, a contact is made and the history carries over.",
      "Wrote a note or call by mistake? You can delete activities you added yourself: the bin icon next to it (it asks first). Deleting other people's needs Activities → Delete.",
    ],
    tips: ["Matching units for the client's budget and area are on the Matching units tab."],
  },
  {
    key: "follow-ups", group: "CRM", module: "crm.leads", title: "Follow-ups and tasks", who: "Agents, managers", href: "/crm/follow-ups", chapter: "follow-ups",
    summary: "Your to-do list: overdue calls, today's tasks, leads never contacted and leads with no next step.",
    steps: [
      "Open Leads → Follow-ups. Start with Overdue, then Due today.",
      "“Not contacted” are new leads nobody has called yet; “No follow-up” have no planned next step.",
      "Press “Plan next step” on a row to log the call and set the next date.",
      "Leads → Tasks & calendar: My day (list), Week (seven columns) or Month (calendar). Use the arrows and Today to move; overdue tasks are red and the colours show task, call, meeting or site visit. Click a day for its list at the side.",
      "Every date box in AMS opens AMS's own calendar on a computer: click the month to jump by month or year, Today and Clear at the bottom, and time buttons for date-and-time fields. Phones keep their own date wheel.",
    ],
  },
  {
    key: "deals", group: "CRM", module: "crm.deals", title: "Deals: committed clients only", who: "Agents, managers, accounts", href: "/crm/deals", chapter: "deals", paths: ["/crm/deals/"],
    summary: "A deal starts when the client pays a token: Token / Booking → Finalizing → Down payment due → Closed (or Cancelled). Talks still in progress stay leads.",
    steps: [
      "On the lead press Convert to deal. Choose where the deal is now: Token / Booking, Finalizing, Down payment due or Closed. Enter the token amount and date (needed unless it's closed), the down payment and its day, or the closing date, then the value and the commission form.",
      "Deals page: Active (token, finalizing, down payment due), Closed, Cancelled and Board. Down payments due this week are listed at the top (red = overdue).",
      "Open a deal. Payments card: token, down payment (press Down payment received when it's paid) and the payment plan. Close deal when it's done; Cancel deal asks why and the refund (it can go to Finance) and puts the unit back on sale.",
      "Documents card: booking form, client CNIC, token receipt, agreement and payment receipt — it shows what's still missing. Upload photos or PDFs; photos are saved as PDF.",
      "Client page link: make it on the Payments card and send it on WhatsApp. The client sees the token, down payment and payment schedule with what's paid. No login; switch it off any time.",
      "Reminders: the agent gets a notification the day before and on the down payment day, and if it's late; instalments remind 3 days before and on the day.",
      "Report (Deals → Report): bookings, closings, cancellations, value and commission per agent for any month, with why deals were cancelled. Copy report sends it as a picture.",
      "Old deals still in New or Negotiation are listed under Review: move the ones with a token to Token / Booking; open the others and press No, back to lead.",
      "A unit picked from Inventory is booked on a token and sold when the deal closes. Import Excel brings in closed deals from a spreadsheet.",
    ],
  },
  {
    key: "lead-history", group: "CRM", module: "crm.leads", title: "Lead history (who assigned, every stage change)", who: "Everyone in CRM", href: "/crm/leads",
    summary: "Every lead keeps its full story in the timeline, whatever changed it.",
    steps: [
      "Open a lead: under Things to do, the history lists Lead created (with its source and first stage), Assigned, Responsible person changed (from → to) and Stage changed (from → to), newest first, each with the time and who did it.",
      "It's recorded however the change happened: the lead form, the stage bar, bulk actions, rotation, automations, the API or the Bitrix sync (those show as System).",
      "Reports use it too: the Daily leads report lists every reassignment of the day and how many stage updates each person made.",
    ],
  },
  {
    key: "daily-leads-report", group: "CRM", module: "reports.crm", title: "Daily leads report (yesterday)", who: "Managers, Super Admins", href: "/reports/daily",
    summary: "Yesterday's leads in one screen: received, who got them, contacted, and those still sitting in New Request.",
    steps: [
      "Reports → CRM → Daily leads report opens yesterday. Use the arrows or the date box for any other day.",
      "The boxes show leads received, contacted (the agent logged any call, WhatsApp, note or meeting, or moved the lead out of New Request), still in New Request and how many agents got leads.",
      "Assignments: one line per agent with assigned, contacted, still new and an attended bar. Click a name to see their leads; Still in New Request lists every lead nobody has touched yet.",
      "Copy report copies a picture of the dashboard and the report text together: paste in WhatsApp and the picture goes in. Phones get Share (the picture with the text as caption); Picture downloads the image; Copy text and WhatsApp send just the text; Excel downloads a summary sheet plus every lead.",
      "Every morning Super Admins and company-wide report viewers get a notification with yesterday's numbers and a link here.",
    ],
  },
  {
    key: "weekly-monthly-report", group: "CRM", module: "reports.crm", title: "Weekly & monthly report", who: "Managers, Super Admins", href: "/reports/weekly",
    summary: "A week or a month against the one before: conversion, agents compared, sources and trends.",
    steps: [
      "Reports → CRM → Weekly & monthly. Pick Weekly or Monthly; the arrows move through past weeks or months. Copy report, Copy text and WhatsApp work like the daily report.",
      "The boxes show new leads, contacted, site visits, converted, conversion rate and still New Request, each with the change against the week / month before (green better, red worse).",
      "Charts: new leads per day, and the last 8 weeks (or 6 months) of new leads with a table of conversions and rate.",
      "Agents compared: new leads, contacted %, still new, site visits, converted and conversion, best first. It shows the sales team only; switch to Everyone to add Super Admins, other staff and people who left. Click a name for their Agent report.",
      "Lead sources show leads, converted and conversion per source; Where this week's leads are now shows the stage they're in today.",
    ],
  },
  {
    key: "commissions", group: "CRM", module: "crm.deals", title: "Commission tracker", who: "Agents, managers, accounts", href: "/crm/commissions", chapter: "deals",
    summary: "Each agent's commission on closed deals: waiting for the developer, received, or paid to the agent.",
    steps: [
      "Deals → Commissions lists every closed deal with a commission amount, with the agent's share (commission × agent %).",
      "The three boxes at the top add up what's waiting for the developer, received but not yet paid to agents, and paid. Press a box to see only those deals; filter by agent or year.",
      "Managers: when the developer or client pays the company, press Mark received. To pay the agent press Release commission: type the amount (empty = their share), choose the money holder that pays and the date, then Release and record in Finance. The agent is notified and an expense “Commission: <deal>” is added to Finance (category Commissions) automatically. Undo removes it again.",
      "You can also release from the deal itself: its Commission form card shows the status (closed → received → released) with the same buttons and a link to the Finance entry.",
      "Agents see only their own deals, so they always know what's pending.",
    ],
  },
  {
    key: "my-day", group: "CRM", module: "crm.leads", title: "My day and lead score", who: "Agents", href: "/crm/my-day",
    summary: "Your day on one screen: a timed plan with Done buttons, today's numbers, and the leads to call first.",
    steps: [
      "Leads → My day. The top shows how much of today is done, and today's numbers: done, calls, stage updates, overdue, new leads in the last 24 hours and leads with no next step (click to open them).",
      "Today's plan lists everything due: overdue first (red), then today in time order, with follow-ups, site visits and dialer callbacks together. Call / WhatsApp from the row and press ✓ when it's done.",
      "Call these first: your best leads (by lead score) you haven't spoken to today, with the one thing that would make each hotter.",
      "On the right: New leads (24 h), Not touched yet (New Request leads with no contact at all) and Hot leads with no next step.",
      "On a lead, Lead score shows each green (+) and red (−) point behind the number, and To make it hotter lists what would raise it.",
    ],
  },
  {
    key: "contacts", group: "CRM", module: "crm.contacts", title: "Contacts and companies", who: "Agents, managers", href: "/crm/contacts", chapter: "property",
    summary: "Your clients and their companies, each with their deals and history.",
    steps: [
      "Contacts in the menu opens your client list; the Companies tab lists the firms they belong to.",
      "Search by name or phone; open a contact to see their leads, deals and history.",
      "New contact adds someone who isn't a lead yet (e.g. a buyer met at a site).",
    ],
  },
  {
    key: "inventory", group: "CRM", module: "inventory.units", title: "Inventory: units and projects", who: "Agents, managers", href: "/inventory", chapter: "property",
    summary: "Every listing as a photo card with price, size, beds and who listed it; projects, developers and areas.",
    steps: [
      "The top row shows what's available, the stock value, what was added in 30 days and Needs update (available but not touched for 30 days — click it to see them).",
      "Sale / Rental / Off-plan tabs split the list. Filter by developer, area, project, type and Listed by; More filters has beds, price, features, source (from Zameen, gone from Zameen, added in AMS) and sort.",
      "Hover a card and press the eye for a Quick look: photos, details and buttons, without leaving the list.",
      "Open a listing to add photos, change the price, share it or start a deal for it.",
      "Listings not updated in 30 days: the agent gets a monthly “Still available?” reminder.",
    ],
  },
  {
    key: "inventory-share", group: "CRM", module: "inventory.units", title: "Share a property, owner link and price history", who: "Agents, managers", href: "/inventory",
    summary: "Send a client a page with the photos and price on WhatsApp, give the owner a live progress link, and track every price change.",
    steps: [
      "Open a unit. Share this property → WhatsApp writes a message with the price, size and a link; Copy link copies it. The page shows the photos, price, price per sq ft, size and features, with WhatsApp and Call buttons to you. No login; the owner's details and notes are never shown. The card says how many times it was opened.",
      "Owner link (Sale and Rental listings): Send to owner (or Copy link) gives the property owner a page with listing views, enquiries, matching buyers, site visits and the price history. Counts only, never the clients' details.",
      "Price per sq ft shows under the price (marla = 225 sq ft, kanal = 20 marla, sq yd = 9 sq ft).",
      "Every price change is saved under Price history. When a price drops, agents whose open leads match the unit (or asked about it) get a notification: a good reason to call.",
    ],
  },
  {
    key: "matches", group: "CRM", module: "crm.matches", title: "Property-match alerts", who: "Agents, managers", href: "/crm/matches",
    summary: "AMS tells you when a new or freed-up unit fits one of your leads.",
    steps: [
      "When someone adds a unit, or a unit becomes available again, AMS checks it against every open lead: project, property type, budget (±10%) and area.",
      "If it fits, the lead's agent gets a notification, and the match appears under Leads → Matches.",
      "Tap “Offer on WhatsApp” to send the lead a ready-written message, or ✕ to dismiss the match.",
    ],
    tips: ["Leads match best when their project, property type and budget are filled in.", "Admins switch this on/off in Settings → Features and control who sees it under Roles → Property-match alerts."],
  },
  {
    key: "morning", group: "CRM", module: "crm.summary", title: "Morning summary", who: "Agents, managers", href: "/crm/focus",
    summary: "Every morning AMS sends you your day: follow-ups due, overdue, new leads and target progress.",
    steps: [
      "Each morning (when the daily job runs) you get a notification — and an email if email is set up — called “your day”.",
      "It lists follow-ups due today and overdue, new leads since yesterday, leads never contacted and how much of your monthly target is done.",
      "Managers also get their team's totals: new leads yesterday and overdue follow-ups.",
      "Tap it to open Focus and start working through the list.",
    ],
    tips: ["Who receives it is set under Roles → Morning summary (own = just their own numbers; team/branch/all adds the team totals)."],
  },
  {
    key: "templates", group: "CRM", module: "crm.templates", title: "WhatsApp & email templates", who: "Agents, managers", href: "/crm/templates",
    summary: "Send a ready-made message from a lead in one tap, with their name and project filled in.",
    steps: [
      "On a lead's page, tap the document icon next to Call / WhatsApp and pick a template.",
      "WhatsApp (or your mail app) opens with the message already written — just press send.",
      "AMS notes “WhatsApp sent: <template>” on the lead's timeline.",
      "Admins add and edit templates under Leads → Templates, using placeholders like {first_name}, {project} and {agent}.",
    ],
    tips: ["Roles → Message templates: Read lets agents use templates; Add / Edit / Delete lets someone manage them."],
  },
  {
    key: "visits", group: "CRM", module: "crm.visits", title: "Site visits: log, cover for a colleague, GPS check-in", who: "Agents, managers", href: "/crm/visits",
    summary: "Log every site visit — for your own lead, for a colleague's client, or with a client who isn't in AMS — and check in with your phone's location.",
    steps: [
      "Open Leads → Site visits and press “Log a visit”.",
      "Choose who the visit is for: one of your leads, a colleague (for example when you go for Saima's client), or a client not in AMS.",
      "For a colleague, pick their name; they get a notification and the visit shows for both of you. Add the client's name and phone if you have them.",
      "For a client not in AMS, enter their name and phone. If that phone is already a lead, the visit goes on that lead by itself.",
      "Choose Done now, or Plan for later with a date and time, add the project or location and notes, then Save visit.",
      "At the site, open Site visits on your phone and tap “Check in here”. AMS saves where and when you were there.",
      "Visits with a client not in AMS show “Add as lead”: press it to create the lead with the visit already on it.",
    ],
    tips: ["Roles → Site-visit check-ins: Read shows the visits (own/team/branch/all); Add lets someone log visits and check in.", "Visits done for you by a colleague show “Done for you by …”."],
  },
  {
    key: "lost-reasons", group: "CRM", module: "reports.lost", title: "Lost-reason analysis", who: "Managers, Boss", href: "/reports/lost",
    summary: "See why deals are lost and leads are closed — by reason, source and agent.",
    steps: [
      "Open Reports → Lost reasons and pick a period.",
      "The top row shows deals lost, value lost, win rate and leads closed.",
      "The charts split lost deals (by the reason typed when the deal was lost) and closed leads (by their closing stage) by reason, source and agent.",
      "Use it to fix the biggest leak first — e.g. a source that brings mostly wrong numbers.",
    ],
    tips: ["Always type a reason when marking a deal lost — “No reason given” hides the real problem."],
  },
  {
    key: "duplicates", group: "CRM", module: "crm.merge", title: "Find and merge duplicate leads", who: "Managers, admins", href: "/crm/duplicates",
    summary: "Clean up leads that came in twice with the same phone number.",
    steps: [
      "Open Leads → Duplicates (or the gear button on Leads). Choose how to group them: Exact copies (same name, phone, source info and responsible person), Same person per owner (3 leads with X become one for X, 4 with XX one for XX), Same phone, or Same email.",
      "Press Review to see the leads side by side, Bitrix style: pick which value to keep for each field, and which lead stays.",
      "Merge all merges every group at once; Later skips a group. To merge specific leads, tick them in the leads list and press Merge in the bar at the bottom.",
      "Activities, comments, deals and property matches move onto the kept lead, and a note on it lists what was merged.",
    ],
    tips: ["Merging can't be undone. Roles → Duplicate leads & merge: Read shows the list, Edit allows merging."],
  },
  {
    key: "activity-feed", group: "CRM", module: "reports.activity", title: "Person activity feed", who: "Managers, Boss", href: "/reports/activity",
    summary: "See everything one person did — calls, notes, meetings, visits and changes — day by day.",
    steps: [
      "Open Reports → Activity feed.",
      "Pick the person and the period (today, 7 or 30 days).",
      "Each day lists their calls (with outcome), notes, meetings, site visits (with GPS check-in) and every change they made in AMS, newest first.",
      "Click a lead or deal name to open it.",
    ],
    tips: ["Roles → Person activity feed: own = only themselves, team/branch/all = the people they look after."],
  },
  {
    key: "weekly-email", group: "CRM", module: "reports.weekly", title: "Boss weekly email", who: "Boss, directors", href: "/boss",
    summary: "Every Monday morning: last week's leads, deals, calls, visits, top agents and people numbers.",
    steps: [
      "The Boss gets it automatically; give anyone else Roles → Boss weekly email → Read (or a per-user exception).",
      "Every Monday when the daily job runs they get a notification and an email (when email is set up) with last week's numbers.",
      "Tap it to open the Boss dashboard for the details.",
    ],
    tips: ["To send it on another day, run the daily job with &weekly=1 added to its link."],
  },
  {
    key: "unit-holds", group: "CRM", module: "inventory.units", title: "Unit holds that expire", who: "Agents, managers", href: "/inventory",
    summary: "A unit put on hold goes back to Available automatically after a few days.",
    steps: [
      "On a unit's page, press On hold when a client is deciding. The page shows the date the hold ends.",
      "When the hold ends (7 days by default), the unit becomes Available again, its agent is told, and matching leads get an alert.",
      "Put it on hold again if the client still needs time.",
      "Admins change the number of days in Settings → CRM Settings → Unit holds (0 = holds never expire). Units held by a deal aren't affected.",
    ],
  },
  {
    key: "agent-report", group: "CRM", module: "reports.crm", title: "Agent report (one agent in full)", who: "Managers, agents", href: "/reports/agent-report", chapter: "reports",
    summary: "Pick an agent and a period: score and rank, leads, calls, visits, deals, stages, sources and follow-ups.",
    steps: [
      "Reports → CRM → Agent report. Pick the agent and the period (this month, last month, 30 days, quarter, year or custom). Agents only see themselves; managers see the agents in their scope.",
      "The list shows the sales team. Choose Everyone to add Super Admins, other staff and people who have left (marked “left”).",
      "The dark card shows the score out of 100 and the rank in the sales team, against the team average.",
      "Boxes: new leads and contact rate, first response time, calls logged (with notes and dialer calls), site visits and meetings, converted and deals won, follow-ups on time.",
      "Below: new leads per day (per week or month for long periods), dialer results, their leads by stage (click a number to open those leads), where their leads came from, what they logged, deals with their commission, follow-up lists and recent activity.",
      "Copy report copies the picture and the WhatsApp text together.",
    ],
  },
  {
    key: "agent-performance", group: "CRM", superAdmin: true, title: "Agent performance (ranking)", who: "Super Admin", href: "/reports/agents",
    summary: "Every sales agent ranked by score, with first response, calls, follow-up discipline and neglected leads.",
    steps: [
      "Reports → CRM → Agent performance. Pick the period and branch; Sales team only is the default (Everyone adds Super Admins, other staff and people who left).",
      "Cards at the top: Top performer, Fastest first response, Most calls and Needs help. Click one for that agent's report.",
      "The table ranks agents by score (0–100): contacting new leads 30, follow-ups on time 25, converting 20 (10% conversion = full marks), fast first response 15, no neglected leads 10. Green 80+, amber 60+, red below 60. Red cells need action now.",
      "Leads by stage: each agent's leads in every stage (All their leads now, or Came in this period). Click a number to open those leads.",
    ],
  },

  {
    key: "leads-trash", group: "CRM", module: "crm.leads", action: "delete", title: "Leads Trash: restore deleted leads", who: "Managers, Super Admin", href: "/crm/leads/trash",
    summary: "Deleted leads stay in the Trash for 30 days with all their history and can be put back.",
    steps: [
      "Deleting a lead (on the lead, or ticking several in the list) moves it to the Trash.",
      "Open it from the gear button on the Leads page → Trash (deleted leads).",
      "Each row shows the lead ID, phone, responsible person, how many activities, who deleted it and the days left. Search by name, phone or lead ID.",
      "Press Restore on a row, or tick several and Restore selected: the lead comes back with the same ID, stage, responsible person and history, and its deals are linked again.",
      "After 30 days it's removed for good. Super Admins can also Delete selected for good earlier.",
    ],
    tips: ["Super Admins and people who may delete any lead see the whole Trash; others see what they deleted.", "A lead from Bitrix that's in the Trash isn't brought back by the Bitrix sync."],
  },
  {
    key: "boss-agent", group: "CRM", superAdmin: true, title: "Boss dashboard: agent detail", who: "Boss, Super Admin", href: "/boss?tab=agent",
    summary: "Pick one agent and see everything about them for any period.",
    steps: [
      "Open the Boss dashboard → Agent detail and choose the period at the top right.",
      "Pick an agent from the list (or click a name in the CRM report tab).",
      "The tiles show open leads, new leads (how many contacted, first response time), deals closed and their value, commission and the agent's share, CRM calls, dialer calls, meetings and site visits, and leads that need attention. Click a tile to open the leads or reports behind it.",
      "Below: their leads by stage (now, and came in this period), follow-up discipline (on time, overdue, no next step, stale) and every deal they closed with its commission.",
    ],
  },

  // ── Calls
  {
    key: "dialer", group: "Calls", module: "calls", title: "Calling from the dialer (CSR)", who: "Calling team", href: "/calls", chapter: "calls",
    summary: "Your numbers come one by one: call, pick what happened, and the next number loads.",
    steps: [
      "Open Calls → Dialer. Numbers come in order: due callbacks, then the numbers you haven't called yet. Not answered, busy and switched-off numbers don't come back while you work through the list (100 numbers, 60 called → 40 left tomorrow). Each batch has its own Mark as completed (under My batches) once all its numbers are called: that batch's not answered, switched off and wrong numbers come back to you as a new batch, “2nd round · Batch …”, in the same campaign. If you have several batches, pick one (or a whole campaign, or all) at the top of the dialer. (Sales campaigns still retry unanswered numbers after a few hours.)",
      "Save & next number shows the next person straight away.",
      "Working more than one campaign? The campaign name at the top of the Campaign box is a list: pick All my campaigns, or one campaign to call only its numbers (the number in brackets shows how many are waiting). The next number comes from it straight away and AMS remembers your choice.",
      "The Campaign box above the number shows the campaign's name and details, its source, where the numbers came from and who gave them to you. A 2nd round tag means this number wasn't reached the first time.",
      "Choose how you call at the top: Click to call (international numbers through AMS) or Landline (the number is shown big to dial by hand; Start timer measures the call). AMS remembers your choice.",
      "Read the client's details under the name before calling: project and unit they bought, nationality and anything else from the sheet.",
      "Today's target (right side, if your supervisor set one) shows your calls, connected and interested against the target, and how many are still needed.",
      "Press Call (through your extension if the phone system is connected) or WhatsApp. Under the WhatsApp button pick which message to send: the campaign message or one of your templates (Calls → Templates); templates made for this campaign come first with a ★ and are picked for you. The client's name is filled in.",
      "Pick the outcome: Interested, Call back, Not interested, Do not call (never called again, in any campaign), Not answered / Busy, Voicemail, Switched off, Wrong number, Duplicate number or WhatsApp sent.",
      "Interested: remarks are required, so write what they want, budget, area and when to meet. Tick “Send to the CRM”: a CSR agent's lead goes to a sales agent by rotation; a sales agent's lead is assigned to them.",
      "For Call back choose the date and time.",
      "The owner wants to sell or rent out a property? Press Listing (CSR agents): fill in the type, unit / plot number, area, size, demand or rent and the owner's name and phone (already filled in from the call), then Add listing. It goes into Inventory with you as its responsible person.",
      "Press Save & next number: in Click to call mode the next number is called automatically (untick “Call the next number automatically” to stop that). Faster: press 1–9 to pick the result and Ctrl + Enter to save.",
      "Typed a wrong remark? My last calls (right side) shows your 3 latest calls: press Edit, fix the remarks and Save. Older calls can't be changed.",
      "My campaigns (right side) shows how many of your numbers you've called in each campaign. When none is left uncalled, press Mark as completed: numbers you couldn't reach stop coming back (planned callbacks stay) and your supervisor is told.",
      "CSR agents: when you mark a campaign completed, your Not answered, Busy, Voicemail, Switched off and Wrong numbers come back to you as a 2nd round in the same campaign (tagged 2nd round on the dialer), so you can try them once more. There's no 3rd round.",
      "End of the day: write your feedback in the Today so far box and press Save feedback. Today's report fills in by itself (Total Calls, Connected, No Answer, Qualified, Feedback and the totals, in the WhatsApp format); press Send on WhatsApp and pick your team group, or Copy.",
    ],
    tips: ["If the campaign has a dial prefix (e.g. 27 for 3CX), the dialer adds it for you when calling: you see “dials 27971…” under the number.", "Callbacks and History tabs show your planned callbacks and every call you made. Reports shows only your own numbers.", "Typing in the Listing form never saves the call: Ctrl + Enter only works on the call itself."],
  },
  {
    key: "call-templates", group: "Calls", module: "calls", title: "Message templates for WhatsApp", who: "Calling team, supervisors", href: "/calls/templates", chapter: "calls",
    summary: "Save the messages you send again and again, then pick one under the WhatsApp button in the dialer.",
    steps: [
      "Open Calls → Templates.",
      "Under New template give it a name (e.g. First message, Brochure, After no answer) and write the message.",
      "Write {{name}} where the client's name goes and {{agent}} for your own name: they're filled in for every number.",
      "Use it in: All my campaigns, or one of your campaigns. A template for one campaign shows only in that campaign's dialer, at the top of the list (★) and picked by default.",
      "Press Add template. Your templates are yours only.",
      "Supervisors can tick Shared: every calling agent then sees that template too.",
      "In the dialer, pick the template in the list under the WhatsApp button, then press WhatsApp: the message opens ready to send. AMS remembers the one you picked for each campaign.",
      "Edit or Delete a template from the list any time.",
    ],
  },
  {
    key: "call-targets", group: "Calls", module: "calls", action: "create", title: "Daily call targets", who: "Calling supervisors, agents", href: "/calls/targets", chapter: "calls",
    summary: "Give each agent a daily target, an exact number or a range, and watch how they're doing.",
    steps: [
      "Open Calls → Targets. The CSR agents tab lists everyone with the dialer; Sales agents and Everyone show the rest.",
      "For each agent fill Calls made per day: only From for an exact number (e.g. 150), or From and To for a range (e.g. 150 – 200). Connected and Interested per day work the same and are optional.",
      "Press Save targets. Leave both boxes empty to remove a target.",
      "Today shows each agent's numbers against their target: amber below target, green met, blue above the range.",
      "Last 7 days shows one box per day with that day's calls, coloured the same way, so you see who keeps hitting their target.",
      "Agents see Today's target at the top of their dialer, with a bar and how many calls are still needed.",
    ],
    tips: ["Calls made don't count WhatsApp messages.", "Turn the feature off in Settings → Apps & features → Calls: daily targets."],
  },
  {
    key: "call-reports", group: "Calls", module: "calls", title: "Call history and agent calling reports", who: "Calling team, supervisors", href: "/calls/history", chapter: "calls",
    summary: "Find any call with filters, and see each agent's calling in detail, day by day.",
    steps: [
      "Calls → History: choose From and To dates (or Today, Yesterday, Last 7 days, This month, Last 30 days), a campaign and then one of its batches (both rounds), a result, and type a name, number or remark. Supervisors can also pick an agent. Agents only ever see their own calls.",
      "The boxes show calls, reached %, interested, call backs, not reached and talk time; the result chips filter with one click. Calls are grouped by day and show their campaign, batch and round. Pages of 200: use Next / Last to see every call.",
      "Excel downloads exactly what is filtered: a Summary sheet (per agent and per result), every call, and for a campaign or batch a Numbers sheet with where each number stands.",
      "Calls → Reports → Agents (detailed): one row per agent with calls, calls per day, days worked, connected, interested (% of connected), callbacks, no answer, switched off, wrong, not interested, duplicate, WhatsApp, talk time and average call, plus the team total. Filter by dates and campaign.",
      "Click an agent's name for their own report: tiles at the top, calls by hour, outcomes, a day-by-day table (click a day for that day's calls), their campaigns and the 50 latest calls with remarks.",
      "Agents open their own report with My report on the History page.",
      "The client replied or called again later? On History press Add on that call: write a remark (it's added to the call and the number's notes), or pick a new result (Interested, Call back…) to save it as a new call. Interested needs remarks and can go to the CRM.",
      "End my calling day (on the dialer, under Today's target): press End my day when you finish. If no lead was made today or a daily target was missed, it lists what's missing and asks for a reason (numbers not answering, wrong numbers, not interested, queue empty, line problem…; Other needs a line of detail). Your manager and the calling supervisors get a notification, the reason goes into today's WhatsApp report, and Calls → Targets shows who ended the day, when and why.",
    ],
  },
  {
    key: "campaigns", group: "Calls", module: "calls", action: "create", title: "Campaigns, batches and the wallboard", who: "Calling supervisors", href: "/calls/campaigns", chapter: "calls",
    summary: "Upload numbers, split them into batches for agents, and watch the team live.",
    steps: [
      "Choose the campaign type: CSR (the calling team; interested callers go to the sales team by rotation) or Sales (sales agents call; an interested caller becomes their own lead). A sales agent's interested caller always becomes their own lead, whatever the type. Make batches only lists agents of that type.",
      "Fill “Numbers came from” (e.g. Emaar buyers list, provided by Ahmed): agents see it on every call, with who gave them the numbers.",
      "Calls → Campaigns → New campaign: name, script, WhatsApp message and, if your phone system needs it, a dial prefix (e.g. 27 for a 3CX route: +971… is dialled as 27971…; the saved number doesn't change).",
      "Add numbers: choose an Excel (.xlsx) or CSV file, then say what each column is — Phone number, Second phone, Full name, or First name + Last name (joined), Show to agent (project, unit, nationality, email…, rename them if you like), Keep, hide from agents, or Don't import (hide as many columns as you like). Change it any time in What agents see on the campaign: tick what agents see, untick to hide, Save. Every column of the sheet is listed. Duplicates and do-not-call numbers are skipped.",
      "Press Check: before anything is imported AMS checks every number and shows rows with no phone, numbers repeated in the file, already in this campaign, on the do-not-call list, numbers that look wrong (too short, too long, 0000…), numbers already called in another campaign and numbers that are already leads. Tick what to skip, then press Import now.",
      "Best time to call: AMS remembers the hour each number picked up at (in any campaign). Retries and known numbers that usually pick up around the current hour come up first in the dialer, with “Usually picks up around 5 pm”. The campaign page shows its best hours (highest pick-up rate).",
      "Call order on the campaign: Top first (file order), Bottom first, Random, or By a column (e.g. Unit or Project, A→Z / Z→A). It decides which numbers go into batches first and which number each agent gets next.",
      "Make batches: set the numbers per batch, pick the All / CSR agents / Sales agents tab (or search), tick people and set how many batches each gets, then Give batches (or Split all equally). Everyone with dialer access shows, from a role or a personal access exception; a red “Can't save calls” means they still need Calls → Edit.",
      "Agents mark their share Completed from their dialer when they've called all their numbers; their batch then shows “Completed by agent”, and a campaign with nothing left becomes done.",
      "2nd round (CSR campaigns): agents complete batch by batch. When an agent completes a batch, its Not answered, Busy, Voicemail, Call back, Switched off and Wrong numbers become that batch's 2nd round for the same agent, shown right under it on the campaign. The batch keeps showing its full count (e.g. 200/200 · 33 went to 2nd round). After the 2nd round there's no further round.",
      "Batch report: click a batch name (or Report). It shows the 1st and 2nd round side by side, every number with its result in each round, and the totals (interested, sent to CRM, never reached, calls, talk time). Copy report, Copy text, WhatsApp and Excel are at the top. Supervisors get the WhatsApp report when round 1 is completed, and the final one when both rounds are done.",
      "Add more numbers to a batch: + Add numbers on its row (or on the batch report). Take some of the campaign's unassigned numbers, or paste / upload new ones. The agent is told; a completed batch opens again.",
      "Agents can work several campaigns at once: give batches from as many campaigns as you like. They choose one or all of them at the top of their dialer, where they also see the campaign's description, source and “Numbers came from”, so keep those filled in.",
      "Wallboard shows each agent live (ready, ringing, on a call) and today's numbers; Reports shows totals by agent and outcome.",
      "Calls → Targets: give each agent a daily target (an exact number or a range) for calls made, connected and interested. Agents see it on their dialer; Targets shows today's progress and the last 7 days.",
      "Tick campaigns in the list to Activate, Pause, Mark done or Delete them; inside a campaign tick numbers to give them to an agent, send them back to unassigned, call again, put them on do-not-call or delete them. Delete on a campaign removes it with its numbers (calls made stay in History and Reports).",
      "Reports → Daily reports: each agent's report and the team totals in the WhatsApp format, with Copy all and Send on WhatsApp.",
      "Super Admins can download every imported file and pasted list exactly as it came in, under Imported files on the campaign. They're kept in the database, so redeploys don't remove them.",
      "Do-not-call keeps numbers that must never be called again.",
      "Only supervisors and Super Admins manage campaigns, batches, the wallboard and everyone's reports; CSR agents only work their own queue. Recordings are for Super Admins only.",
    ],
  },
  {
    key: "softphone", group: "Calls", superAdmin: true, title: "Phone system and recordings", who: "Super Admin", href: "/calls/phone-system", chapter: "calls",
    summary: "Connect agents' Issabel extensions so they call from AMS, with recordings for permitted people only.",
    steps: [
      "Calls → Phone system: enter the WebRTC (WSS) address of your Issabel PBX.",
      "Give each agent their extension number and SIP password (stored encrypted).",
      "Agents then see a phone panel at the bottom right of the Calls screens: call, answer, hold, mute, transfer.",
      "Answered calls are recorded and kept for the retention period; only people with “Listen to recordings” can play them, and every play is logged.",
    ],
  },

  // ── HR
  {
    key: "hr-dashboard", group: "HR", module: "hr.attendance", title: "HR dashboard", who: "HR, managers", href: "/hr", chapter: "hr",
    summary: "Today's attendance, pending approvals, birthdays, headcount and month-wise absents at a glance.",
    steps: [
      "Open HR. The tiles show who is present, late, absent or on leave today — click a tile to see the people.",
      "Charts show this month's attendance and absents for the last 12 months.",
      "Use the dashboard settings to show or hide widgets.",
    ],
  },
  {
    key: "employees", group: "HR", module: "hr.employees", title: "Employees and profiles", who: "HR", href: "/hr/employees", chapter: "hr",
    summary: "Add employees, keep their full profile, documents and history up to date.",
    steps: [
      "HR → People → Employee → Add employee: name, joining date, department, designation, branch and salary.",
      "Open an employee: the profile has five tabs — Overview, Job & Pay, Documents, Time off & Attendance, History.",
      "Upload documents (CNIC, contract…) on the Documents tab; expiring documents are flagged.",
      "Role / transfer records promotions and moves with an effective date; Exit starts the leaving process.",
      "Create a login for the employee so they can check in, apply for leave and see payslips.",
    ],
  },
  {
    key: "onboarding", group: "HR", module: "hr.onboarding", title: "Onboarding links for new hires", who: "HR", href: "/hr/onboarding",
    summary: "New hires fill in their own details, CNIC and photo from a link — no typing for HR.",
    steps: [
      "Open HR → People → Onboarding. For someone new, type their first and last name (New employee); for someone already added, pick them (Existing employee). Press Create link.",
      "Copy the link, or tap WhatsApp / Email to send it. No login needed; it works for 14 days.",
      "They fill in every field (all are required), with CNIC pictures and a photo, and see “Your info is submitted”.",
      "HR gets a notification. Press Review: if everything is right, Approve and it goes onto their profile.",
      "If something is wrong, tick those fields, add a note and Send back. Send them the same link again: the wrong fields are marked in red for them to fix, then it comes back to you.",
    ],
    tips: ["Nothing they type touches the profile until HR approves.", "Roles → Onboarding links: Read shows the list, Add creates links, Edit reviews them."],
  },
  {
    key: "leave-planner", group: "HR", module: "hr.leaveplanner", title: "Leave planner and clash warnings", who: "HR, managers", href: "/hr/leave/planner",
    summary: "See who is off each day of the month and spot days a department is short-staffed.",
    steps: [
      "Open HR → Attendance → Leave Planner. Each row is a person, each column a day; solid = approved leave, striped = waiting.",
      "Days are flagged red when 2+ people and 30%+ of one department are off; the list above the grid names them.",
      "Filter by department, or move between months with the arrows.",
      "When approving a leave request, Approvals shows who else from that department is off on the same days.",
    ],
    tips: ["Roles → Leave planner sets who sees it (own team, branch or all)."],
  },
  {
    key: "shift-swaps", group: "My Space", title: "Shift swaps", who: "Everyone, managers", href: "/me/swaps",
    summary: "Swap a day's shift with a colleague from your phone; your manager approves.",
    steps: [
      "Open My Space → Requests → Shift swaps, pick a colleague and the day, and press Ask.",
      "Your colleague gets a notification and taps Accept or Decline.",
      "Once accepted, your line manager (or HR) approves it in HR → Attendance → Shift Swaps.",
      "On approval the roster for that day changes for both of you, so attendance is judged on the new shift.",
    ],
    tips: ["Roles → Shift swaps: Read shows the list for their team/branch, Approve lets them decide."],
  },
  {
    key: "payroll-checklist", group: "HR", module: "hr.payrollchecklist", title: "Payroll run checklist", who: "HR, payroll", href: "/hr/payroll/checklist",
    summary: "Ten steps for every month's payroll, so nothing is missed.",
    steps: [
      "Open HR → Payroll → Checklist; it opens on the current month (use the arrows for others).",
      "Each step shows a live hint — e.g. how many leave requests are still waiting — and an Open button to go there.",
      "Tick a step when it's done; AMS records who ticked it and when.",
      "Run, approve and paid tick themselves when they happen.",
    ],
    tips: ["Roles → Payroll checklist: Read shows it, Edit lets someone tick steps."],
  },
  {
    key: "check-ins", group: "My Space", title: "Monthly check-ins (1:1)", who: "Everyone, managers", href: "/me/check-ins",
    summary: "Once a month: how it went, what's blocking you, and goals for next month.",
    steps: [
      "Employees: open My Space → My profile → Check-ins, pick how the month felt and write wins, blockers and goals. Your manager is notified.",
      "Managers: open HR → Assessment → Monthly Check-ins, choose the month, and open a person to read theirs.",
      "Add your notes and the agreed goals and Save — the employee is notified and sees them in My Space.",
      "Past months stay on file for appraisals.",
    ],
    tips: ["Roles → Monthly check-ins: Read shows their team's check-ins, Edit lets them add notes."],
  },
  {
    key: "feed", group: "My Space", title: "Feed: announcements and kudos", who: "Everyone", href: "/feed",
    summary: "Company news in one place, and a quick way to thank a colleague publicly.",
    steps: [
      "Open My Space → Feed.",
      "Give kudos: pick a colleague, write what they did and press Send — they get a notification and everyone sees it.",
      "Tap the heart to like a post.",
      "HR / management post announcements (optionally pinned to the top); everyone is notified.",
      "Tick Must confirm on an announcement: it's pinned, everyone sees a “Got it, I've read this” button, and My Space home reminds them until they press it.",
      "Read receipts: on your own announcements (and for moderators) “Seen by … of … · Confirmed … of …” shows; open it for the names not done yet and press Remind them to notify only those people.",
    ],
    tips: ["Roles → Announcements & kudos: Add lets someone post announcements, Delete lets them remove any post."],
  },
  {
    key: "tutorial-quiz", group: "Getting started", title: "Tutorial quizzes and progress", who: "Everyone; HR and Super Admins see progress", href: "/help",
    summary: "Check you've learned a guide with a 3-question quiz; HR sees who has passed what.",
    steps: [
      "Open any tutorial and press Take the quiz (3 questions): pick which line really belongs to that guide. 2 of 3 right passes; New questions gives a fresh set.",
      "Passed guides get a ✓ quiz tag, and the top of the Tutorials page shows how many you've passed.",
      "HR and Super Admins: Everyone's progress (or /help/progress) shows each person's passed quizzes, or each tutorial's count. Filter by CRM, HR, Finance… to check new joiners learned their part.",
    ],
  },
  {
    key: "my-documents-sign", group: "My Space", title: "My documents and e-signature", who: "Every employee", href: "/me/documents",
    summary: "Your joining and employment letters and every document HR keeps for you, in one place, signed online.",
    steps: [
      "My Space → Documents lists your files on record, letters from HR (joining, employment, experience, salary…) and company policies.",
      "When HR asks you to sign something it shows at the top under Waiting for your signature (and on My Space home). Press Read and sign.",
      "Read it fully, tick “I have read this and agree”, check your name, draw your signature with your finger or mouse, and press Sign.",
      "Signed letters open with your signature on the letterhead: Print or Download PDF any time.",
    ],
  },
  {
    key: "my-requests-tracker", group: "My Space", title: "Track my requests", who: "Every employee", href: "/me/requests",
    summary: "See where each request is: every approval step, who it's waiting on and for how long.",
    steps: [
      "My Space → Requests → Track my requests. Waiting shows open requests; Decided shows approved and rejected ones.",
      "Each request shows its steps (Sent → Line manager → HR → Approved): green done, amber = where it is now with how long it's been waiting, and who approved each step.",
      "Comments from approvers appear under the request.",
    ],
  },
  {
    key: "my-payslips-history", group: "My Space", title: "Payslip history and salary statement", who: "Every employee", href: "/me/payslips",
    summary: "All your payslips by year with totals, a CSV and a printable salary statement.",
    steps: [
      "My Space → Payslips groups payslips by year with the year's gross, tax and net.",
      "CSV downloads the year (All (CSV) downloads everything). Salary statement opens a printable statement of every month and the totals: for tax returns, bank loans or visas.",
      "Open a month for the full payslip and its PDF.",
    ],
  },
  {
    key: "celebrations", group: "My Space", title: "Birthdays, anniversaries and kudos leaderboard", who: "Everyone", href: "/me/home",
    summary: "My Space home shows this week's birthdays and work anniversaries, and who got the most kudos this month.",
    steps: [
      "Celebrations this week lists colleagues' birthdays and work anniversaries for the next 7 days. On the day, press Send wishes: it goes to the feed and they get a notification.",
      "Kudos leaderboard shows the five people with the most kudos this month. Give kudos from the Feed.",
    ],
  },
  {
    key: "org-chart", group: "My Space", module: "hr.orgchart", title: "Org chart", who: "Everyone", href: "/org-chart",
    summary: "See who reports to whom across the company, with photos.",
    steps: [
      "Open My Space → Feed → Org chart (or HR → People → Hierarchy).",
      "Each card shows the person's photo, designation and department; their team is drawn underneath.",
      "Pick a department to see just that team. HR can click a card to open the profile.",
      "The chart follows each employee's Line manager field — fix that on the profile if someone is in the wrong place.",
    ],
    tips: ["Roles → Org chart decides who can open it (on by default for everyone)."],
  },
  {
    key: "doc-reminders", group: "My Space", title: "Document expiry reminders", who: "Everyone", href: "/me",
    summary: "AMS reminds you before your CNIC, passport, licence or other documents expire.",
    steps: [
      "Keep the expiry dates on your profile up to date (CNIC, Passport and Driving License sections, and the expiry on uploaded documents).",
      "You get a notification — and an email when email is set up — 30 days, 7 days and 1 day before, and on the day.",
      "Renew the document and upload the new copy in My Space → My profile → Documents; HR verifies it.",
      "HR still sees everything expiring soon under HR → People → Compliance → Renewals.",
    ],
    tips: ["Admins switch this on/off in Settings → Features → Document expiry reminders."],
  },
  {
    key: "exit-interviews", group: "HR", module: "hr.exit", title: "Exit interviews", who: "HR, leavers", href: "/hr/exits/interviews",
    summary: "Find out why people leave: a short survey for everyone serving notice.",
    steps: [
      "When a resignation or termination notice is recorded, the employee gets a notification to fill in the exit interview (My Space).",
      "They pick their reasons, rate their manager, team, pay, growth and work-life balance, and say what to improve.",
      "HR sees answers under HR → People → End Of Employment → Exit Interviews: top reasons, average ratings and the would-rejoin rate.",
      "HR can also fill it in on someone's behalf (e.g. after a face-to-face exit meeting).",
    ],
    tips: ["Roles → Exit interviews: Read shows the answers, Edit lets HR fill them in."],
  },
  {
    key: "reporting-lines", group: "HR", module: "hr.employees", title: "Reporting lines (who reports to whom)", who: "HR", href: "/hr/organization/reporting",
    summary: "Set every employee's line manager on one screen.",
    steps: [
      "Open HR → People → Reporting Lines. Tick “Only people without a line manager” to see who is missing.",
      "Pick each person's manager in the “Reports to” list — it saves at once.",
      "Line managers drive Team access, leave and shift-swap approvals, monthly check-ins and the org chart.",
      "AMS refuses loops (two people reporting to each other).",
    ],
  },
  {
    key: "past-leavers", group: "HR", module: "hr.employees", title: "Mark someone who already left", who: "HR", href: "/hr/employees",
    summary: "For people who left before AMS: one step, no exit process.",
    steps: [
      "Open the employee's profile and choose Record exit (Resign / exit).",
      "Pick the type and enter their last working day (a past date).",
      "Tick “They have already left” and save.",
      "They're marked as left on that date, their login is switched off, and no checklist, exit interview or notifications are sent.",
    ],
  },
  {
    key: "breaks", group: "My Space", title: "Taking a break", who: "Everyone", href: "/me/attendance",
    summary: "Log your breaks with Break out / Back; break time comes off your worked hours.",
    steps: [
      "After you check in, a Break out button appears under Check out (My Space → Attendance, and on the HR dashboard).",
      "Tap Break out when you leave for lunch or prayer; it shows “On break since …”.",
      "Tap Back from break when you return. Checking out also ends a break you forgot to close.",
      "Your worked time for the day is check-in to check-out minus your breaks.",
    ],
    tips: ["Admins can switch breaks off in Settings → Features."],
  },
  {
    key: "salary-revisions", group: "HR", module: "hr.payroll", title: "Salary revisions", who: "HR, payroll", href: "/hr/salary-revisions",
    summary: "Increments, promotions and adjustments, with the date they take effect.",
    steps: [
      "Open HR → People → Salary Revisions and press New revision.",
      "Choose the employee, the type (increment, promotion, adjustment or decrement), the new gross salary and the effective date, and add a reason.",
      "Once approved, the salary changes on the effective date (the daily job applies future-dated ones) and the next increment date is set.",
      "Every revision stays on the employee's profile history, so you can see how their pay changed over time.",
    ],
  },
  {
    key: "leave-encashment", group: "HR", module: "hr.leave", title: "Leave encashment", who: "HR, payroll", href: "/hr/leave-encashment",
    summary: "Pay out unused paid leave as salary.",
    steps: [
      "Open HR → People → Leave Encashment and choose the employee, the leave type and the number of days.",
      "AMS works out the amount from their salary.",
      "When approved, the days come off their leave balance straight away and the amount is added to the next payroll.",
    ],
  },
  {
    key: "assets", group: "HR", module: "hr.assets", title: "Company assets", who: "HR, admin", href: "/hr/assets",
    summary: "Laptops, phones, SIMs, cars and other equipment — and who has each one.",
    steps: [
      "Open HR → People → Asset and press Add asset: name, tag number, category and serial.",
      "Assign it to an employee; it appears on their profile under Assets.",
      "When someone leaves, the exit checklist reminds HR to collect their assets; return an asset to make it available again.",
    ],
  },
  {
    key: "organization", group: "HR", module: "hr.employees", title: "Organization", who: "HR", href: "/hr/organization",
    summary: "Branches, departments and designations, with how many people are in each.",
    steps: [
      "Open HR → People → Organization to see every branch, department and designation and their headcount.",
      "Click a number to open those people in the employee list.",
      "Add or rename departments and designations in HR Settings → Departments & designations; branches in Settings → Company.",
    ],
  },
  {
    key: "policies", group: "HR", module: "hr.employees", title: "Policy documents", who: "HR", href: "/hr/policies", paths: ["/hr/policies/manage"],
    summary: "Publish policies and track who has read and acknowledged them.",
    steps: [
      "Open HR → People → Settings → Policy Management, write the policy or attach a PDF, choose who it applies to, and publish.",
      "Staff are notified and acknowledge it in My Space → Policies.",
      "HR → People → Compliance → Policy Documents shows who has and hasn't acknowledged the current version.",
      "Changing a published policy can send it out again as a new version for everyone to acknowledge.",
    ],
  },
  {
    key: "policy-planner", group: "HR", module: "hr.employees", title: "Attendance Policy (rules)", who: "HR", href: "/hr/attendance/policy", paths: ["/hr/policies/planner"],
    summary: "How punches become Present, Late, Half day or Absent.",
    steps: [
      "Open HR → People → Compliance → Attendance Policy.",
      "Each tab is one rule: Absent (worked too little), Missing (no check-out), Late arrival (lates that cost a day), Early left, Short duration (half day), Overtime (when it starts and the pay rate) and Leave.",
      "Change the number on a tab and press Save rule. It applies everywhere at once: daily attendance, the Time Sheet, reports and payroll.",
    ],
    tips: ["Start, end, grace minutes and half-day hours are per shift on Attendance → Shifts."],
  },
  {
    key: "request-policy", group: "HR", module: "hr.employees", title: "Request Policy", who: "HR", href: "/hr/requests/policy",
    summary: "Every kind of request, who can file it, and who approves it.",
    steps: [
      "Open HR → People → Compliance → Request Policy.",
      "Each row shows a request type, who can file it, where from, the approvers in order and how many are waiting.",
      "To change who approves, press Change approvers (Settings → Approval Chains).",
    ],
  },
  {
    key: "letters", group: "HR", module: "hr.employees", title: "Letters", who: "HR", href: "/hr/letters",
    summary: "Experience letters, salary certificates, appointment and warning letters.",
    steps: [
      "Open HR → People → Settings → Letter Management and choose a template, or edit the wording.",
      "Pick the employee: the letter fills in their name, designation, dates and salary from their record.",
      "Issue it: it's saved on their profile (Documents) and opens on the letterhead with Print and Download PDF buttons.",
      "Tick “Ask … to sign it” (on by default for joining, employment, offer and contract letters): the employee gets a notification and email, reads it in My Space → Documents and signs. Issued letters show “Waiting for signature” or “✓ Signed” with the date; the printed letter carries their signature, name, time and IP.",
      "Documents uploaded on an employee's profile (e.g. a contract PDF) can also be sent for signature: tick “Ask the employee to sign it” when uploading.",
    ],
  },
  {
    key: "exits", group: "HR", module: "hr.employees", title: "End of employment", who: "HR", href: "/hr/exits",
    summary: "Resignations and terminations: notice, last day, exit checklist and leavers.",
    steps: [
      "Record an exit from the employee's profile (Record exit): type, notice date, last working day and reason.",
      "HR → People → End Of Employment → Exits lists everyone serving notice with their last day and checklist progress, and who left in the last 12 months.",
      "On the last day, complete the exit: they're marked as left and their login is switched off.",
      "For people who left before AMS, tick “They have already left” when recording the exit.",
    ],
  },
  {
    key: "recruitment", group: "HR", module: "hr.recruitment", title: "Recruitment", who: "HR, managers", href: "/hr/recruitment",
    summary: "Job openings and a pipeline of candidates for each.",
    steps: [
      "Open HR → Recruitment and create an opening (title, department, branch, how many people).",
      "Add candidates with their CV; move them through the stages (applied, shortlisted, interview, offer, hired).",
      "Record interviews and their outcome; hire the successful candidate to create their employee record.",
    ],
  },
  {
    key: "password-vault", group: "HR", title: "Password vault (work logins)", who: "HR, Super Admins, every employee for their own", href: "/hr/employees",
    summary: "Each employee's work logins (portals, email, Wi-Fi…) on their profile, encrypted, shown only after re-entering your password, every access recorded.",
    steps: [
      "Open an employee → Credentials tab (employees see their own under My profile → My work logins).",
      "+ Add a work login: what it's for, username, password, website and notes. The password and notes are encrypted before they're saved.",
      "Reveal or Copy: AMS asks for your own AMS password once, then stays open for 10 minutes. Edit changes the details (leave the password empty to keep it); the bin deletes it.",
      "Access log lists who added, revealed, copied, changed or deleted each login, when, and from which internet address.",
      "Who can see it: the employee, Super Admins, and roles given HR → Password vault (Settings → Roles), limited to their scope (own team / branch / all).",
    ],
  },
  {
    key: "interviews", group: "HR", module: "hr.recruitment", title: "Interview scheduler and scorecards", who: "HR, managers, interviewers", href: "/hr/recruitment/interviews",
    summary: "Book interviews with a time, length and place or video link, invite the candidate, and score them afterwards.",
    steps: [
      "Open a candidate → Schedule an interview: date and time, length (15–90 min), In office / Video call / Phone, the interviewer, the place or the video link.",
      "Tick Email the invitation: the candidate gets the time, place or link and an Add to Google Calendar link. No email? Use Send invite on WhatsApp on the interview. The interviewer gets a notification.",
      "If the interviewer already has an interview at that time AMS says so; pick another time or tick Book anyway.",
      "HR → Recruitment → Interviews shows every interview by day with its start and end time, candidate, job, interviewer and place (Join video call for video). My interviews shows only yours. Waiting for a scorecard lists past interviews nobody has scored.",
      "After the interview: rate Communication, Experience / skills, Attitude, Sales sense and Culture fit (1–5 stars), write notes, choose Hire / Maybe / Don't hire and Save scorecard. The average shows as ★ on the interview. Mark no-show or cancelled when needed.",
    ],
  },
  {
    key: "performance", group: "HR", module: "hr.performance", title: "Performance reviews", who: "HR, managers", href: "/hr/performance",
    summary: "Review cycles: employees rate themselves, then their line manager completes the review.",
    steps: [
      "Open HR → Assessment → Performance and start a review cycle (period and who it covers).",
      "Each employee fills in their self-review in My Space; then their line manager rates them.",
      "HR sees progress and results in Assessment → Reports. Criteria are set in Assessment → Settings → Performance.",
    ],
  },
  {
    key: "probation", group: "HR", module: "hr.performance", title: "Probation evaluation", who: "HR, managers", href: "/hr/probation",
    summary: "Rate probationers before their probation ends, then confirm, extend or end.",
    steps: [
      "Open HR → Assessment → Probations → Probation Evaluation to see who is due.",
      "The line manager rates each probationer against the criteria.",
      "HR then confirms them, extends probation, or ends their employment. AMS reminds HR before probation ends.",
    ],
  },
  {
    key: "shifts", group: "HR", module: "hr.attendance", title: "Shifts & custom schedules", who: "HR", href: "/hr/attendance/shifts",
    summary: "Set the company's working hours, who works which shift, and special hours for one person.",
    steps: [
      "Open HR → Attendance → Shifts. Each card is a shift with its hours, working days and the people on it.",
      "Press “+ Add shift” (or Edit on a card): set start, end, how many minutes until someone counts as late, and the half-day rule.",
      "Use “Move people to a shift” to put several people on a shift at once.",
      "For one person with their own timings (part-time, fixed late hours), fill “Custom attendance for one employee”. Saving again updates it.",
      "A shift nobody is on can be deleted from its card.",
    ],
    tips: ["Late, half day and overtime on the Time Sheet all follow the person's shift.", "Day-by-day changes (a different shift on one date, a day off) are made in Scheduling."],
  },
  {
    key: "scheduling", group: "HR", module: "hr.attendance", title: "Scheduling (roster)", who: "HR, managers", href: "/hr/attendance/schedule",
    summary: "Plan who works which shift each day.",
    steps: [
      "Open HR → Attendance → Scheduling and pick the week or month.",
      "Click a person's day to give them a different shift, custom hours, or a day off.",
      "Attendance is judged against this plan; approved shift-adjustment and shift-swap requests appear here automatically.",
    ],
  },
  {
    key: "attendance-logs", group: "HR", module: "hr.attendance", title: "Attendance logs", who: "HR", href: "/hr/attendance/logs",
    summary: "Every machine punch, web check-in and attendance change — who, when and what it was before.",
    steps: [
      "Open HR → Attendance → Attendance Logs and filter by employee, date or type.",
      "Each entry shows what happened and who did it; corrections show the value before and after.",
      "Entries can't be edited; only a Super Admin can delete one, and that is recorded too.",
    ],
  },
  {
    key: "device-changes", group: "HR", module: "hr.attendance", title: "Device change approvals", who: "HR", href: "/hr/attendance/device-changes",
    summary: "With the device lock on, each employee checks in from one registered phone or computer.",
    steps: [
      "An employee's first device is registered automatically.",
      "If they check in from a new phone or computer, it waits for HR approval here (and in Approvals).",
      "Approve to switch them to the new device, or reject it.",
    ],
  },
  {
    key: "payslips-vouchers", group: "HR", module: "hr.payroll", title: "Payslips and vouchers", who: "HR, payroll", href: "/hr/payroll/payslips", paths: ["/hr/payroll/vouchers"],
    summary: "Payslips for staff, and the bank transfer list for paying them.",
    steps: [
      "After a payroll run is approved, its payslips appear in HR → Payroll → Payslips and in each employee's My Space → Payslips.",
      "HR → Payroll → Vouchers shows who gets how much and into which account.",
      "Download the bank transfer list as CSV for your bank's bulk upload, then mark the run as paid.",
    ],
  },
  {
    key: "settlements", group: "HR", module: "hr.payroll", title: "Final settlement", who: "HR, payroll", href: "/hr/payroll/settlements",
    summary: "The last payment for someone leaving.",
    steps: [
      "Open HR → Payroll → Final Settlement: it lists people serving notice or who left in the last six months.",
      "Open a person: AMS adds the last salary, unused leave, approved claims and pay items, and recovers loans and advances.",
      "Adjust if needed, approve, and print the settlement statement.",
    ],
  },
  {
    key: "pay-items", group: "HR", module: "hr.payroll", title: "Commission, late sittings and rewards", who: "HR, payroll", href: "/hr/payroll/items/commission", paths: ["/hr/payroll/items/late-sittings", "/hr/payroll/rewards"],
    summary: "Extra pay items added to the month's payroll.",
    steps: [
      "Commission comes from the CRM: won deals closed this month that have a commission % on the deal.",
      "Late sittings: enter the number of extra-hour sittings per person for the month.",
      "Rewards: bonuses and spot awards for an employee and month.",
      "All of these are added automatically when that month's payroll is calculated.",
    ],
  },
  {
    key: "payroll-banks", group: "HR", module: "hr.payroll", title: "Disbursement banks", who: "HR, payroll", href: "/hr/payroll/banks", paths: ["/hr/payroll/account-types"],
    summary: "The company accounts salaries are paid from.",
    steps: [
      "Open HR → Payroll → Settings → Disbursement Banks and add the company's salary account(s).",
      "Mark one as default: it appears on payroll vouchers.",
    ],
  },
  {
    key: "loans-expenses", group: "HR", module: "hr.expenses", title: "Loans, advances and expenses", who: "HR, payroll", href: "/hr/expenses",
    summary: "Claims and borrowing, approved through the approval chain and settled via payroll.",
    steps: [
      "Staff ask for a loan, advance or expense claim in My Space → Requests → Expenses & loans.",
      "It goes through the approval chain (line manager, then HR).",
      "Approved expenses are paid with the next payroll; loan installments are deducted each month until it's repaid. HR → Payroll → Balances shows what's outstanding.",
    ],
  },
  {
    key: "engagement", group: "HR", module: "hr.employees", title: "Engagement surveys", who: "HR", href: "/hr/engagement",
    summary: "Short pulse surveys to hear how people feel.",
    steps: [
      "Open HR → People → Settings → Employee Engagement and create a survey with a few questions.",
      "Everyone with a login is notified and answers in My Space → Surveys.",
      "Results appear here as they come in.",
    ],
  },
  {
    key: "hr-settings", group: "HR", module: "hr.employees", title: "HR settings", who: "HR", href: "/settings/hr",
    summary: "Organisation, shifts, holidays, leave types, checklists and approval chains.",
    steps: [
      "Branches, departments and designations: the organisation lists used across HR.",
      "Holidays: public holidays per branch; attendance counts them automatically.",
      "Leave types: quota per year, paid or unpaid, granted yearly or earned monthly.",
      "Checklists: onboarding and exit steps. Approval chains: who approves each request type, in order.",
    ],
  },
  {
    key: "hr-reports", group: "HR", module: "reports.hr", title: "HR reports", who: "HR, management", href: "/reports/hr",
    summary: "Headcount, joiners, leavers, attendance, leave and payroll reports.",
    steps: [
      "Open HR → Reports, pick the period, and open the report you need.",
      "Each report can be filtered by branch and department and downloaded.",
    ],
  },
  {
    key: "hr-requests", group: "My Space", title: "Making a request", who: "Everyone", href: "/hr/requests",
    summary: "Work from home, overtime, travel, official duty, tickets and more.",
    steps: [
      "Open Requests (or HR → Requests) and choose what you need.",
      "Fill in the form and send it: it goes to its approvers in order (usually your line manager, then HR).",
      "You're notified of the decision; see all your requests in Approvals → My requests.",
    ],
  },
  {
    key: "attendance", group: "HR", module: "hr.attendance", title: "Attendance and the machine", who: "HR", href: "/hr/attendance", chapter: "attendance", paths: ["/hr/attendance/machines", "/hr/attendance/reports"],
    summary: "Daily attendance, the monthly register, corrections and the attendance machine.",
    steps: [
      "HR → Attendance → Daily attendance shows today: present, late, absent, on leave. Switch to Monthly register for the whole month (50 people per page).",
      "Click a day in the register to correct it; every change is logged in Attendance logs.",
      "HR → Attendance → Attendance Machines: connect a ZKTeco machine by IP (port 4370) or Cloud Server, or import the USB file.",
      "Machines shows one card per machine: online or offline, last read, today's punches and how many machine users are mapped. Click Map users (or the machine name) to map them.",
      "Mapping: pick a machine user and an employee — current or old (people who left are listed under Old employees). Every unmapped user has its own Map button with the likely employee already picked. Auto-map tries current employees first, then old ones. Earlier punches of a newly mapped user go into their attendance.",
      "Logs → Raw machine punches lists every punch grouped by day (old employees marked Left, unmapped ones with Map now); Fetch history shows each fetch with the 24-hour success rate.",
      "Attendance → Anomalies lists patterns worth a word with the employee over the last 14–90 days: late several days in a row, late often, forgot to check out, absent next to an off day (long weekends), checked in away from the office and days over 13 hours. Red = serious.",
    ],
  },
  {
    key: "leave", group: "HR", module: "hr.leave", title: "Leave", who: "HR, managers", href: "/hr/leave", chapter: "leave",
    summary: "Leave requests, approvals, balances and encashment.",
    steps: [
      "Employees apply from My Space → Requests → Leave; the request goes to their line manager, then HR.",
      "Approve or reject from Approvals. Approved leave shows on attendance automatically.",
      "Balances show entitlement, carry forward, used and available per leave type; the Encashment tab pays out unused annual leave.",
    ],
  },
  {
    key: "approvals", group: "HR", title: "Approvals inbox", who: "Managers, HR", href: "/approvals", chapter: "leave",
    summary: "One place for every request waiting for you: leave, corrections, expenses, profile changes, promotions…",
    steps: [
      "Open Approvals → Waiting for me.",
      "Open a request to see the details and its approval steps, then Approve or Reject (with a comment).",
      "My requests shows what you've sent and where it is.",
    ],
  },
  {
    key: "payroll", group: "HR", module: "hr.payroll", title: "Running payroll", who: "Payroll / accounts", href: "/hr/payroll", chapter: "payroll",
    summary: "Monthly salaries with attendance, leave, tax, loans, expenses and commission worked out for you.",
    steps: [
      "HR → Payroll → Payrolls → pick the month and press Create & calculate.",
      "Check the salary sheet: unpaid leave, absents, tax, loans, expenses, rewards and commission are already applied.",
      "Approve the run; payslips appear in each employee's My Space.",
      "The Payroll tabs also hold Payslips, Salary revisions (increments with approval), Loans & expenses and Final settlement.",
    ],
    tips: ["“Do Not Use in Payroll” on an employee's salary tab leaves them out of runs."],
  },

  // ── My Space
  {
    key: "check-in", group: "My Space", title: "Checking in and out", who: "Every employee", href: "/me/attendance", chapter: "myspace",
    summary: "Mark your attendance from your phone or computer, and fix mistakes.",
    steps: [
      "Open My Space → Attendance and press Check in when you arrive and Check out when you leave.",
      "Allow location if asked — it shows whether you were at the office.",
      "Forgot to punch? Request a correction for that day; your manager approves it.",
      "Payday: when you press Mark as paid, everyone gets a “Salary paid” notification and anyone whose payslip wasn't emailed yet gets it by email. Send payslips on WhatsApp (on the payroll month) has a WhatsApp button per employee with the message and payslip link written in.",
    ],
  },
  {
    key: "my-leave", group: "My Space", title: "Leave, requests and payslips", who: "Every employee", href: "/me/leave", chapter: "myspace",
    summary: "Apply for leave, raise requests (WFH, overtime, expenses…) and download payslips.",
    steps: [
      "My Space → Requests → Leave: choose the type and dates and submit; you'll be notified when it's approved.",
      "HR → Requests → pick the type (work from home, official duty, overtime, travel, general tickets and more) → Request. Each type also has its Approvals list.",
      "Payslips: open or print each month's payslip.",
      "Requests → My requests shows everything you've asked for and its status.",
    ],
  },

  // ── Admin
  {
    key: "users-roles", group: "Admin", module: "settings.users", title: "Users and roles", who: "Super Admin, admins", href: "/settings/users", chapter: "admin",
    summary: "Who can sign in, and what each role can see and do.",
    steps: [
      "Settings → Users → New user: name, email, branch, who they report to, roles and a starting password.",
      "Settings → Roles & Permissions: open a role and set each module's access — Read, Add, Edit, Delete, Export, Approve, Reassign, Import, Bulk actions, Move back/reopen, Listen to recordings.",
      "Scopes: Own items, their Team (everyone reporting to them), their Branch, or All.",
      "Changes apply on the person's next page load.",
      "Tick several users (the top box ticks everyone) for bulk actions: add / remove / set a role, branch, reports to, activate, deactivate, send login email. Super Admins can also delete users and set passwords from a format.",
      "Set passwords from a format: type a rule like {First}@{year} or {username}@123 (click the parts to add them); the example shows the result. Leave “ask them to choose their own at the next sign-in” ticked. Your own password is never changed, nothing is emailed, and anyone whose result is under 8 characters is skipped.",
    ],
  },
  {
    key: "access-exceptions", group: "Admin", module: "settings.roles", title: "Access exceptions for one person", who: "Super Admin, admins", chapter: "admin",
    summary: "Give someone a bit more or less than their role without making a new role.",
    steps: [
      "Settings → Users → open the person → Access exceptions.",
      "Pick the app tab (CRM, HR, Finance…) or search for a feature. Each feature shows only the actions it has: Read, Add, Edit, Delete, Export… The tabs stay at the top while you scroll, with a row of links to each section (Leads, Deals, Calls…): click one to jump there.",
      "Each box shows what their roles give (marked “role”). Choose another level — No access, Own only, Team, Branch or Everyone — to change just that permission; it turns amber and says “changed”.",
      "Back to role undoes a feature's changes. Press Save access; it applies on their next page load.",
    ],
  },
  {
    key: "field-rules", group: "Admin", module: "settings.roles", title: "Field rules: hide or mask sensitive data", who: "Super Admin, admins", chapter: "admin",
    summary: "Hide or mask fields such as lead phone numbers, deal values, salary, CNIC and bank details per role.",
    steps: [
      "Settings → Roles & Permissions → open a role → Field rules.",
      "Choose Full access, See but can't change, Masked (0300•••4567) or Hidden for each field.",
      "Masked lead phones can still be called and messaged from AMS — the number just never shows.",
      "People always see their own profile in full.",
    ],
  },
  {
    key: "sign-in-hours", group: "Admin", superAdmin: true, title: "Sign-in hours, two-step login and auto sign-out", who: "Super Admin", href: "/settings/security", chapter: "admin",
    summary: "Control when people can use AMS and how they sign in.",
    steps: [
      "Roles & Permissions → a role → Sign-in hours: set the days and times that role may use AMS.",
      "My profile → Two-step login: set up Google or Microsoft Authenticator for yourself first.",
      "Settings → Security: require two-step login for Super Admins or everyone, and sign people out after some idle minutes.",
    ],
  },
  {
    key: "view-as", group: "Admin", superAdmin: true, title: "View as another user", who: "Super Admin", chapter: "admin",
    summary: "See AMS exactly as someone else does to check their access — read-only.",
    steps: [
      "Settings → Users → open the person → View as.",
      "A yellow bar shows you're viewing as them; nothing can be saved while it's on.",
      "Press Exit on the bar to go back to your own account. Every View as is in the audit log.",
    ],
  },
  {
    key: "features", group: "Admin", module: "settings.company", title: "Turning features on and off", who: "Super Admin, admins", href: "/settings/features", chapter: "admin",
    summary: "Hide whole features your company doesn't use (calls, inventory, payroll, recruitment…).",
    steps: [
      "Settings → Features and switch off what you don't use.",
      "It disappears from everyone's menus; its data is kept and comes back when you switch it on.",
    ],
  },
  {
    key: "layouts", group: "Admin", superAdmin: true, title: "Layouts, company settings and the audit log", who: "Super Admin", href: "/settings/layouts", chapter: "admin",
    summary: "Arrange menus per role, set company details, and see who changed what.",
    steps: [
      "Settings → Layouts: per app and role, hide menu items, reorder sections and set the start page.",
      "CRM → Settings → CRM layouts → Minimal layout: pick a role (e.g. Agent) and press Use Minimal layout. They get a short simple menu (CRM home, My day, My leads, All leads, Follow-ups, Tasks, Closed deals, Dialer, Callbacks, Units) opening on My day. Edit it afterwards like any layout.",
      "Settings → Company & Branches, CRM Settings (stages, sources, on-hold rules) and HR Settings (codes, departments, leave types, approval chains); shifts are on HR → Attendance → Shifts.",
      "Settings → Audit Log lists every important change with who and when.",
      "Company & Branches → Sample data loads or removes demo data for training.",
    ],
  },
  ...FINANCE_TUTORIALS,
  ...ADMIN_EXTRA_TUTORIALS,
  ...NEW_TUTORIALS,
  ...MARKETING_TUTORIALS,
  ...INVENTORY_IMPORT_TUTORIALS,
];

// Company-wide feature switches (Settings → Features). A switched-off feature disappears from every menu and its
// pages show a notice instead; its data is kept, so switching it back on restores everything.
import { db } from "./db";
import { memo } from "./memo";

/**
 * Every switch belongs to an app. `app-*` keys are the master switch for a whole app (all its pages and menus);
 * the rest switch one feature inside it. Every new app or feature gets an entry here (Settings → Apps & features).
 */
export const APP_SWITCHES = [
  { app: "crm", label: "CRM", about: "Leads, deals, contacts, calls, inventory and CRM reports" },
  { app: "hr", label: "HR", about: "Employees, attendance, leave, payroll and HR reports" },
  { app: "finance", label: "Finance", about: "Wallets, expenses, bills, P&L and the boss's finance view" },
  { app: "marketing", label: "Marketing", about: "Campaigns and ad spend, ad accounts and payments, post reminders and the creative library" },
  { app: "invoices", label: "Invoices", about: "Invoices with approval and e-signatures (links already sent to clients keep working)" },
  { app: "chat", label: "Messenger", about: "Chat between colleagues (the chat icon disappears too)" },
  { app: "boss", label: "Boss dashboard", about: "The owner's overview of sales, HR and money" },
  { app: "ai", label: "AMS Assistant (AI)", about: "Ask AMS anything in English, Urdu or Roman Urdu; it only sees what each person may see. Needs the AI key on the server." },
] as const;
export type AppSwitch = (typeof APP_SWITCHES)[number]["app"];

export const FEATURES = [
  // Master switches: switched off, the app leaves the app list and everyone's menus; its data is kept.
  { key: "app-crm", label: "CRM app", group: "CRM", app: "crm", paths: ["/dashboard", "/crm", "/calls", "/inventory", "/reports/agents", "/reports/targets", "/reports/lost", "/reports/activity", "/settings/crm", "/settings/bitrix-import", "/settings/bitrix-sync"], about: "" },
  { key: "app-hr", label: "HR app", group: "HR", app: "hr", paths: ["/hr", "/reports/hr", "/settings/hr", "/approvals"], about: "" },
  { key: "app-finance", label: "Finance app", group: "Finance", app: "finance", paths: ["/finance"], about: "" },
  { key: "app-marketing", label: "Marketing app", group: "Marketing", app: "marketing", paths: ["/marketing"], about: "" },
  { key: "mkt-adslive", label: "Ads live (Meta)", group: "Marketing", app: "marketing", paths: ["/marketing/ads"], about: "Connected Meta ad accounts as a report: running campaigns, spend, leads, cost per lead (Meta's and real AMS leads), CTR, CPC, balance" },
  { key: "mkt-campaigns", label: "Campaigns & ad spend", group: "Marketing", app: "marketing", paths: ["/marketing/campaigns"], about: "Budget, spend, leads, cost per lead, visits, deals and return per campaign" },
  { key: "mkt-accounts", label: "Ad accounts & payments", group: "Marketing", app: "marketing", paths: ["/marketing/accounts"], about: "Top-ups split into ad credit, tax and bank charges; receipts read; bank lines matched" },
  { key: "mkt-posts", label: "Post reminders", group: "Marketing", app: "marketing", paths: ["/marketing/posts"], about: "A pop-up asking everyone to like, share or repost a new post, with who did it" },
  { key: "mkt-library", label: "Creative library", group: "Marketing", app: "marketing", paths: ["/marketing/library"], about: "Graphics, videos, brochures and payment plans by project, for everyone to download" },
  { key: "app-invoices", label: "Invoices app", group: "Invoices", app: "invoices", paths: ["/invoices"], about: "" },
  { key: "app-chat", label: "Messenger", group: "Messenger", app: "chat", paths: ["/chat"], about: "" },
  { key: "app-boss", label: "Boss dashboard", group: "Boss dashboard", app: "boss", paths: ["/boss"], about: "" },
  { key: "app-ai", label: "AMS Assistant", group: "AMS Assistant", app: "ai", paths: ["/assistant"], about: "" },
  { key: "ai-homi", label: "Homi button on every page", group: "AMS Assistant", app: "ai", paths: [], about: "Homi, the Ask AMS house bot, sits at the bottom right of every page and opens the chat as a pop-up (or in its own window). Off: Ask AMS is only in its own app." },
  { key: "ai-agent-actions", label: "Assistant: do things for me", group: "AMS Assistant", app: "ai", paths: [], about: "The assistant may prepare changes (add a lead, a follow-up or a note, move a lead's stage) that the person confirms with a button. Only what that person may do themselves. Off until you switch it on." },
  { key: "ai-voice", label: "Assistant: voice and call mode", group: "AMS Assistant", app: "ai", paths: [], about: "Speak instead of typing (English / Roman Urdu or Urdu), answers read aloud, and hands-free call mode. Uses the browser's own speech. Off until you switch it on." },
  { key: "calls", label: "Calls (calling centre)", group: "CRM", app: "crm", paths: ["/calls"], about: "Dialer, campaigns, callbacks, wallboard, softphone" },
  { key: "inventory", label: "Property inventory", group: "CRM", app: "crm", paths: ["/inventory"], about: "Projects, units and listings" },
  { key: "targets", label: "Targets & leaderboard", group: "CRM", app: "crm", paths: ["/reports/targets"], about: "Monthly calls, visits and deals goals per agent" },
  { key: "matches", label: "Property-match alerts", group: "CRM", app: "crm", paths: ["/crm/matches"], about: "Tell agents when a new or freed-up unit fits their leads" },
  { key: "offline-mode", label: "Mobile offline mode", group: "CRM", app: "crm", paths: [], about: "Phones and the AMS app keep each person's own open leads (phone numbers only if they may see them), follow-ups for the next 7 days and the projects' prices and plans. With no signal, AMS opens a saved offline page: search, call, read the plan, and write notes that are sent when the internet is back. Saved data is cleared on sign-out, after 7 days, or when this is switched off. Off until you switch it on." },
  { key: "workflows", label: "Workflows (when this happens, do that)", group: "CRM", app: "crm", paths: ["/settings/workflows"], about: "Super Admin builds automatic steps: when a deal is booked / closed / cancelled, an expense is added, an HR request is sent or decided, a client instalment is overdue, someone is late again and again or a lead comes in — tell chosen people (in AMS and by email), add a task or write a note. Off until you switch it on." },
  { key: "leak-guard", label: "Leak guard", group: "CRM", app: "crm", paths: ["/settings/leak-guard"], about: "Watches how client data could leave without an export: many leads opened in a short time, leads opened at night, other agents' leads, copying and printing on lead pages, a client's phone number swapped, big list views. Super Admins get an alert when someone passes the limits, and a page per person with what they opened. Super Admins aren't watched. Off until you switch it on." },
  { key: "crm-ai-matcher", label: "Matches: find with AI", group: "CRM", app: "crm", paths: ["/crm/matches/find"], about: "Type what the client wants in English, Urdu or Roman Urdu; AMS finds the listings and projects that fit, then similar ones, with a shortlist to send. Uses the AI service when it is set up on the server. Off until you switch it on." },
  { key: "summary", label: "Morning summary", group: "CRM", app: "crm", paths: [], about: "A daily 'your day' notification for every agent" },
  { key: "templates", label: "Message templates", group: "CRM", app: "crm", paths: ["/crm/templates"], about: "Ready-made WhatsApp and email messages on every lead" },
  { key: "visits", label: "Site visits", group: "CRM", app: "crm", paths: ["/crm/visits"], about: "Log site visits (for your lead, for a colleague, or a client not in AMS) and check in with phone GPS" },
  { key: "merge", label: "Duplicate merge", group: "CRM", app: "crm", paths: ["/crm/duplicates"], about: "Find leads with the same phone and merge them" },
  { key: "lostreasons", label: "Lost-reason analysis", group: "CRM", app: "crm", paths: ["/reports/lost"], about: "Why deals and leads are lost, by source and agent" },
  { key: "activityfeed", label: "Person activity feed", group: "CRM", app: "crm", paths: ["/reports/activity"], about: "Everything one person did, day by day" },
  { key: "weekly", label: "Boss weekly email", group: "CRM", app: "crm", paths: [], about: "Monday email with last week's sales and HR numbers" },
  { key: "holdexpiry", label: "Unit hold expiry", group: "CRM", app: "crm", paths: [], about: "Units put on hold by hand become available again after a set number of days" },
  { key: "automations", label: "Lead automations", group: "CRM", app: "crm", paths: ["/crm/automations"], about: "Rules that act on leads in bulk" },
  { key: "crm-home", label: "CRM home", group: "CRM", app: "crm", paths: ["/dashboard"], exact: true, about: "The CRM start page with today's numbers" },
  { key: "crm-sla", label: "Leads: response time (SLA)", group: "CRM", app: "crm", paths: ["/reports/sla"], about: "New leads must be contacted within 15 minutes (Settings → CRM); late ones alert the agent and their manager, with a response-time report. Off until you switch it on." },
  { key: "crm-contact-process", label: "Leads: contact process", group: "CRM", app: "crm", paths: ["/settings/crm/contact-process"], about: "Step-by-step guide on new leads (first call, WhatsApp intro, retries) with tips and ready messages; steps are changed in Settings → CRM → Contact process" },
  { key: "crm-leave-cover", label: "Leads: leave cover", group: "CRM", app: "crm", paths: ["/settings/crm/leave-cover"], about: "While an agent is on leave, move their open leads to a colleague and give them back after (Settings → CRM → Leave cover). Off until you switch it on." },
  { key: "crm-cadence", label: "Leads: follow-up plans", group: "CRM", app: "crm", paths: [], about: "Pick a plan on a lead (e.g. call on day 1, 3, 7 and 14) and every follow-up is scheduled for the agent" },
  { key: "crm-sourceroi", label: "Reports: source ROI", group: "CRM", app: "crm", paths: ["/reports/sources"], about: "Per source: money spent, leads, deals, commission earned and return on the spend" },
  { key: "crm-scorecard", label: "Reports: agent scorecard PDF", group: "CRM", app: "crm", paths: [], about: "A one-page monthly PDF per agent, sent to them and their manager on the 1st" },
  { key: "crm-areaassign", label: "Leads: area-based assignment (with approval)", group: "CRM", app: "crm", paths: ["/crm/area-assign"], about: "New leads are matched to agents who know that area; a Super Admin confirms before they're reassigned" },
  { key: "crm-dayend", label: "My day: end-of-day summary", group: "CRM", app: "crm", paths: [], about: "Each agent's day (calls, leads worked, visits, deals) sent to their manager in the evening" },
  { key: "crm-myday", label: "My day", group: "CRM", app: "crm", paths: ["/crm/my-day"], about: "Each agent's list for today" },
  { key: "crm-followups", label: "Follow-ups", group: "CRM", app: "crm", paths: ["/crm/follow-ups"], about: "Follow-ups due and overdue" },
  { key: "report-crm", label: "CRM report", group: "CRM", app: "crm", paths: ["/reports/crm", "/api/export/crm-report"], about: "Everything about leads for a period in one place: top numbers vs the period before, funnel, needs action, sources / ads / areas / projects, agents, per day, lost reasons" },
  { key: "report-shuffled", label: "Shuffled leads report", group: "CRM", app: "crm", paths: ["/reports/shuffled"], about: "Old leads re-given by a reshuffle, counted apart from new leads: who got them, contacted or not, what happened next" },
  { key: "crm-meetings", label: "Meetings", group: "CRM", app: "crm", paths: ["/crm/meetings"], about: "Agents add their client meetings (planned or held); managers see their team's; held meetings count in the agent report" },
  { key: "crm-tasks", label: "Tasks & calendar", group: "CRM", app: "crm", paths: ["/crm/tasks"], about: "Tasks and the calendar" },
  { key: "crm-focus", label: "Focus", group: "CRM", app: "crm", paths: ["/crm/focus"], about: "One lead at a time, best first" },
  { key: "crm-dealimport", label: "Import deals from Excel", group: "CRM", app: "crm", paths: ["/crm/deals/import"], about: "Bring closed deals in from a spreadsheet with their commission form" },
  { key: "crm-deals", label: "Deals", group: "CRM", app: "crm", paths: ["/crm/deals"], about: "Committed deals only: token / booking, finalizing, down payment due, closed, cancelled" },
  { key: "crm-dealreport", label: "Deals report", group: "CRM", app: "crm", paths: ["/crm/deals/report"], about: "Bookings, closings, cancellations, value and commission per agent, by month" },
  { key: "crm-dealclient", label: "Deals: client page link", group: "CRM", app: "crm", paths: [], about: "A link for the client showing their token, down payment and payment schedule (no login)" },
  { key: "crm-dealhealth", label: "Deals: health score", group: "CRM", app: "crm", paths: [], about: "Red / amber / green on each deal from overdue payments, days stuck in a stage, missing papers and the handover" },
  { key: "crm-collections", label: "Deals: instalment collection center", group: "CRM", app: "crm", paths: ["/crm/collections"], about: "Every client's unpaid instalments in one list: overdue first as a call list, a ready WhatsApp reminder, collected this month and the next 3 months' forecast. Off until you switch it on." },
  { key: "crm-dealhandover", label: "Deals: handover checklist", group: "CRM", app: "crm", paths: [], about: "After closing: final payment, possession letter, keys, utilities, NOC and feedback, with who did each and when" },
  { key: "crm-dealsplit", label: "Deals: commission split", group: "CRM", app: "crm", paths: [], about: "Several agents, a CSR or a partner sharing one deal's commission, each with their % or amount and paid / not paid" },
  { key: "crm-dealpapers", label: "Deals: token receipt & booking form", group: "CRM", app: "crm", paths: [], about: "Print-ready token receipt and booking form PDFs made from the deal" },
  { key: "crm-dealdocs", label: "Deals: documents checklist", group: "CRM", app: "crm", paths: [], about: "Booking form, CNIC, token receipt, agreement and receipts on each deal, with what's missing" },
  { key: "crm-commissions", label: "Commission tracker", group: "CRM", app: "crm", paths: ["/crm/commissions"], about: "Each agent's commission on closed deals: pending, received from the developer, paid to the agent" },
  { key: "crm-contacts", label: "Contacts & companies", group: "CRM", app: "crm", paths: ["/crm/contacts"], about: "People and companies" },
  { key: "inv-logophotos", label: "Inventory: logo photos clean-up", group: "CRM", app: "crm", paths: ["/inventory/logo-photos"], about: "Finds the same picture (a logo) on many listings and swaps it for the default picture; the Zameen sync skips it afterwards" },
  { key: "inv-map", label: "Inventory: map search", group: "CRM", app: "crm", paths: ["/inventory/map"], about: "Listings on a map; draw an area to see only what's inside it" },
  { key: "inv-projects-ai", label: "Inventory: projects AI mode", group: "CRM", app: "crm", paths: ["/inventory/projects/ai"], about: "Super Admins upload a brochure and payment plans; AMS fills the whole project and pulls out the pictures" },
  { key: "inv-stock", label: "Inventory: project stock board", group: "CRM", app: "crm", paths: ["/inventory/projects/stock"], about: "Per project: units sold and booked from deals, what's still free, and the leads asking" },
  { key: "inv-expiry", label: "Inventory: listing expiry", group: "CRM", app: "crm", paths: [], about: "Listings asked \"still available?\" and not confirmed within 7 days go off market by themselves (agents get one-click confirm)" },
  { key: "inv-duplicates", label: "Inventory: duplicate listings", group: "CRM", app: "crm", paths: ["/inventory/duplicates"], about: "Finds the same property saved more than once (same Zameen number, title, owner phone or address with the same size and price) and merges the copies into one" },
  { key: "inv-projectfiles", label: "Inventory: project files & auto summary", group: "CRM", app: "crm", paths: [], about: "Brochures, payment plans, price lists and floor plans on each project, with a summary made from the brochure and payment plan, and a projects manager per project" },
  { key: "inv-share", label: "Inventory: share on WhatsApp", group: "CRM", app: "crm", paths: [], about: "Public listing page (photos, price, agent contact; no login) shared on WhatsApp" },
  { key: "inv-prices", label: "Inventory: price history & price drops", group: "CRM", app: "crm", paths: [], about: "Price per sq ft, each price change, and alerts to agents with matching leads when a price drops" },
  { key: "inv-import", label: "Inventory: import from Excel", group: "CRM", app: "crm", paths: ["/inventory/import"], about: "Bring listings in from a spreadsheet (prices like 2.5 Crore, sizes like 10 Marla understood)" },
  { key: "inv-zameen", label: "Inventory: Zameen sync", group: "CRM", app: "crm", paths: ["/inventory/zameen"], about: "Listings from the Zameen agency profile with photos, kept in sync, and given to their real agents from a sheet" },
  { key: "inv-similar", label: "Inventory: similar listings & area price check", group: "CRM", app: "crm", paths: [], about: "On a listing: similar properties nearby, and whether its price per sq ft is above or below the area's average" },
  { key: "inv-owner", label: "Inventory: owner link", group: "CRM", app: "crm", paths: [], about: "A link for the property owner showing views, enquiries, matching buyers, site visits and price history" },
  { key: "inv-projects", label: "Inventory projects", group: "CRM", app: "crm", paths: ["/inventory/projects", "/inventory?tab=projects"], about: "Projects with photos, payment plan, amenities and documents (details read from the brochure)" },
  { key: "inv-developers", label: "Inventory developers", group: "CRM", app: "crm", paths: ["/inventory/developers", "/inventory?tab=developers"], about: "Developers list" },
  { key: "inv-areas", label: "Inventory areas", group: "CRM", app: "crm", paths: ["/inventory/areas", "/inventory?tab=areas"], about: "Areas list" },
  { key: "calls-idle", label: "Calls: idle alert", group: "CRM", app: "crm", paths: [], about: "Supervisors are told when an agent makes no call for 20 minutes during calling hours" },
  { key: "calls-leaderboard", label: "Calls: leaderboard & streaks", group: "CRM", app: "crm", paths: [], about: "Top caller, most interested, best reach rate and target streaks on the wallboard" },
  { key: "calls-callbacks", label: "Calls: callbacks", group: "CRM", app: "crm", paths: ["/calls/callbacks"], about: "Calls to return" },
  { key: "calls-templates", label: "Calls: message templates", group: "CRM", app: "crm", paths: ["/calls/templates"], about: "WhatsApp message templates agents pick in the dialer" },
  { key: "calls-history", label: "Calls: history", group: "CRM", app: "crm", paths: ["/calls/history"], about: "Every call made" },
  { key: "calls-recordings", label: "Calls: recordings", group: "CRM", app: "crm", paths: ["/calls/recordings"], about: "Call recordings" },
  { key: "calls-groups", label: "Calls: campaign groups & tags", group: "CRM", app: "crm", paths: [], about: "Put campaigns in groups and tag them; group summaries, filters, and the dialer picker sorted by group" },
  { key: "calls-campaigns", label: "Calls: campaigns & batches", group: "CRM", app: "crm", paths: ["/calls/campaigns"], about: "Number lists split into batches per agent" },
  { key: "calls-batchreport", label: "Calls: batch reports", group: "CRM", app: "crm", paths: ["/calls/batches"], about: "Each batch start to finish (1st and 2nd round) with a WhatsApp report sent when the agent completes it; add more numbers to a batch" },
  { key: "calls-wallboard", label: "Calls: wallboard", group: "CRM", app: "crm", paths: ["/calls/wallboard"], about: "Live board of agents and batches" },
  { key: "calls-targets", label: "Calls: daily targets", group: "CRM", app: "crm", paths: ["/calls/targets"], about: "Daily calls / connected / interested targets per agent, shown on their dialer" },
  { key: "calls-reports", label: "Calls: reports & daily report", group: "CRM", app: "crm", paths: ["/calls/reports"], about: "Call reports and the end-of-shift report" },
  { key: "calls-endday", label: "Calls: end my day with a reason", group: "CRM", app: "crm", paths: [], about: "Agents end their calling day; no lead made or a missed target needs a reason, and the manager is told" },
  { key: "calls-besttime", label: "Calls: best time to call", group: "CRM", app: "crm", paths: [], about: "Learns the hour each number picks up and calls retries at that time first" },
  { key: "calls-numbercheck", label: "Calls: number check before import", group: "CRM", app: "crm", paths: [], about: "Before an import, shows wrong numbers, do-not-call, already called in other campaigns and existing leads, with what to skip" },
  { key: "calls-quality", label: "Calls: quality reviews", group: "CRM", app: "crm", paths: ["/calls/quality"], about: "Supervisors score agents' calls on four points; agents see their scores and notes" },
  { key: "calls-numberquality", label: "Calls: number quality report", group: "CRM", app: "crm", paths: ["/calls/reports?tab=numbers"], about: "Per campaign: reached, wrong, switched off, no answer, already known, and a grade for the data" },
  { key: "calls-missedcb", label: "Calls: missed call → call back", group: "CRM", app: "crm", paths: [], about: "A missed inbound call puts a call-back task on the right person's list (the lead's agent, the campaign agent, or whoever's phone rang)" },
  { key: "calls-dnc", label: "Calls: do-not-call list", group: "CRM", app: "crm", paths: ["/calls/dnc"], about: "Numbers never to call" },
  { key: "calls-outcomes", label: "Calls: own result buttons", group: "CRM", app: "crm", paths: ["/calls/outcomes"], about: "Rename, hide, reorder and add the dialer's result buttons" },
  { key: "calls-numbers", label: "Calls: numbers manager", group: "CRM", app: "crm", paths: ["/calls/numbers"], about: "Find numbers across campaigns; download, move to another batch / campaign / agent, or remove" },
  { key: "calls-phone", label: "Calls: phone system", group: "CRM", app: "crm", paths: ["/calls/phone-system"], about: "Softphone / phone line setup" },
  { key: "crm-dailyreport", label: "Daily leads report", group: "CRM", app: "crm", paths: ["/reports/daily"], about: "Yesterday's leads: received, assignments, contacted, still New Request; copy for WhatsApp, Excel, morning notice" },
  { key: "crm-visitsreport", label: "Site visits report", group: "CRM", app: "crm", paths: ["/reports/visits"], about: "Visits done / planned / missed per agent for a day, week or month; copy for WhatsApp (client names only)" },
  { key: "crm-periodreport", label: "Weekly & monthly report", group: "CRM", app: "crm", paths: ["/reports/weekly"], about: "Week / month vs the one before: conversion, agents compared, sources, trends" },
  { key: "crm-leadfields", label: "Lead fields (your own fields)", group: "CRM", app: "crm", paths: ["/settings/crm/lead-fields"], about: "Your own fields on every lead, with which roles see or change each one" },
  { key: "crm-agentreport", label: "Agent report", group: "CRM", app: "crm", paths: ["/reports/agent-report"], about: "One agent in full: score and rank, leads, calls, visits, deals, stages, follow-ups; copy as picture" },
  { key: "crm-agents", label: "Agent performance", group: "CRM", app: "crm", paths: ["/reports/agents"], about: "Per-agent results" },
  { key: "crm-automationhub", label: "Automation hub", group: "CRM", app: "crm", paths: ["/crm/automation"], about: "Lead connections and automatic rules" },
  { key: "dev-api", label: "Developer resources (API, webhooks, AI assistant)", group: "CRM", app: "crm", paths: ["/settings/developer"], about: "Inbound and outbound webhooks and the MCP server for AI assistants; switched off, every key stops working" },
  { key: "crm-bitrix", label: "Import from Bitrix", group: "CRM", app: "crm", paths: ["/settings/bitrix-import"], about: "Bring leads in from Bitrix24" },
  { key: "crm-bitrix-backup", label: "Bitrix backup to Google Drive", group: "CRM", app: "crm", paths: [], about: "Daily full copy of all Bitrix24 leads, activities and comments in Google Drive" },
  { key: "crm-bitrix-sync", label: "Bitrix sync", group: "CRM", app: "crm", paths: ["/settings/bitrix-sync"], about: "Keep AMS updated with new and changed Bitrix24 leads automatically" },
  { key: "crm-trash", label: "Leads trash", group: "CRM", app: "crm", paths: ["/crm/leads/trash"], about: "Deleted leads kept 30 days and restorable (deletes still go to the Trash when it's off)" },
  { key: "crm-layouts", label: "CRM layouts", group: "CRM", app: "crm", paths: ["/crm/settings/layouts"], about: "Menus per role" },
  { key: "hr-dashboard", label: "HR dashboard", group: "HR", app: "hr", paths: ["/hr"], exact: true, about: "HR start page with widgets" },
  { key: "hr-employees", label: "Employees", group: "HR", app: "hr", paths: ["/hr/employees"], about: "Employee list and profiles" },
  { key: "hr-change-log", label: "HR change log", group: "HR", app: "hr", paths: ["/hr/change-log", "/api/export/hr-change-log"], about: "Super Admin: who changed attendance, salary, payroll or profiles, with before / after" },
  { key: "hr-organization", label: "Organization & reporting lines", group: "HR", app: "hr", paths: ["/hr/organization"], about: "Departments, heads and who reports to whom" },
  { key: "hr-salaryrev", label: "Salary revisions", group: "HR", app: "hr", paths: ["/hr/salary-revisions"], about: "Increments and promotions" },
  { key: "hr-encashment", label: "Leave encashment", group: "HR", app: "hr", paths: ["/hr/leave-encashment"], about: "Unused leave paid out" },
  { key: "hr-exits", label: "End of employment", group: "HR", app: "hr", paths: ["/hr/exits"], about: "Resignations, exits and settlements" },
  { key: "hr-attendance", label: "Attendance (whole section)", group: "HR", app: "hr", paths: ["/hr/attendance", "/me/attendance"], about: "Daily attendance, check-in and everything under it" },
  { key: "hr-schedule", label: "Scheduling (roster)", group: "HR", app: "hr", paths: ["/hr/attendance/schedule"], about: "Shift roster per day" },
  { key: "hr-shifts", label: "Shifts", group: "HR", app: "hr", paths: ["/hr/attendance/shifts"], about: "Shift timings" },
  { key: "hr-attrules", label: "Employee attendance rules", group: "HR", app: "hr", paths: ["/hr/attendance/rules"], about: "Per-person overtime, grace time and salary cuts for lates and absences" },
  { key: "hr-anomalies", label: "Attendance anomalies", group: "HR", app: "hr", paths: ["/hr/attendance/anomalies"], about: "Late streaks, forgotten check-outs, absences next to off days, check-ins away from the office" },
  { key: "hr-attlogs", label: "Attendance logs", group: "HR", app: "hr", paths: ["/hr/attendance/logs"], about: "Raw punches and changes" },
  { key: "hr-riimport", label: "Import from ResourceInn", group: "HR", app: "hr", paths: ["/hr/attendance/logs/resourceinn"], about: "Bring ResourceInn punches, shifts, holidays and leave into AMS" },
  { key: "hr-devicechanges", label: "Device change approvals", group: "HR", app: "hr", paths: ["/hr/attendance/device-changes"], about: "Approve check-ins from a new phone" },
  { key: "hr-machines", label: "Attendance machines", group: "HR", app: "hr", paths: ["/hr/attendance/machines"], about: "ZKTeco machines, mapping and fetch" },
  { key: "hr-machinetransfer", label: "Machine transfer", group: "HR", app: "hr", paths: ["/hr/attendance/machines/transfer"], about: "Copy or move employees from one attendance machine to another" },
  { key: "hr-attreports", label: "Attendance reports", group: "HR", app: "hr", paths: ["/hr/attendance/reports"], about: "Report templates and scheduled emails" },
  { key: "me-dayreport", label: "Daily work report", group: "HR", app: "hr", paths: ["/me/report", "/reports/day-reports"], about: "Everyone writes what they did each day (with photos, voice notes and their department's own questions) next to an automatic timeline of their AMS work with exact times and long gaps flagged; managers see the team's reports; 6:30 pm reminder; Saturday weekly summary to the Boss" },
  { key: "dayreport-import", label: "Import old daily reports", group: "HR", app: "hr", paths: ["/reports/day-reports/import"], about: "Super Admin / HR bring the daily reports sent in the WhatsApp group into AMS (chat export or paste), matched to the person and the day" },
  { key: "approvals-undo", label: "Approvals: undo approvals made by mistake", group: "HR", app: "hr", paths: ["/approvals/review"], about: "HR / Super Admin page that lists approvals made while Reject was saving as Approve, and turns them into rejections (putting back the leave, attendance, expense… they changed)." },
  { key: "hr-leave", label: "Leave", group: "HR", app: "hr", paths: ["/hr/leave", "/me/leave"], about: "Leave requests and balances" },
  { key: "hr-requests", label: "Other requests (WFH, travel, overtime…)", group: "HR", app: "hr", paths: ["/hr/requests"], about: "WFH, official duty, overtime, travel, tickets and more" },
  { key: "hr-payday", label: "Payday messages", group: "HR", app: "hr", paths: [], about: "On Mark as paid: a Salary paid notice and email to everyone, and WhatsApp payslip messages per employee" },
  { key: "hr-vouchers", label: "Payroll vouchers", group: "HR", app: "hr", paths: ["/hr/payroll/vouchers"], about: "Salary payment vouchers" },
  { key: "hr-settlements", label: "Final settlement", group: "HR", app: "hr", paths: ["/hr/payroll/settlements"], about: "Leaver's last pay" },
  { key: "hr-commission", label: "Commission", group: "HR", app: "hr", paths: ["/hr/payroll/items/commission"], about: "Commission pay items" },
  { key: "hr-latesittings", label: "Late sittings", group: "HR", app: "hr", paths: ["/hr/payroll/items/late-sittings"], about: "Late-sitting pay items" },
  { key: "hr-taxcert", label: "Tax certificates", group: "HR", app: "hr", paths: ["/hr/payroll/tax-certificates", "/print/tax-certificate"], about: "Yearly certificate of income tax deducted from salary (1 July – 30 June), one or all employees at once" },
  { key: "hr-rewards", label: "Rewards", group: "HR", app: "hr", paths: ["/hr/payroll/rewards"], about: "Bonuses and rewards" },
  { key: "hr-banks", label: "Disbursement banks", group: "HR", app: "hr", paths: ["/hr/payroll/banks", "/hr/payroll/account-types"], about: "Banks and account types for salary transfer" },
  { key: "hr-reports", label: "HR reports", group: "HR", app: "hr", paths: ["/reports/hr"], about: "Employee, travel, expense, loan and payroll reports" },
  { key: "hr-report-builder", label: "HR report builder", group: "HR", app: "hr", paths: ["/reports/hr/builder"], about: "Build your own employee reports by picking columns, filter them and save them" },
  { key: "hr-customfields", label: "Custom fields", group: "HR", app: "hr", paths: ["/hr/settings/custom-fields"], about: "Extra fields on employee profiles" },
  { key: "hr-import", label: "Import HR data", group: "HR", app: "hr", paths: ["/settings/hr-import"], about: "Bring employees and attendance in from spreadsheets" },
  { key: "hr-emailverify", label: "Email verification", group: "HR", app: "hr", paths: ["/hr/settings/email-verification"], about: "Check staff email addresses" },
  { key: "hr-notiftemplates", label: "Notification templates", group: "HR", app: "hr", paths: ["/hr/settings/notification-templates"], about: "Wording of HR notifications" },
  { key: "hr-layouts", label: "HR & My Space layouts", group: "HR", app: "hr", paths: ["/hr/settings/layouts", "/hr/settings/dashboard"], about: "Menus and dashboard per role" },
  { key: "payroll", label: "Payroll", group: "HR", app: "hr", paths: ["/hr/payroll", "/payslips", "/hr/salary-revisions", "/hr/leave-encashment", "/me/payslips"], about: "Payroll runs, payslips, salary revisions, encashment" },
  { key: "expenses", label: "Expenses & loans", group: "HR", app: "hr", paths: ["/hr/expenses", "/me/expenses"], about: "Expense claims, advances and loans" },
  { key: "hr-interviews", label: "Interview scheduler", group: "HR", app: "hr", paths: ["/hr/recruitment/interviews"], about: "Interviews by day with times, invitations to candidates, clash check and scorecards" },
  { key: "recruitment", label: "Recruitment", group: "HR", app: "hr", paths: ["/hr/recruitment"], about: "Job openings and candidates" },
  { key: "performance", label: "Performance & probation", group: "HR", app: "hr", paths: ["/hr/performance", "/hr/probation", "/me/performance"], about: "Appraisals, KPIs, probation reviews" },
  { key: "assets", label: "Assets", group: "HR", app: "hr", paths: ["/hr/assets"], about: "Company assets given to staff" },
  { key: "policies", label: "Policies", group: "HR", app: "hr", paths: ["/hr/policies", "/me/policies"], about: "Policy documents and acknowledgements" },
  { key: "letters", label: "Letters", group: "HR", app: "hr", paths: ["/hr/letters"], about: "Offer, experience and other letters" },
  { key: "onboarding", label: "Onboarding links", group: "HR", app: "hr", paths: ["/hr/onboarding", "/onboard"], about: "New hires fill in their own details from a link" },
  { key: "leaveplanner", label: "Leave planner", group: "HR", app: "hr", paths: ["/hr/leave/planner"], about: "Team leave calendar with clash warnings" },
  { key: "shiftswap", label: "Shift swaps", group: "HR", app: "hr", paths: ["/hr/attendance/swaps", "/me/swaps"], about: "Staff swap shifts with a colleague, manager approves" },
  { key: "payrollchecklist", label: "Payroll checklist", group: "HR", app: "hr", paths: ["/hr/payroll/checklist"], about: "Step-by-step monthly payroll run checklist" },
  { key: "checkins", label: "Monthly check-ins", group: "HR", app: "hr", paths: ["/hr/check-ins", "/me/check-ins"], about: "Monthly 1:1 notes and goals" },
  { key: "feed", label: "Announcements & kudos", group: "HR", app: "hr", paths: ["/feed"], about: "Company announcements and recognition between colleagues" },
  { key: "kudos-board", label: "Kudos leaderboard", group: "HR", app: "hr", paths: [], about: "Top kudos receivers of the month on My Space home" },
  { key: "celebrations", label: "Birthdays & anniversaries", group: "HR", app: "hr", paths: [], about: "This week's birthdays and work anniversaries on My Space home, with Send wishes" },
  { key: "me-requests", label: "Request tracker", group: "HR", app: "hr", paths: ["/me/requests"], about: "Employees see each request's approval steps, who it's waiting on and for how long" },
  { key: "hr-terms", label: "Terms on first login", group: "HR", app: "hr", paths: ["/hr/settings/terms"], about: "Everyone accepts the company terms before using AMS (asked again when HR updates them); who accepted, when and from which IP" },
  { key: "doc-requests", label: "Document requests", group: "HR", app: "hr", paths: ["/hr/document-requests"], about: "Employees ask HR for a document in My Space (salary certificate, letter, payslip); HR sends the file back" },
  { key: "esign", label: "E-signature on letters & documents", group: "HR", app: "hr", paths: ["/me/documents/sign"], about: "HR asks employees to sign letters and documents; they sign in My Space → HR documents" },
  { key: "feed-receipts", label: "Announcement read receipts", group: "HR", app: "hr", paths: [], about: "Who has seen each announcement, Must confirm (Got it) and reminders to those who haven't" },
  { key: "tutorial-quiz", label: "Tutorial quizzes", group: "HR", app: "hr", paths: ["/help/progress"], about: "A short quiz after each tutorial and a completion view per person" },
  { key: "hr-vault", label: "Password vault", group: "HR", app: "hr", paths: [], about: "Employees' work logins on their profile, encrypted, revealed after re-entering the password, every access logged" },
  { key: "orgchart", label: "Org chart", group: "HR", app: "hr", paths: ["/org-chart"], about: "Who reports to whom, with photos" },
  { key: "docreminders", label: "Document expiry reminders", group: "HR", app: "hr", paths: [], about: "Remind employees before their CNIC, passport or documents expire" },
  { key: "exitinterviews", label: "Exit interviews", group: "HR", app: "hr", paths: ["/hr/exits/interviews", "/me/exit-interview"], about: "Leavers answer a short exit survey" },
  { key: "breaks", label: "Breaks (Break Out / Back)", group: "HR", app: "hr", paths: [], about: "Staff log breaks; break time comes off worked minutes" },
  { key: "loginalerts", label: "New-device sign-in alerts", group: "HR", app: "hr", paths: [], about: "Tell people (and Super Admins) when their account signs in from a new device" },
  { key: "push", label: "Phone push notifications", group: "HR", app: "hr", paths: [], about: "Notifications on phones and computers even when AMS is closed" },
  { key: "engagement", label: "Engagement surveys", group: "HR", app: "hr", paths: ["/hr/engagement", "/me/surveys"], about: "Staff surveys" },
  // Finance
  { key: "fin-quick", label: "Add expense from phone", group: "Finance", app: "finance", paths: ["/finance/quick"], about: "Quick expense entry with a receipt photo" },
  { key: "fin-approvals", label: "Expense approvals", group: "Finance", app: "finance", paths: ["/finance/approvals"], about: "Big expenses wait for approval" },
  { key: "fin-personal", label: "Sir personal", group: "Finance", app: "finance", paths: ["/finance/personal"], about: "The owner's personal spending, kept apart from the company" },
  { key: "fin-pnl", label: "Profit & loss", group: "Finance", app: "finance", paths: ["/finance/pnl"], about: "Monthly P&L from income and expenses" },
  { key: "fin-forecast", label: "Cash forecast", group: "Finance", app: "finance", paths: ["/finance/forecast"], about: "Money coming in and going out in the next weeks" },
  { key: "hr-accounts", label: "Employee accounts", group: "HR", app: "hr", paths: ["/hr/payroll/accounts"], about: "One running statement per employee: opening balance, advances and loans, deductions, adjustments" },
  { key: "fin-report", label: "Finance detailed report", group: "Finance", app: "finance", paths: ["/finance/report"], about: "A month in detail: vs last month and the 12-month average, by category, day, payer, payee and tag, every expense oldest first" },
  { key: "fin-queries", label: "Questions about expenses", group: "Finance", app: "finance", paths: ["/finance/questions"], about: "The boss asks about an expense (when, why, the bill); the person who entered it answers on the entry" },
  { key: "fin-billtext", label: "Bill text (OCR)", group: "Finance", app: "finance", paths: [], about: "Every attached bill is read and its text kept in the entry's Bill text field, searchable" },
  { key: "fin-marketing", label: "Marketing cost per lead", group: "Finance", app: "finance", paths: ["/finance/marketing"], about: "Ad spend against leads and deals" },
  { key: "fin-holders", label: "Money holders", group: "Finance", app: "finance", paths: ["/finance/holders"], about: "Who holds company cash, top-ups and settling" },
  { key: "fin-cashcount", label: "Cash count", group: "Finance", app: "finance", paths: ["/finance/cash-count"], about: "Count the cash in hand against the books" },
  { key: "fin-claims", label: "Staff claims", group: "Finance", app: "finance", paths: ["/finance/claims"], about: "Staff paid from their pocket and claim it back" },
  { key: "fin-advances", label: "Advances & loans", group: "Finance", app: "finance", paths: ["/finance/advances"], about: "Advances and loans given from finance" },
  { key: "fin-payroll", label: "Payroll link", group: "Finance", app: "finance", paths: ["/finance/payroll"], about: "Pay salaries from a payroll run" },
  { key: "fin-bills", label: "Monthly bills", group: "Finance", app: "finance", paths: ["/finance/bills"], about: "Rent, utilities and other repeating bills with reminders" },
  { key: "fin-vendors", label: "Supplier bills", group: "Finance", app: "finance", paths: ["/finance/vendors", "/finance/payees"], about: "Suppliers, what is owed and payees" },
  { key: "fin-checks", label: "Checks", group: "Finance", app: "finance", paths: ["/finance/checks"], about: "Cheques given and received, due dates" },
  { key: "fin-meta-ads", label: "Meta ads reconciliation", group: "Finance", app: "finance", paths: ["/finance/meta-ads"], about: "Meta invoices and campaigns against the bank statement, bank charges split out, entries created" },
  { key: "fin-bank", label: "Bank matching", group: "Finance", app: "finance", paths: ["/finance/bank"], about: "Match the bank statement to entries" },
  { key: "fin-bankrules", label: "Bank matching: suggestions & learned categories", group: "Finance", app: "finance", paths: [], about: "Likely matches to confirm with one click, and categories / payees remembered for similar bank lines" },
  { key: "fin-budgets", label: "Budgets", group: "Finance", app: "finance", paths: ["/finance/budgets"], about: "Monthly limits per category with alerts" },
  { key: "fin-budgetpace", label: "Budget early warning", group: "Finance", app: "finance", paths: [], about: "Daily check: categories on pace to go over budget by month end get one early alert" },
  { key: "fin-billcalendar", label: "Bills calendar", group: "Finance", app: "finance", paths: ["/finance/bills?view=calendar"], about: "Month calendar of monthly bills and supplier bills by due date, with reminders" },
  { key: "fin-cards", label: "Company cards", group: "Finance", app: "finance", paths: ["/finance/cards"], about: "The company's payment cards: pick which card paid an expense, spending per card" },
  { key: "fin-import", label: "Import from Excel", group: "Finance", app: "finance", paths: ["/finance/import"], about: "Bring old entries in from a spreadsheet" },
  { key: "fin-reconcile", label: "Check against my sheet", group: "Finance", app: "finance", paths: ["/finance/reconcile"], about: "Compare the expense workbook with AMS: missing rows, extra entries, balances" },
  { key: "fin-entries", label: "Entries", group: "Finance", app: "finance", paths: ["/finance/entries"], about: "All money in, out and transfers" },
  { key: "fin-boss", label: "Boss view", group: "Finance", app: "finance", paths: ["/finance/boss"], about: "The owner's finance summary" },
  { key: "fin-categories", label: "Categories", group: "Finance", app: "finance", paths: ["/finance/categories"], about: "Expense and income categories" },
  { key: "fin-layouts", label: "Finance layouts", group: "Finance", app: "finance", paths: ["/finance/layouts"], about: "Menus per role" },
  // Invoices
  { key: "invc-new", label: "New invoices", group: "Invoices", app: "invoices", paths: ["/invoices/new"], about: "Making new invoices (existing ones stay)" },
  { key: "invc-approval", label: "Approval queue", group: "Invoices", app: "invoices", paths: ["/invoices?tab=pending"], about: "Invoices waiting for approval" },
  { key: "invc-overdue", label: "Overdue list", group: "Invoices", app: "invoices", paths: ["/invoices?tab=overdue"], about: "Unpaid invoices past their due date" },
  { key: "invc-repeat", label: "Repeating invoices", group: "Invoices", app: "invoices", paths: ["/invoices?tab=repeat"], about: "Invoices made again every month" },
  { key: "invc-settings", label: "Invoice settings", group: "Invoices", app: "invoices", paths: ["/invoices/settings"], about: "Numbering, bank details and wording" },
  // Messenger
  { key: "chat-groups", label: "Group chats", group: "Messenger", app: "chat", paths: [], about: "Starting new group chats (existing groups stay)" },
  { key: "chat-files", label: "Photos & files in chat", group: "Messenger", app: "chat", paths: [], about: "Sending photos and PDFs" },
  { key: "chat-voice", label: "Voice notes", group: "Messenger", app: "chat", paths: [], about: "Record and send voice notes" },
  { key: "chat-polls", label: "Polls", group: "Messenger", app: "chat", paths: [], about: "Ask a quick question with answers people vote on" },
  { key: "chat-teams", label: "Team groups", group: "Messenger", app: "chat", paths: [], about: "Company, department and branch groups kept in step with HR every day" },
  // Boss dashboard
  { key: "boss-crm", label: "CRM report", group: "Boss dashboard", app: "boss", paths: ["/boss?tab=crm"], about: "Detailed sales report tab" },
  { key: "boss-agent", label: "Agent detail", group: "Boss dashboard", app: "boss", paths: ["/boss?tab=agent"], about: "Pick an agent: leads by stage, calls, follow-ups, closed deals and commission" },
  { key: "boss-finance", label: "Finance report", group: "Boss dashboard", app: "boss", paths: ["/boss?tab=finance"], about: "Money in and out, cash with everyone, biggest expenses and bills on the Boss dashboard" },
  { key: "boss-hr", label: "HR report", group: "Boss dashboard", app: "boss", paths: ["/boss?tab=hr"], about: "Detailed HR report tab" },
  { key: "boss-reports", label: "Daily reports", group: "Boss dashboard", app: "boss", paths: ["/boss?tab=reports"], about: "Today's daily reports live (sent, not yet, blockers) and everyone's report record for the period" },
  { key: "boss-tv", label: "Boss TV", group: "Boss dashboard", app: "boss", paths: ["/tv"], about: "Live all-in-one screen for a TV: today's leads, calls, visits, deals, agent leaderboard, pipeline, office and money; private TV link" },
  { key: "boss-layouts", label: "Boss layouts", group: "Boss dashboard", app: "boss", paths: ["/boss/layouts"], about: "What the boss dashboard shows" },
  { key: "boss-briefing", label: "Morning CEO briefing", group: "Boss dashboard", app: "boss", paths: ["/boss/briefing"], about: "Yesterday on one screen every morning (leads, calls, visits, deals, cash in / out, what needs you, top and bottom agent), sent as a notification + email, with a WhatsApp copy. Off until you switch it on." },
  { key: "boss-goals", label: "Goal planner", group: "Boss dashboard", app: "boss", paths: ["/boss/goals"], about: "Set the quarter's commission goal; AMS works back to the deals, visits, calls and leads each agent needs per day and tracks the pace. Off until you switch it on." },
  { key: "boss-branches", label: "Branches side by side", group: "Boss dashboard", app: "boss", paths: ["/boss/branches"], about: "DHA, Bahadurabad (BHD) and any other office compared: staff and who is in today, leads, calls, visits, deals, commission and branch spending, with monthly targets per branch and each branch's busiest people. Off until you switch it on." },
  { key: "boss-profit", label: "Cost & profit per agent", group: "Boss dashboard", app: "boss", paths: ["/boss/profit"], about: "Commission each agent brought in against salary, their commission share, their share of ad spend and a monthly overhead. Owner only (shows salaries). Off until you switch it on." },
] as const;
export type FeatureKey = (typeof FEATURES)[number]["key"];

export const FEATURES_SETTING = "features.off";

/** Features that start switched off until someone turns them on in Apps & features (not live yet). */
export const DEFAULT_OFF = new Set<string>(["crm-sla", "crm-leave-cover", "crm-contact-process", "crm-collections", "boss-briefing", "boss-goals", "boss-profit", "crm-ai-matcher", "app-ai", "ai-homi", "ai-agent-actions", "ai-voice", "leak-guard", "boss-branches", "workflows", "offline-mode"]);
/** Every feature key the Apps & features page knew at its last save: a default-off feature not in it is still off. */
export const FEATURES_SEEN_SETTING = "features.seen";

export function disabledFeatures(): Promise<Set<string>> {
  return memo("setting:featuresOff", 60_000, async () => {
    const [row, seenRow] = await Promise.all([db.setting.findUnique({ where: { key: FEATURES_SETTING } }), db.setting.findUnique({ where: { key: FEATURES_SEEN_SETTING } })]);
    let off: string[] = [], seen: string[] = [];
    try { off = row ? JSON.parse(row.value) : []; } catch { /* bad JSON: nothing off */ }
    try { seen = seenRow ? JSON.parse(seenRow.value) : []; } catch { /* none seen */ }
    const set = new Set<string>(off);
    for (const k of DEFAULT_OFF) if (!seen.includes(k)) set.add(k);
    return set;
  });
}

/** The switched-off feature a path belongs to, if any. */
export function featureForPath(path: string, off: Set<string>) {
  const noHash = path.split("#")[0]!;
  const clean = noHash.split("?")[0]!;
  const exact = (f: (typeof FEATURES)[number]) => "exact" in f && f.exact;
  // A path with "?" (a tab, e.g. /invoices?tab=repeat) matches links carrying that query; `exact` features (a page that
  // has other features under it, e.g. /hr) match only that page.
  return FEATURES.find((f) => off.has(f.key) && f.paths.some((p: string) => p.includes("?")
    ? noHash === p || noHash.startsWith(`${p}&`)
    : clean === p || (!exact(f) && clean.startsWith(`${p}/`))));
}

/**
 * Who works in the HR app and who uses My Space (Settings → Apps & features). Employees whose HR rights cover only
 * themselves always use My Space. "hr" (default): only people with company-wide HR access (HR Manager, Administrator,
 * Super Admin) get the HR app; managers see their team under My Space → My team. "managers": managers get it too.
 */
export type HrAccess = "managers" | "hr";
export const HR_ACCESS_SETTING = "hr.access";
export function hrAccess(): Promise<HrAccess> {
  return memo("setting:hrAccess", 60_000, async () => ((await db.setting.findUnique({ where: { key: HR_ACCESS_SETTING } }))?.value === "managers" ? "managers" : "hr"));
}

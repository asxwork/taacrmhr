// "What's new in AMS": release notes written in plain words, shown to each person once (a pop-up after a release),
// only for the parts of AMS they can use. Super Admins also see "How to check" steps and who has seen each release.
// Add a release at the TOP of RELEASES every time something ships.
import { db } from "./db";
import { can, teamUserIds } from "./permissions";
import type { SessionUser } from "./auth";

type Ctx = { user: SessionUser; off: Set<string>; manager: boolean };
export type WhatsNewItem = {
  id: string;
  /** Who sees it, in words (shown to Super Admins). */
  who?: string;
  title: string;
  body: string;
  /** Opens with "Show me". */
  href?: string;
  /** Super Admin only: where to click to see it working. */
  check?: string[];
  /** Who it's for (default everyone). A switched-off feature hides the item too. */
  show?: (c: Ctx) => boolean;
  feature?: string;
};
export type Release = { id: string; date: string; title: string; items: WhatsNewItem[] };

const sa = (c: Ctx) => c.user.isSuperAdmin;
const boss = (c: Ctx) => c.user.isSuperAdmin || c.user.isBoss;
const m = (module: string, action: Parameters<typeof can>[2] = "view") => (c: Ctx) => c.user.isSuperAdmin || can(c.user, module, action);

export const RELEASES: Release[] = [
  {
    id: "2026-12-29f",
    date: "2026-12-29",
    title: "Calls: campaign groups, tags and clearer batches",
    items: [
      {
        id: "calls-groups", who: "Calling supervisors", href: "/calls/campaigns", show: m("calls", "assign"), feature: "calls-groups", title: "Campaign groups, tags and filters",
        body: "Calls → Campaigns now has groups (Groups button) with a summary card each, tags on campaigns, and filters by group, tag, type, who made it and date. Open \"batches\" under any campaign to see each batch, who has it and how far it's got. Tick campaigns to move them to a group, tag them, merge them into one, or move one into another as batches.",
        check: ["Calls → Campaigns → Groups: add a group and tick two campaigns", "Click a group card: only its campaigns show", "Under a campaign, click \"batches\": each batch with agent and progress"],
      },
      {
        id: "calls-batches-tools", who: "Calling supervisors", href: "/calls/campaigns", show: m("calls", "assign"), feature: "calls-campaigns", title: "Batches: Numbers button, duplicate for another agent, download choice",
        body: "On a campaign page each batch has a Numbers button that shows just its numbers below. The Numbers list has filters (name or number, status, agent, batch, outcome, round, tries) and shows 20 at a time. Tick batches → Duplicate for another agent gives the same numbers to someone else, each with their own results. Downloads let you pick Calls, Numbers or Both. Batches made from the Numbers page now get a batch number too.",
        check: ["Open a campaign, click Numbers on a batch: the list shows only that batch", "Tick a batch → Duplicate for another agent → pick someone: a new batch appears for them", "Download → Numbers: the Excel has only the numbers sheet"],
      },
      {
        id: "calls-dialer-picker", who: "Calling agents", href: "/calls", show: m("calls", "edit"), feature: "calls", title: "Dialer: easier campaign picker and My batches tabs",
        body: "The campaign box on the dialer lists each campaign with its batches under it, how far each has got and how many are left, with a search. My batches has Ongoing, Completed and All tabs, so finished batches don't make the list long.",
        check: ["Open the dialer, click the campaign box: batches show under each campaign", "My batches → Completed: only finished batches"],
      },
      {
        id: "hr-headcount-fix", who: "HR and the owner", href: "/boss", show: (c) => boss(c) || can(c.user, "hr", "view"), title: "Headcount and \"in office today\" count only current staff",
        body: "People whose last working day has passed, and the Boss account, are no longer counted in headcount or in office today. Anyone on notice whose last day has passed should still be marked Left in HR → Employees.",
        check: ["Boss dashboard: In office today shows the right number of staff"],
      },
    ],
  },
  {
    id: "2026-12-29e",
    date: "2026-12-29",
    title: "Windows app 1.2: Chrome-style tabs, split view, pop-up notifications",
    items: [
      {
        id: "windows-1-2", who: "Everyone (computers)", title: "AMS for Windows 1.2",
        body: "Download AMS-Windows.exe once more from ams.theadvisorassociates.com/app/AMS-Windows.exe; from now on it updates itself (an Update · Restart button appears). New: tabs like Chrome, coloured by app, with pinned tabs, a right-click menu (duplicate, pin, split view, move to new window, close others), drag a tab out to make its own window, a preview when you hover a tab, and search across open tabs (Ctrl+Shift+A). Split view shows two pages side by side (Ctrl+Shift+S). New notifications pop up in Windows with a red dot on the taskbar icon; AMS keeps running in the tray by the clock when you close it. ☰ menu: start with Windows, notifications on/off. Ctrl+Alt+A brings AMS to the front from any program.",
        check: ["Download AMS-Windows.exe and open it", "Right-click a tab → Open in split view: two pages side by side", "Drag a tab down out of the strip: it opens in its own window", "Close AMS: it stays in the tray; right-click the tray icon → Quit AMS"],
      },
    ],
  },
  {
    id: "2026-12-29d",
    date: "2026-12-29",
    title: "Attendance rules for each employee",
    items: [
      {
        id: "windows-tabs", who: "Everyone (computers)", title: "Windows app 1.1: tabs, AMS-coloured top bar",
        body: "Download the new AMS-Windows.exe from ams.theadvisorassociates.com/app/AMS-Windows.exe and replace the old one. Open several AMS pages as tabs (+ or Ctrl+T; Ctrl+click or middle-click a link opens it in a new tab), drag tabs to reorder, Ctrl+W closes, Ctrl+Tab switches, Ctrl+Shift+T reopens a closed tab. The green Windows bar is gone: back, forward and reload sit on the dark top strip. Your tabs come back the next time you open AMS. Ctrl + / − zoom, Ctrl+P prints.",
        check: ["Download AMS-Windows.exe again and open it", "Press Ctrl+T: a second tab opens; close AMS and open it: both tabs are back"],
      },
      {
        id: "approvals-fix", who: "HR admins", show: m("hr.employees", "edit"), title: "Approvals: HR sees and approves every request",
        body: "Anyone given HR access for the whole company, also through a personal exception in Settings → Users, now gets every staff request to approve. HR can approve every request, including her own and ones she sent for someone else. A line manager still can't approve a request about themselves.",
        check: ["Sign in as HR → Approvals → Waiting for me lists every request, hers too", "Open her own leave request: Approve works", "Open a request she sent for another employee: Approve works"],
      },
      {
        id: "dayreport-save", who: "Everyone", href: "/me/report", feature: "me-dayreport", title: "Daily report: Save button and auto-save",
        body: "My Space → Daily report now has a Save button next to Send report: Save keeps it without sending, so you can finish it later. Once every line is filled in, it also saves by itself (you'll see \"Auto-saved\" and how many lines are filled). Your manager only counts it as sent after you press Send report.",
        check: ["Open My Space → Daily report, fill two lines, press Save: the badge says Draft", "Fill every line and wait a moment: \"Auto-saved\" shows", "Press Send report: the badge turns green (Sent)"],
      },
      {
        id: "dayreport-import", who: "HR and Super Admin", href: "/reports/day-reports/import", show: (c) => c.user.isSuperAdmin || can(c.user, "hr.employees", "edit"), feature: "dayreport-import", title: "Import old daily reports from WhatsApp",
        body: "Team daily reports → Import old reports: pick the WhatsApp group's chat export (.txt or .zip) or paste messages. AMS finds every daily report, matches it to the person and the day, and puts its numbered lines into their report. You can change the person or day for any row before importing.",
        check: ["In WhatsApp: group → Export chat → Without media", "Team daily reports → Import old reports → pick the file: the reports list with person and day", "Import, then open that day in Team daily reports: the report shows as Imported"],
      },
      {
        id: "reject-button-fix", who: "Everyone who approves requests", href: "/approvals", show: (c) => c.user.isSuperAdmin || can(c.user, "hr.employees", "edit") || can(c.user, "hr.leave", "approve") || can(c.user, "hr.attendance", "approve"),
        title: "Reject now really rejects",
        body: "Pressing Reject in Approvals was being saved as Approve. That is fixed: Reject now rejects and sends your comment back to the person. The same fix makes a candidate's stage buttons in Recruitment and \"Save & submit\" on an edited invoice work. HR: Approvals → \"Check approvals made by mistake\" lists the ones that were most likely meant as Reject (a reason was typed) and undoes them: rejected, what it changed put back, the person told.",
        check: ["Approvals → open a pending request → type a comment → Reject: it shows Rejected", "As HR: Approvals → Check approvals made by mistake → Undo one: it shows Rejected and the leave / attendance is put back", "Recruitment → open a candidate → press Interview: the stage changes", "Approve another request: it still shows Approved"],
      },
      {
        id: "speed-error-log", who: "Super Admins", href: "/settings/health/log",
        title: "Speed & error log: check any 'AMS is slow' complaint",
        body: "Settings → Speed & error log shows how long every page, save and lookup took for each person, with their internet at that moment, and says why slow ones were slow: AMS's server, their internet or their phone. 'Check a complaint' takes a person and a time and gives a plain answer. Every error now shows who hit it, when, on which page and device.",
        show: (c) => c.user.isSuperAdmin,
        check: ["Open Settings → Speed & error log → Speed: people and pages with typical and slowest times", "Check a complaint: pick a person and a time: a verdict (fast / AMS slow / their internet / their device) and everything they did", "Errors: open one to see its stack, who hit it and on what device; Mark as fixed hides it until it happens again"],
      },
      {
        id: "homi", who: "Everyone", href: "/assistant", feature: "ai-homi",
        title: "Meet Homi: Ask AMS from any page",
        body: "Homi, the little house bot, sits at the bottom right of every page. Click it to ask anything in English, Urdu or Roman Urdu: your follow-ups, leads, properties, leave. The chat looks like ChatGPT with your past chats on the side, and Homi shows what it's doing: listening, thinking, done, or waiting for you to confirm. The window button opens Ask AMS in a window of its own.",
        show: () => true,
        check: ["Settings → Apps & features → switch on AMS Assistant and \"Homi button on every page\"", "Any page: Homi waves at the bottom right; click it and ask \"Aaj mere kitne follow-ups hain?\"", "Press the window button in the pop-up: Ask AMS opens in its own window with Homi large on the left", "Ask AMS page: past chats on the left, New chat starts a fresh one"],
      },
      {
        id: "dark-mode", who: "Everyone", href: "/me",
        title: "Dark mode: one click to switch",
        body: "The moon button at the bottom of the menu switches AMS to dark mode (easier on the eyes at night); the sun button switches back. Your choice is remembered on every device. AMS keeps its usual design; My profile → Appearance also has an optional Polished style and detailed look options.",
        show: () => true,
        check: ["Click the moon at the bottom of the menu: AMS turns dark at once", "Reload or open AMS on your phone: still dark", "Click the sun: back to light"],
      },
      {
        id: "offline-mode", who: "Everyone in CRM", href: "/crm/leads", feature: "offline-mode",
        title: "AMS works without internet on your phone",
        body: "Open AMS once with internet and your own open leads, follow-ups for the next 7 days and the projects' prices and payment plans are kept on your phone. With no signal, AMS shows them on an offline page: search, tap to call, check a plan, and write notes (or call notes) that are sent to the lead by themselves when the internet is back. Signing out clears it.",
        check: ["Apps & features → CRM → switch on Mobile offline mode", "On a phone, open AMS (My leads) once, then turn on airplane mode and reload: the offline page shows your leads and follow-ups", "Write a note there, turn internet back on and open AMS: the note is on the lead"],
      },
      {
        id: "workflows", who: "Super Admin", href: "/settings/workflows", show: (c) => c.user.isSuperAdmin, feature: "workflows",
        title: "Workflows: when this happens, AMS does that",
        body: "Settings → Workflows: pick when (a deal is booked, closed or cancelled; an expense is added; an HR request is sent or decided; a client instalment is overdue; someone is late again and again; a new lead comes in), add conditions (amount at least, branch, words, request type) and what to do: tell the agent, their manager, Super Admins, the owner, chosen people or roles (also by email), add a task for the agent, or write a note. Every run is listed. Switched off by default.",
        check: ["Apps & features → CRM → switch on Workflows", "Settings → Workflows → A deal is closed (won) → tell Super Admins, title \"{owner} closed {title}\" → Add", "Close a deal: you get the notification and the run shows under Recent runs"],
      },
      {
        id: "boss-branches", who: "The owner and Super Admin", href: "/boss/branches", show: (c) => c.user.isSuperAdmin || c.user.isBoss, feature: "boss-branches",
        title: "Branches side by side (DHA and Bahadurabad)",
        body: "Boss → Branches shows each office on one card: staff and who is in today, new leads, calls, site visits, meetings, deals booked, commission closed and the branch's spending, with the busiest people. Set monthly targets per branch (leads, visits, deals, commission) and see progress bars; a table compares the offices line by line. Switched off by default.",
        check: ["Apps & features → Boss dashboard → switch on Branches side by side", "Boss → Branches: a card for each branch (add Bahadurabad / BHD in Company & branches if missing)", "Open Monthly targets on BHD → enter 100 leads → Save: the bar shows progress"],
      },
      {
        id: "leak-guard", who: "Super Admin", href: "/settings/leak-guard", show: (c) => c.user.isSuperAdmin, feature: "leak-guard",
        title: "Leak guard: see who opens, copies or changes client data",
        body: "Settings → Leak guard lists, per person, how many leads they opened (and how many were other agents'), their busiest hour, leads opened at night, copying and printing on lead pages, phone numbers changed on leads, and exports. You get an alert (notification and email) when someone passes the limits you set. Super Admins aren't watched. Switched off by default: turn it on in Apps & features.",
        check: ["Apps & features → CRM → switch on Leak guard", "Sign in as an agent, open a few leads and copy a phone number", "Settings → Leak guard: the agent is listed with leads opened and copies; click the name to see each one"],
      },
      {
        id: "projects-ai-big-files", who: "Super Admin and Projects managers", href: "/inventory/projects/ai", show: (c) => c.user.isSuperAdmin || can(c.user, "inventory.projects", "edit"),
        title: "Projects: big brochures upload, AI reads the whole payment plan",
        body: "Brochures and plans of any size up to 300 MB now upload in pieces with a progress bar, and a dropped connection only resends the last piece (new project form, a project's Files, and AI mode). AI mode now reads the payment plan table row by row (unit, size, total, down payment, monthly, quarterly, on possession) for you to check, matches amenities to AMS's list so they get icons, and reads very big brochures as text instead of skipping them.",
        check: ["Inventory → Projects → AI mode → choose a big brochure (over 8 MB): it shows Uploading …%", "Read with AI → the Payment plan by unit table is filled (with the AI key on)", "Create project → the brochure is in the project's Files"],
      },
      {
        id: "ai-assistant", who: "Everyone", href: "/assistant", feature: "app-ai",
        title: "AMS Assistant: ask anything",
        body: "A new app, AMS Assistant: ask in English, Urdu or Roman Urdu (\"aaj mere kitne follow-ups hain?\", \"is mahine kitni leads aayi source wise?\", \"10 marla ghar Bahria 2.5 crore tak\", \"how do I request leave?\"). It answers from AMS with links, and only sees what you can see. With \"Do things for me\" it can prepare a new lead, a follow-up, a note or a stage change: nothing is saved until you press Confirm. With voice switched on: speak instead of typing, hear answers, or use hands-free Call mode.",
        check: ["Settings → Apps & features → switch on AMS Assistant (and, if wanted, \"do things for me\" and \"voice and call mode\")", "Open AMS Assistant → ask \"How many leads this month by source?\": an answer with numbers", "As an agent ask for another agent's salary: it refuses", "Tick Do things for me → \"add a follow-up with <lead> tomorrow 4 pm\" → Confirm: it shows on the lead"],
      },
      {
        id: "crm-ai-matcher", who: "Agents", href: "/crm/matches/find", show: m("crm.matches"), feature: "crm-ai-matcher",
        title: "Find properties with AI",
        body: "Leads → Matches → Find with AI: type what the client wants the way they said it, in English, Urdu or Roman Urdu (\"10 marla ghar Bahria mein 2.5 crore tak\"). AMS shows what it understood, the best matches, similar options (and what's different, like 10% over budget), matching projects, and a shortlist to copy or send on WhatsApp.",
        check: ["Settings → Apps & features → switch on \"Matches: find with AI\"", "Leads → Matches → Find with AI → type \"3 bed flat DHA 2 crore tak\" → Find", "The chips show Buy · Apartment · 3 bed · DHA · up to PKR 2 Cr; Copy shortlist gives a ready message"],
      },
      {
        id: "boss-profit", who: "The owner (Boss / Super Admin)", href: "/boss/profit", show: (c) => c.user.isSuperAdmin || c.user.isBoss, feature: "boss-profit",
        title: "Cost & profit per agent",
        body: "Boss → Profit per agent: for this month, 3, 6 or 12 months, each agent's commission against what they cost (salary, their commission share, their share of ad spend by leads, and an overhead per seat you set). Shows profit and return (above 1× pays for themselves).",
        check: ["Settings → Apps & features → switch on \"Cost & profit per agent\"", "Boss → Profit per agent → 3 months", "Type an overhead (e.g. 15000) → Save: Overhead and Profit change"],
      },
      {
        id: "boss-goals", who: "The owner (Boss / Super Admin)", href: "/boss/goals", show: (c) => c.user.isSuperAdmin || c.user.isBoss, feature: "boss-goals",
        title: "Goal planner",
        body: "Boss → Goal planner: type the quarter's commission goal (e.g. 5 crore). From the last 6 months AMS works out how many deals, visits, calls and leads that takes, what each agent needs every working day, and whether you're on pace.",
        check: ["Settings → Apps & features → switch on \"Goal planner\"", "Boss → Goal planner → type 5 crore → Save goal", "The bar and On pace / Behind show; the per-agent daily numbers fill in"],
      },
      {
        id: "boss-briefing", who: "The owner (Boss / Super Admin)", href: "/boss/briefing", show: (c) => c.user.isSuperAdmin || c.user.isBoss, feature: "boss-briefing",
        title: "Morning briefing",
        body: "Every morning: yesterday's leads, calls, site visits, deals, cash in and out, what needs you today and the top and bottom agents, as a notification and email. Boss → Morning briefing shows it on one screen with Copy for WhatsApp.",
        check: ["Settings → Apps & features → switch on \"Morning CEO briefing\"", "Boss → Morning briefing: yesterday's numbers", "Copy for WhatsApp and paste: the summary text"],
      },
      {
        id: "crm-collections", who: "Sales managers and agents", href: "/crm/collections", show: m("crm.deals"), feature: "crm-collections",
        title: "Collections: every unpaid instalment in one place",
        body: "CRM → Deals → Collections lists every client's unpaid instalments from the deals' payment plans: overdue first (a call list with days late), due in 7 days, this month. Each row has a ready WhatsApp reminder and Record payment. The top shows overdue, still due this month, collected this month and the next 3 months.",
        check: ["Settings → Apps & features → switch on \"Deals: instalment collection center\"", "CRM → Deals → Collections: overdue rows show days late", "Press WhatsApp reminder: WhatsApp opens with the message filled in"],
      },
      {
        id: "hr-small-fixes", who: "HR", href: "/reports/hr", show: (c) => c.user.isSuperAdmin || can(c.user, "hr.employees", "edit"),
        title: "HR: attrition trend, missing records, smoother attendance edits",
        body: "Two new HR reports: Attrition Trend (month by month: headcount, joiners, leavers, turnover and why people left) and Missing Records (who has no CNIC, CNIC copy, date of birth, emergency contact, manager or shift). In attendance, changing only the status or note now saves straight away. And a request whose approver has left or is switched off now goes to HR instead of waiting.",
        check: ["Reports → HR → Attrition Trend Report: one row per month", "Reports → HR → Missing Records: people with gaps, most first", "Attendance → open a day → change only Status → Save: it saves"],
      },
      {
        id: "calls-prefix-targets", who: "Calling supervisors", href: "/calls/targets", show: m("calls", "assign"), feature: "calls-targets",
        title: "Call targets by campaign name prefix",
        body: "Calls → Targets has a new “By campaign name prefix” part: type a prefix (e.g. UK) and its targets apply to every campaign whose name starts with it, new campaigns included. Order: agent's own → campaign → prefix → everyone.",
        check: ["Calls → Targets → type a prefix in “New prefix” with calls 250–300 → Save", "The row lists the campaigns it matches", "An agent calling one of them shows “prefix” next to today's count"],
      },
      {
        id: "approved-requests-count", who: "HR admins", show: m("hr.attendance", "view"), href: "/hr/attendance",
        title: "Approved corrections and overtime now show on the timesheet",
        body: "An approved attendance correction now replaces the wrong time: a 10 pm check-out corrected to 5 pm counts as 5 pm (the machine punch stays in the history). Overtime approved on a request shows on that day and is paid on the payslip, even on shifts that don't pay overtime by themselves.",
        check: ["An employee asks to correct a check-out to an earlier time → approve → the timesheet shows the new time", "Approve a 2 h overtime request → that day shows 2 h overtime"],
      },
      {
        id: "deal-close-date", who: "Sales team", show: m("crm.deals"), href: "/crm/deals",
        title: "Deals: closing date changes need the Super Admin",
        body: "Only the Super Admin can change a closed deal's closing date. Anyone else opens the deal → Ask to change date, writes why, and the Super Admin approves or rejects it on the deal (the Deals list shows every request waiting). A new closed deal is saved as closed today; another day goes for approval too.",
        check: ["As an agent: open a closed deal → Ask to change date → send", "As Super Admin: Deals shows the request at the top → open it → Approve", "The deal's closing date and history show the change"],
      },
      {
        id: "deal-form-easy", who: "Sales team", show: m("crm.deals", "create"), href: "/crm/deals/new",
        title: "A quicker deal form",
        body: "Search the client by name or phone (or add a new one in the same box). Pick the project and its developer, area and payment plan fill in. Type the value as 2.5 cr and see it in full, and the commission and each person's share are worked out as you type. The title is optional: it's made from the project, unit and client.",
        check: ["Deals → New deal → type a client's name: they show up to pick", "Type a project from Inventory: developer and payment plan fill in", "Value 2.5 cr, commission 2, agent 40: the split shows PKR 5 L, 2 L and 3 L"],
      },
      {
        id: "type-times", who: "HR admins", show: m("hr.attendance", "edit"), href: "/hr/attendance",
        title: "Type check-in and check-out times yourself",
        body: "When you edit someone's day on the timesheet, type the time straight in: 7:30 pm, 730p or 1930 all work. AM / PM buttons fix the half of the day, and the Clock button still opens the clock picker.",
        check: ["HR → Attendance → click someone's day → Both times", "Type 1105 and 7:30p: they read 11:05 and 19:30", "Save: the timesheet shows 11:05 am to 7:30 pm"],
      },
      {
        id: "half-early-3h", who: "HR admins", show: m("hr.attendance", "view"), href: "/hr/policies/planner",
        title: "Leaving 3 hours early is a half day",
        body: "On fixed timing, anyone who leaves 3 hours or more before their shift ends gets a half day, counted to the minute: shift ends 8 pm, out at 5:01 pm is a full day, out at 5:00 or 4:59 pm is a half day. HR can change the 3 hours in HR → Policies → Planner.",
        check: ["HR → Policies → Planner: \"Half day if left this early\" shows 3", "Someone on an 11–8 shift who left at 4:59 pm shows Half day on the timesheet"],
      },
      {
        id: "employee-rules", who: "HR admins", show: m("hr.attendance", "edit"), feature: "hr-attrules",
        title: "Set overtime, grace and salary cuts per person", href: "/hr/attendance/rules",
        body: "Attendance → Employee rules. Tick one person or many, then choose: overtime (follow the shift, always, or none), the most overtime a day, their own grace minutes before late, whether lates cut salary, whether absent or short days cut salary, and attendance exempt. Each row shows this month's overtime, lates and absences, so you see what a rule changes. Attendance and the next payroll use it straight away.",
        check: ["HR → Attendance → Employee rules", "Tick two people → Overtime: No overtime → Save for 2 people", "Open one of them in the Time Sheet: overtime shows — for this month", "Their profile → Attendance Policies shows \"Own rules\""],
      },
    ],
  },
  {
    id: "2026-12-29c",
    date: "2026-12-29",
    title: "Timesheet: filters, next person, and check-outs after midnight",
    items: [
      {
        id: "ts-filters", who: "HR and managers who see attendance", show: m("hr.attendance"),
        title: "Advanced filters on the timesheet", href: "/hr/attendance?view=people",
        body: "Open anyone's timesheet and use Advanced filters: attendance status, where the punch came from (machine, web, added by HR), edited by HR or not, check-in and check-out between two times (22:00 – 03:00 works for late nights) and your own From – To dates, up to 3 months. Quick buttons for Came in late, No check-out, Absent, Short hours and Edited by HR.",
        check: ["Attendance → Summary → open a timesheet", "Click Advanced filters → Came in late: only those days show", "Use ‹ › at the top: the next person opens with the same filters"],
      },
      {
        id: "ts-next-day", who: "HR who edit attendance", show: m("hr.attendance", "edit"),
        title: "Set a check-out on the next day", href: "/hr/attendance?view=people",
        body: "When you edit a day, each time now has its date: the shift date or the next day. A check-out at 1 AM on the next day still counts for the shift date, and the timesheet shows it as \"next day\". If the check-out is earlier than the check-in, AMS offers to put it on the next day. A Back button takes you straight back to that person's timesheet.",
        check: ["Open a timesheet → Edit a day → Check-out → type 01:00 → pick the next day → Save", "The timesheet shows 01:00 AM next day and the hours worked for the shift date"],
      },
    ],
  },
  {
    id: "2026-12-29b",
    date: "2026-12-29",
    title: "One CRM report for everything about leads",
    items: [
      {
        id: "crm-report", feature: "report-crm", who: "Everyone who can see CRM reports", show: m("reports.crm"),
        title: "New CRM report", href: "/reports/crm",
        body: "Reports → CRM → CRM report shows a whole period on one page: new leads, contacted, shuffled, site visits, meetings and deals against the period before; the funnel; what needs action now; where leads come from by source, ad, area or project; every agent side by side; leads per day and why leads were lost. Pick Today, Week, Month, Quarter, Year or your own dates and filter by agent, source, project or area. Every number opens the leads behind it, and you can copy it as a picture, send it on WhatsApp or download it as Excel. The other CRM reports are still there, linked at the bottom.",
        check: ["Open Reports → CRM → CRM report", "Switch between Today, Week and Month: the numbers and the ▲▼ against the period before change", "Click Ad / campaign in Where leads come from; on Month you see ad spend if Meta is connected", "Click a number in Needs action now: the list opens", "Click Excel: the file has Summary, each breakdown, Agents, Per day and Lost reasons"],
      },
    ],
  },
  {
    id: "2026-12-29",
    date: "2026-12-29",
    title: "Meetings, shuffled leads report, agent report by area and ad, smarter search",
    items: [
      {
        id: "crm-meetings", who: "Sales agents and managers", title: "Meetings: add your client meetings",
        body: "Leads → Meetings: press New meeting, give it a title, the time, the place and the lead's phone or lead number. Coming-up meetings show on top; press Held (with the outcome) after it happens. Managers pick “Everyone I manage” to see the team's meetings and a count per agent. Held meetings count in the agent report.",
        href: "/crm/meetings?new=1", show: m("crm.activities"), feature: "crm-meetings",
        check: ["Leads → Meetings → New meeting: add one for today with a lead's phone → it shows under Coming up and on the lead's page.", "Press Held with an outcome → it moves to Held.", "Pick Everyone I manage → the count per agent shows."],
      },
      {
        id: "shuffled-report", who: "Managers and Super Admin", title: "Shuffled leads counted apart, with their own report",
        body: "Leads given to a new agent by a reshuffle now have their own Shuffled column in the Daily leads report, so they no longer mix with the day's new leads. Reports → Shuffled leads shows, for any days: who got them, who had them before, how many were contacted (and how fast), moved stage, converted, or are still untouched.",
        href: "/reports/shuffled", show: m("reports.crm"), feature: "report-shuffled",
        check: ["Reports → Daily leads report: the Shuffled column and card.", "Reports → Shuffled leads → 7 days: the table by agent; click an agent, then Untouched."],
      },
      {
        id: "agent-report-areas", who: "Managers and Super Admin", title: "Agent report: leads by area, ad and project, and shuffled leads",
        body: "Reports → Agent report now shows how many of the agent's new leads came from each area, each ad or campaign and each project, and where they are now (still new, working, won, closed). It also shows their shuffled leads and open leads never contacted.",
        href: "/reports/agent-report", show: m("reports.crm"),
        check: ["Reports → Agent report → pick an agent → This month: the three tables under the stages."],
      },
      {
        id: "site-visit-leads", who: "Everyone who logs site visits", title: "Site visits: no duplicate leads, Site visit source and a Broker tick",
        body: "When you log a site visit with a number that's already a lead, AMS puts the visit on that lead and updates it instead of making a new one. New leads from a visit get the Site visit source on their own. Tick Broker / dealer when the client is a broker.",
        href: "/crm/visits?log=1", show: m("crm.visits"),
        check: ["Log a visit with an existing lead's number → the message says it's on that lead; no new lead in the list.", "Log one with a new number and Broker ticked → the new lead has source Site visit and the Broker tag."],
      },
      {
        id: "search-2", who: "Everyone", title: "Search (Ctrl E): Call and WhatsApp from the results, tabs and recent searches",
        body: "The search box now finds leads by their other numbers, campaign and typed project too, and shows the stage, agent and a Broker or Shuffled tag. Call or WhatsApp a lead straight from the result. Tabs (All, Leads, Deals, Pages…) narrow the results, “See all” opens every matching lead in the list, Projects show up too, and your recent searches and opened records wait for you when you open it.",
        href: "/crm/leads", 
        check: ["Press Ctrl E and type part of a lead's phone → the lead shows with Call and WhatsApp buttons.", "Type a common name → tabs appear; press Tab to switch.", "Close and open again → Recent shows what you opened."],
      },
      {
        id: "reshuffle-sa", who: "Super Admin", title: "Reshuffle button only for the Super Admin",
        body: "The Reshuffle (bulk automation) button on the leads list is now only shown to, and only runs for, the Super Admin.",
        show: sa,
      },
    ],
  },
  {
    id: "2026-12-22",
    date: "2026-12-22",
    title: "Agents can add projects, new Site visits page, Areas fixed",
    items: [
      {
        id: "messenger-2", who: "Everyone", title: "Messenger: replies, reactions, voice notes, polls, @mentions and team groups",
        body: "Hover a message (or tap the small icon on a phone) to react with an emoji, reply, forward it, pin it or turn it into a task. Type @ and a name in a group to mention someone: they get an urgent alert even if they muted the chat. Hold a quick voice note with the mic button, start a poll in a group, mute or pin a chat, and search all your messages. A green dot shows who is online and groups show who has seen your message. Admins can make announcement channels where only they post, and team groups (whole company, each department, each branch) that follow HR every day.",
        href: "/chat", show: m("chat"),
        check: ["Messenger → refresh icon (top): team groups appear for the company, each department and branch.", "Open a group → hover a message → 👍 and Reply; type @ and pick a name.", "Mic button → record a few seconds → Send: a voice note plays.", "New → New group → tick Announcement channel: other members see “only admins post here”."],
      },
      {
        id: "finance-periods", who: "Finance team and Super Admin", title: "Finance: week, month, quarter and year reports, monthly bills from entries",
        body: "Finance → Report now switches between Week, Month, Quarter and Year. One Export button: pick the period, then PDF, Print or Excel, and you get exactly that period (the yearly export no longer gives the month). On Entries, the calendar icon on an expense marks it as a monthly bill (K-Electric, maintenance…) so you don't type it again in Monthly bills.",
        href: "/finance/report?period=year", show: m("finance.report"),
        check: ["Finance → Report → Year: totals, a bar per month and categories against last year.", "Export → Year → PDF: the PDF says the year, not a month.", "Entries → calendar icon on K-Electric: it shows “Monthly” and appears in Monthly bills."],
      },
      {
        id: "leave-cover", who: "Super Admin", title: "Leave cover for leads (off until you switch it on)",
        body: "When an agent goes on leave, Settings → CRM → Leave cover moves their open leads and planned calls to a colleague, and gives the ones still open back the day after the leave ends. It shows who is on approved leave today. Switch it on in Settings → Company → Apps & features → “Leads: leave cover”.",
        href: "/settings/crm/leave-cover", show: (c) => c.user.isSuperAdmin,
        check: ["Switch on “Leads: leave cover”.", "Settings → CRM → Leave cover: pick an agent, a colleague and a date → their open leads move; the lead history shows it.", "Give back now: the leads return."],
      },
      {
        id: "contact-process", who: "Sales agents and CRM managers", title: "Contact process on new leads",
        body: "New leads now show a step-by-step contact process: first call within 5 minutes, a WhatsApp intro if there's no answer, then calls later that day, the next day and on day 3, and a last message on day 7. Each step has a tip and a ready message. After each try, pick what happened and the next step is planned for you. You still move stages and plan calls yourself. Super Admins change the steps in Settings → CRM → Contact process.",
        href: "/settings/crm/contact-process", show: m("crm"), feature: "crm-contact-process",
        check: ["Open a new lead: the Contact process card shows step 1 with a Call button.", "Pick “No answer” and Save: step 2 (WhatsApp intro) is next with the message ready.", "Settings → CRM → Contact process: change a step and save; the lead shows the change."],
      },
      {
        id: "android-app-2", who: "Everyone with the Android app", title: "New AMS Android app 2.0",
        body: "The Android app is rebuilt for Android 15 with Google's latest security settings: HTTPS-only with the phone's trusted certificates, sign-in never copied into phone backups, Google Safe Browsing on, and the screen no longer hides under the status bar or keyboard. It also tells you itself when a newer app is ready. If you have the old app: uninstall it once, then install the new one from the sign-in page or the yellow banner.",
        href: "/app/AMS.apk", show: () => true,
        check: ["On an Android phone with the old app: the yellow banner shows; Download new app → uninstall old → install.", "Open the new app: sign in, check-in with camera/location, download a payslip PDF."],
      },
      {
        id: "login-refresh", who: "Everyone", title: "Refreshed sign-in, password and policy pages",
        body: "The sign-in page keeps its look with a cleaner finish: a live Karachi clock, a soft skyline, a clearer welcome, a proper “Forgot password?” screen with a “Check your inbox” confirmation, and the same style on the set-password page from the welcome email. Privacy and Terms have a new header, tabs between them and an “On this page” list.",
        href: "/privacy", show: () => true,
        check: ["Sign out → the new sign-in page; Forgot password? → send → “Check your inbox”.", "Open /privacy and /terms."],
      },
      {
        id: "health-plus", who: "Super Admin", title: "System health: one status, instant alerts, security watch",
        body: "Settings → System health now starts with one status — green (normal), amber (needs a look) or red (broken now). When it turns red (a job stopped, backups failing, disk almost full, errors piling up, someone guessing passwords, a connection down) every Super Admin gets an email at once. New: memory, database speed and disk space with the last 48 hours, the biggest database tables, a security watch (failed sign-ins and from where, who has no 2-step, new devices, logins unused for 60 days) and the state of every connection (Google Drive, email, Meta ads, Zameen, phone system, attendance machines).",
        href: "/settings/health", show: sa,
        check: ["Settings → System health → the coloured status at the top, Server charts, Security watch and Connections are shown."],
      },
      {
        id: "hr-full-access", who: "HR · Super Admin", title: "HR runs all of HR (new HR Head role)",
        body: "Anyone whose role covers HR for the whole company (HR team, or the new HR Head role) can now also: edit HR settings pages (custom fields, terms, notification templates, HR dashboard, email verification), change employee codes and the code prefix, import HR data and ResourceInn attendance, create logins for new staff (Employee role), and arrange the HR & My Space menus — besides approving every HR request. Super Admin only stays for what's critical: deleting employees, punches or attendance logs, the HR change log, users & roles, backups, security and company settings.",
        href: "/settings/hr", show: sa,
        check: ["Settings → Users → give the HR head the “HR Head” role; she can open HR Settings → Custom fields and add one, and approve an overtime request."],
      },
      {
        id: "report-formats-people", who: "Super Admin · HR", title: "Daily reports: a format for everyone",
        body: "Reports → Day reports → Report templates now starts with “Who gets which format”: every person, the layout they fill today, a dropdown to change it, and “Custom for <name>” to make a personal copy you can edit. New ready-made layouts: Calling (CSR), HR, Admin / Office, Finance / Accounts and Team lead / Manager, next to Sales, Marketing, Social media, Designer and Videographer.",
        href: "/reports/day-reports/questions", show: sa,
        check: ["Report templates → pick a person → Custom for them → their copy appears below to edit; their My Space → Daily report shows it."],
      },
      {
        id: "backup-security", who: "Super Admin", title: "Backups: industry-level protection",
        body: "Settings → Backup now has: “Confirm it's you” — restoring, changing backup settings, disconnecting a copy, making a recovery key or downloading the key file needs your 2-step code (or password) again; every such action, and every failed check, is notified and emailed to all Super Admins with time and IP. Daily copies are always kept 30+ days. The backup encryption key changes every 90 days (old backups still open). A lock test checks the second copy can't be deleted, and a Backup security score shows what's still missing.",
        href: "/settings/backup", show: sa,
        check: ["Settings → Backup → try Download key file → refused until you confirm; confirm with your code → it downloads and all Super Admins get an alert.", "Backup security score lists what's missing (e.g. bucket lock)."],
      },
      {
        id: "lead-lost-reasons", who: "Agents · Super Admin", title: "Closing a lead asks why",
        body: "Close lead → pick the closing stage and the reason (too expensive, wrong location, bought elsewhere, not reachable, just browsing…) plus optional details. Reports → Lost reasons now shows closed leads by real reason, by source, project and agent, and a reason × source table. Super Admins can edit the list of reasons there.",
        href: "/reports/lost", show: m("reports.lost"),
        check: ["Open a lead → Close lead → choose Not Interested + “Too expensive” → Close lead; Reports → Lost reasons shows it under that reason."],
      },
      {
        id: "hr-only-approvals", who: "HR · Super Admin · Managers", title: "HR requests are approved by HR and Super Admins",
        body: "Every HR request — leave, attendance corrections, shift swaps, expenses, loans, profile changes, documents, new check-in devices, overtime, salary changes — now goes straight to HR and the Super Admins, not to managers. Requests already waiting with a manager moved to HR. Settings → HR → Approvals can switch back to the approval chains.",
        href: "/approvals", show: m("hr.employees"),
        check: ["Settings → HR → Approvals shows “✓ Only HR and Super Admins approve”; a new leave request appears in HR's Approvals, not the manager's."],
      },
      {
        id: "lead-calls-history", who: "Everyone in CRM", title: "Leads show the calling team's calls and remarks",
        body: "A lead's timeline now also shows every call made to its number from the Calls dialer (any campaign): the result, how long, the campaign, the agent and their remarks. Completed tasks and comments stay on the timeline under the day they were done.",
        href: "/crm/leads", show: m("crm.leads"),
        check: ["Open a lead whose number was called from Calls → the timeline shows “Call (Calls team) — <result>” with the agent's remarks."],
      },
      {
        id: "calls-idle-leaderboard", who: "Calling supervisors · Agents", title: "Calls: idle alert, leaderboard and streaks",
        body: "Supervisors (and the agent's manager) get a notification when an agent has started calling but made no call for 20 minutes during calling hours (11 am–7 pm, not on a break) — once per idle stretch. The wallboard now shows today's top caller, most interested, best reach rate, and target streaks: how many working days in a row each agent hit their calls target.",
        href: "/calls/wallboard", show: m("calls", "edit"), feature: "calls-leaderboard",
        check: ["Wallboard → four boxes at the top: Top caller, Most interested, Best reach rate, Target streaks."],
      },
      {
        id: "lead-done-plan-next", who: "Agents", title: "Leads: done + plan the next call in one tap",
        body: "On a lead's task, next to Completed: “Done + call tomorrow”, “+ in 3 days”, “+ in a week” close the task and plan the next call, so the lead stays in your Today / Overdue lists. A lead with nothing planned shows an amber bar with the same buttons; the Leads list's “Nothing planned” pill finds them all.",
        href: "/crm/leads?activity=none", show: m("crm.leads"),
        check: ["Open a lead with an overdue task → Done + call tomorrow → the task is done and a “Follow up” call appears for tomorrow."],
      },
      {
        id: "back-where-you-came", who: "Everyone", title: "Back arrows go where you came from",
        body: "Every ← back arrow in AMS now takes you to the page you were on before (with its filters), not a fixed dashboard. Forms you just saved are skipped. If you opened a page fresh from a link, the arrow goes to its section as before.",
        href: "/home", show: () => true,
        check: ["Calls → Numbers → open a batch → ← goes back to Numbers (not the Dialer)."],
      },
      {
        id: "calls-fresh-start", who: "Calling supervisors", title: "Calls: give old numbers a fresh start",
        body: "Calls → Numbers (or a batch report): tick old numbers → “Fresh start for another agent”, name the new batch and pick the agent. The new agent gets them clean — no earlier result, remarks or tries in their dialer. The first agent's record is kept: it shows as “Earlier: …” on the Numbers page and in the Excel download, and every old call stays in History and Reports under the agent who made it.",
        href: "/calls/numbers?show=all", show: m("calls", "edit"),
        check: ["Numbers → filter a batch that was already called → tick some → Fresh start for another agent → the new agent's dialer shows them as first calls; Numbers shows “Earlier: <first agent> — <result>”."],
      },
      {
        id: "calls-bulk-batches", who: "Calling supervisors", title: "Calls: bulk actions on batches",
        body: "In a campaign, tick batches (or all) → give to an agent, unassign, merge into one named batch, call every number again, mark completed / open again, remove the batches with their numbers back to unassigned, or delete batches with their numbers. A batch's 2nd round goes with it; a safety copy is taken before removing or deleting. Batch reports now have tick boxes on every number too, and Shift-click ticks a whole range (like Leads).",
        href: "/calls/campaigns", show: m("calls", "edit"),
        check: ["Open a campaign → tick 2 batches → Merge into one batch “Test” → one batch “Test” with all their numbers."],
      },
      {
        id: "area-map", who: "Everyone in Inventory", title: "Areas on the map",
        body: "Every area page now has a map of its available listings (tap a pin for price and link), with Google Maps and “Big map” buttons. Inventory → Map has an area picker to show just one area.",
        href: "/inventory/map", show: m("inventory.units"),
        check: ["Open an area with listings that have a location → the map shows their pins; Big map opens Inventory → Map filtered to that area."],
      },
      {
        id: "ai-paste-qwen", who: "Super Admin", title: "Projects AI mode: paste text, Qwen ready",
        body: "Inventory → Projects → AI mode now has a box to paste the project's details (a WhatsApp message, website text, price list) instead of, or as well as, files. AMS can also use Qwen to read them once a Qwen API key is added on the server.",
        href: "/inventory/projects/ai", show: sa, feature: "inv-projects-ai",
        check: ["AI mode → paste a few lines (name, sizes, prices, 25% down, possession) → Read with AI → the fields are filled."],
      },
      {
        id: "lead-page-layout", who: "Everyone in CRM", title: "Lead page layouts",
        body: "On a lead, the new “Layout” button (next to Edit) lets you move the blocks (lead score, follow-up plan, contact, source, requirement, more) up or down and hide the ones you don't use. Save it as your own layout, or go back to the standard one. Super Admins can set the standard layout for everyone.",
        href: "/crm/leads", show: m("crm.leads"),
        check: ["Open a lead → Layout → hide Lead score, move Requirement up → Save as my layout → the page changes; Layout → Use the standard layout brings it back."],
      },
      {
        id: "report-templates-people", who: "Super Admin · HR", title: "Daily report templates for specific people",
        body: "Reports → Day reports → Report templates: besides departments and designations, you can now give a template to specific people (e.g. a Sales format for one marketing person who also sells). A person picked by name gets that template first. Every report sent stays saved in AMS.",
        href: "/reports/day-reports/questions", show: sa,
        check: ["Open a template → Specific people → add someone → Save; that person's My Space → Daily report shows that template's lines."],
      },
      {
        id: "backup-shrink-alarm", who: "Super Admin", title: "Backups: alarm when data disappears",
        body: "Each backup now records how many rows every table has. If leads, deals, call numbers, employees, punches, payslips, finance entries or users drop sharply since the backup before, Super Admins get a notification and an email at once, with how to bring them back. Settings → Backup shows each backup's row counts and what changed.",
        href: "/settings/backup", show: sa,
        check: ["Settings → Backup → Back up now; the new row shows “… rows · nothing important dropped”, and opening it lists every table's count."],
      },
      {
        id: "visits-location-colleague", who: "Agents", title: "Site visits: simpler, one person per visit, location required",
        body: "Log a site visit for yourself with just the client's name (phone optional), your remarks, the address and your current location (required). Going for a colleague's client? Write their name in the remarks (e.g. “Nazia's client”) — AMS links the visit to them and tells them. A phone number that's already a lead puts the visit on that lead; a new number becomes a lead.",
        href: "/crm/visits", show: m("crm.visits", "create"),
        check: ["Site visits → Log a visit → name only, remarks “<colleague>'s client”, no location → AMS asks for it; share location → saved and linked to that colleague."],
      },
      {
        id: "calls-numbers-tools", who: "Calling supervisors", title: "Calls: country filters, new named batches, best time by country",
        body: "Calls → Numbers: filter by country code or starting digits (+44, +4420, 0300; put a minus in front to leave them out), see counts per country in one click, and tick numbers (or all matching) → “Make a new batch (named)” — unassigned or straight to an agent, ready to call. Every batch report has “Manage numbers”. Reports → “Best time by country” shows, per country code, the hours when people pick up most.",
        href: "/calls/numbers?show=all", show: m("calls", "edit"),
        check: ["Numbers → type +971 in the code box → only UAE numbers; tick 3 → Make a new batch “Test” → it appears in the campaign's batches, unassigned.", "Reports → Best time by country → a row per country with hours coloured by pick-up rate."],
      },
      {
        id: "projects-approve-role", who: "Projects Manager · Super Admin", title: "Projects Managers edit projects without waiting",
        body: "Project edits by a Super Admin or anyone whose role has Projects → Approve (the Projects Manager role has it) go live straight away, and they can approve other people's pending edits. Everyone else's edits still wait for approval. Every change stays in the project's history. Give Approve to more roles in Settings → Roles & Permissions → Projects & Blocks.",
        href: "/settings/roles", show: sa,
        check: ["Log in as a Projects Manager, edit a project's delivery date → it changes at once and the history shows it as applied."],
      },
      {
        id: "meta-ads-recon", who: "Finance", title: "Meta ads reconciliation",
        body: "Finance → Meta ads reconciliation: upload Meta's “Invoice and campaign” report (all 4 ad accounts) and your bank statement. AMS matches each Meta charge to the bank debit, shows what the bank added on top (FX, fees, tax), spend per ad account and per campaign with the true cost, flags anything that doesn't match, downloads to Excel, and creates the Finance entries (Meta Ads + Bank charges & tax) in one click.",
        href: "/finance/meta-ads", show: m("finance", "create"),
        check: ["Upload one Meta invoice report and the bank statement → the totals and per-account table show; Create Finance entries → Entries list shows them with tag Meta Ads; running it again says “already entered”."],
      },
      {
        id: "lead-bulk-editor", who: "People with Leads bulk actions", title: "Bulk editor for leads",
        body: "Tick leads (or “For all” the whole filter) → Select action → Edit fields: set Source, Source info (replace or add a line), Project, Branch, Area, Interest, Property type, Budget, Campaign, CSR agent or Broker on all of them at once — or clear the field. Each lead's history notes the change.",
        href: "/crm/leads", show: m("crm.leads", "bulk"),
        check: ["Tick 3 leads → Select action → Edit fields → Source = Zameen → Apply → the 3 leads show Zameen and their history says “Source set to Zameen (bulk edit)”."],
      },
      {
        id: "my-month-digest", who: "Everyone · Boss", title: "My Space: “My month” · Monday digest now has cash and “needs you”",
        body: "My Space home shows your month on one row: attendance %, leave left, last payslip and targets — tap any to open it. The Monday weekly summary for the Boss now also has cash in / spent, who keeps coming late, and the top 3 things waiting on you (approvals, draft payroll, leads nobody called).",
        href: "/me/home", show: () => true,
        check: ["Open My Space → the “My month” row shows 4 tiles with this month's numbers."],
      },
      {
        id: "payroll-diff-late", who: "HR and Super Admin", title: "Payroll: what changed since last month · Monday late alert",
        body: "A draft payroll now shows, before you approve, how it differs from last month: total net up or down, who's new, who's missing, and everyone whose pay moved by 1,000+ with the lines behind it (e.g. “Short hours more 6,031”). Every Monday HR and Super Admins also get a list of people who keep coming late, such as “late 4 times, 3 of them on Mondays”.",
        href: "/hr/payroll", show: m("hr.payroll", "edit"),
        check: ["Open a draft payroll month → the “Compared with …” box lists changes; the people and amounts match the register."],
      },
      {
        id: "lead-speed-journey", who: "Everyone with Leads", title: "Leads: waiting timer, journey strip, smarter auto-fill",
        body: "New leads nobody has called yet show “waiting 12 min” in the list (red after 15 minutes). Each lead page shows its journey on one line — came in, given to, calls, WhatsApp, visits, stage changes — with the time between each and how fast the first contact was. Budget, area and property type are read from the source info for leads created by hand and imports too.",
        href: "/crm/leads", show: m("crm.leads"),
        check: ["Create a lead → the list shows “waiting 0 min”; log a call → it disappears and the lead page journey shows “first contact after …”."],
      },
      {
        id: "leads-smart-search", who: "Everyone with Leads", title: "Leads: one smart search bar",
        body: "Type plain words in the Leads search: “haya new request dha”, “not contacted 7 days”, “budget 2-3 cr”, “+4420”, “-junk” (minus = not). Suggestions show how many leads each gives; every filter is a tag you can click to change or remove. Save a search as a view; Super Admin can set one as the standard view for everyone.",
        href: "/crm/leads", show: m("crm.leads"),
        check: ["Leads → type “new request” → pick the Stage suggestion → a tag appears and the count matches; type “-new request” → it's excluded."],
      },
      {
        id: "hr-change-log", who: "Super Admin", title: "HR change log: see every change HR makes",
        body: "HR → More → HR change log: every check-in / check-out edit with what it was before, deleted or moved punches, approved corrections, salary and payroll changes, and profile edits (old → new). Filter by who changed it, download to Excel. Only Super Admins can see it — HR no longer sees the attendance change log.",
        href: "/hr/change-log", show: sa,
        check: ["As HR, edit someone's check-out → as Super Admin open HR change log: the edit shows with before / after and HR's name. As HR, Attendance logs has no Change log tab."],
      },
      {
        id: "payslip-why", who: "Everyone", title: "Payslips explain every deduction",
        body: "Each deduction on a payslip now says why: the dates absent or late, the days short and by how much, and the rate used. Adjustments need a reason, shown on the payslip. Payroll settings can also show one Basic salary line and switch income tax off.",
        href: "/me/payslips", show: () => true,
        check: ["HR → Payroll → open a month → click a person: each deduction has a “Why” line; the printable payslip lists “Deductions explained”."],
      },
      {
        id: "visit-together", who: "Sales agents", title: "Site visits together",
        body: "Log a visit → Who → Also going: add the colleagues going with you. They get a notification and tap I'm going or Not me on the visit; the card shows who confirmed. Whose client it is now comes from the phone number when it's already someone's lead.",
        href: "/crm/visits", show: m("crm.visits", "create"),
        check: ["Log a visit, add a colleague under Also going → they see the visit with I'm going / Not me; after confirming the card shows + Name ✓."],
      },
      {
        id: "project-approvals", who: "Everyone", title: "Project edits need a Super Admin's approval, with full history",
        body: "When anyone except a Super Admin edits a project, the change waits for approval: Super Admins get a notification and see each field old → new on the project, with Approve / Reject. Every change (applied, approved or rejected) stays in the project's Changes history.",
        href: "/inventory?tab=projects", show: m("inventory.projects"),
        check: ["Log in as a projects manager, edit a project's delivery date → it says it's waiting for approval; as Super Admin open the project → Approve → the new date shows and the history lists it."],
      },
      {
        id: "client-pages", who: "Sales agents", title: "Better client pages for listings and projects",
        body: "The page clients open from your WhatsApp link is new: a big photo gallery (tap for full screen), price and key facts, and WhatsApp / Call buttons that stay at the bottom on phones. Projects now have their own client page too — price range, payment plan, amenities and location — with you as the contact. Find it on a project: Copy client page link, or it's added to Share on WhatsApp.",
        href: "/inventory?tab=projects", show: m("inventory.projects"),
        check: ["Open a project → Client page: gallery, payment plan bar, amenities; on a phone, WhatsApp / Call stay at the bottom."],
      },
      {
        id: "shift-edit-panel", who: "HR", title: "Edit a shift: settings and everyone on it in one place",
        body: "Shifts → Edit opens a panel with the shift's settings and its people: tick people to move them to another shift, or search and tick others to add them. The panel stays open so you can keep going. Ticking several shifts in the list still moves or removes them in bulk.",
        href: "/hr/attendance/shifts", show: m("hr.attendance"),
        check: ["Shifts → ⋮ → Edit: the panel shows Settings, On this shift (with Move) and Add people."],
      },
      {
        id: "hr-menu-simple", who: "HR", title: "A simpler HR menu",
        body: "HR now has 8 sections: Dashboard, People, Attendance, Payroll, Requests, Performance, Reports and Settings. Each shows the everyday pages; the rest are under More. Every rule you can change is under Settings (Attendance & pay rules, Leave types & holidays, Approval chains, Payroll & tax).",
        href: "/hr", show: m("hr.employees"),
        check: ["Open HR: 8 sections on the left; Attendance shows Daily attendance, Time Sheet, Scheduling, Shifts, Leave and More."],
      },
      {
        id: "visit-form-v4", who: "Sales agents", title: "Simpler site visit form, new clients become leads",
        body: "Log a visit now has one client box: type a name or phone and pick one of your leads, or enter a new client (name and phone are required). A number already in AMS puts the visit on that lead; a new number creates the lead with the visit on it. Quick times: Today 4 pm, Tomorrow 12 pm and more.",
        href: "/crm/visits", show: m("crm.visits", "create"),
        check: ["Site visits → Log a visit: type a new number → “New client — a lead is created”; save → the lead exists with the visit on its timeline."],
      },
      {
        id: "pay-policy-dec", who: "HR", title: "New payroll rules, all in Policy Planner",
        body: "Flexible staff can be paid by hours: no absent, late or half-day rules, only hours short of the month are deducted (salary ÷ working days × hours a day). Fixed timing: every Nth late = 1 day, and coming N hours late or leaving N hours early = half day. Peon overtime counts only past the minutes you set and becomes an overtime request for HR to accept; payroll pays only accepted ones. Every number is changeable in HR → Policies → Policy Planner.",
        href: "/hr/policies/planner", show: m("hr.employees"),
        check: ["Policy Planner shows Flexible timing pay, half-day hours and Overtime needs HR's OK.", "Recalculate a draft payroll: flexible staff show one Short hours line instead of absent / late lines."],
      },
      {
        id: "flex-no-half", who: "HR", title: "Flexible timing: no half days",
        body: "People on a flexible shift are never marked half day, late or early-left. A short day counts as present and the missing hours show as Short time. Fixed shifts keep the half-day rule.",
        href: "/hr/attendance?view=month", show: m("hr.attendance"),
        check: ["Monthly register: a sales person's short day shows Present, not Half day; their Short time shows the missing hours."],
      },
      {
        id: "lead-dupe-popup", who: "Sales agents", title: "Duplicate number? Decide right away, nothing typed is lost",
        body: "On a new lead, as soon as you type a phone or e-mail that is already in AMS a pop-up shows whose lead it is, with Add to the existing lead or Create a new lead anyway. Adding to the existing lead fills in what it was missing and puts everything you typed on it as a note. Forms also no longer empty themselves after a warning.",
        href: "/crm/leads/new", show: m("crm.leads", "create"),
        check: ["New lead: type a number that is already a lead → the pop-up appears; pick Add to the existing lead and save → you land on the old lead with a New enquiry note."],
      },
      {
        id: "dock-buttons", who: "Everyone", title: "Small round buttons at the bottom right",
        body: "Messenger, Notifications and Tutorials are small round buttons at the bottom right again. They open as pop-ups; Tutorials opens the guide for the page you are on.",
        href: "/home", show: () => true,
        check: ["Bottom right: three small round buttons; Tutorials opens this page's guide."],
      },
      {
        id: "ri-import", who: "HR", title: "Attendance now matches ResourceInn",
        body: "AMS now has the punches it couldn’t read itself (ResourceInn mobile app, approved attendance requests and HR’s edits), each person is on their ResourceInn shift (sales on the flexible 9-hour shift) and Sunday is a day off on every shift. Super Admins can run Attendance → Logs → Import from ResourceInn again at any time; it only adds what’s new.",
        href: "/hr/attendance?view=month", show: m("hr.attendance"),
        check: ["Monthly register: Sundays are blank (day off), sales staff are no longer late every day, Farhan and Iqra show present.", "Logs → Change log shows the import."],
      },
      {
        id: "attendance-inout-button", who: "HR", title: "Attendance reads the machine’s In / Out button, like ResourceInn",
        body: "AMS now keeps the Check In / Check Out button pressed on the machine (and on web check-in and approved corrections) and uses it the way ResourceInn does: two Check Outs and no Check In is a missing check-in, not a full day. A check-out up to 5 hours after the shift ends still counts for that day, even after midnight (a 3–9 pm shift checked out at 12:27 am). Punches show In / Out in the timesheet and the logs.",
        href: "/hr/attendance/logs?tab=machine", show: m("hr.attendance"),
        check: ["Attendance → Logs → Machine: new punches show Check in / Check out next to the source.", "Run Calculate for this month: older machine punches get their In / Out button filled in."],
      },
      {
        id: "matches-projects", who: "Sales agents", title: "Matches for projects too",
        body: "Leads → Matches has a Listings / Projects switch. Projects checks each open lead against the active projects — the project they asked about, their area, budget against the price range, property type and developer — and shows the best three with an “Offer best project” WhatsApp message.",
        href: "/crm/matches?show=projects", show: m("crm.matches"),
        check: ["Matches → Projects: leads with an area or budget show fitting projects with a % and why."],
      },
      {
        id: "visits-copy-report", who: "Sales agents, managers", title: "Site visits: copy for WhatsApp, report, edit",
        body: "Site visits has “Copy today for WhatsApp” — every visit with the agent, time, client name, project and meeting point (never the client's number). Reports → Site visits shows a day, week or month per agent, with the same copy. Each visit can be edited (time, agent, meeting point, notes); Super Admins can also archive (hidden, can be restored) or delete.",
        href: "/reports/visits", show: m("crm.visits"),
        check: ["Site visits → Copy today for WhatsApp → paste: names but no phone numbers.", "Reports → Site visits → Week: visits per agent.", "Edit a visit's meeting point → saved; Archive (Super Admin) → it moves to the Archived tab; Restore brings it back."],
      },
      {
        id: "probation-auto", who: "HR", title: "Probation ends by itself",
        body: "Settings → HR → General: set the probation length in months (default 3). Everyone on probation gets an end date (joining date + those months), and on that date AMS confirms them automatically — status Active, “Confirmed” on their timeline, and a message to them and to HR. If their manager recommended extending or ending, HR decides instead.",
        href: "/settings/hr?tab=general", show: m("hr.employees", "edit"),
        check: ["Settings → HR → General: Probation (months) and “End probation automatically” are there.", "An employee whose probation end date has passed becomes Active the next morning, with “Confirmed after probation” on their timeline."],
      },
      {
        id: "visits-v3", who: "Sales agents", title: "New Site visits page",
        body: "Site visits has a new layout: today / upcoming / done tabs with counts, stats at the top, and each visit as a card with its date, client, project, meeting point and buttons (Check in, Directions, WhatsApp client). Done visits are grouped by day, with Mine / Everyone and search.",
        href: "/crm/visits", show: m("crm.visits"),
        check: ["Open Site visits: the tabs show counts; Done groups visits by day; search finds a client by name."],
      },
      {
        id: "areas-fix", who: "Everyone in Inventory", title: "Areas: projects show under the right area",
        body: "A project whose location says “DHA Phase 8, Karachi” now counts under DHA Phase 8 (the city isn't treated as a different area), and the extra areas that were made that way are cleaned up.",
        href: "/inventory?tab=areas&aview=projects", show: m("inventory.projects"),
        check: ["Areas → Projects: each area lists all its projects; no duplicate “…, Karachi” areas."],
      },
      {
        id: "agent-projects", who: "Sales agents", title: "Add a new project from a lead",
        body: "On a lead, choose Project → Other, type the name, keep “Add it to Inventory → Projects” ticked and (if you know them) the developer and area. The project is created and linked to the lead, and the project manager is told to add photos, prices and the payment plan.",
        href: "/crm/leads/new", show: m("crm.leads", "create"),
        check: ["New lead → Project: Other → type a new name, developer and area → save: the project appears under Inventory → Projects and the Super Admin gets a notice."],
      },
    ],
  },
  {
    id: "2026-12-21b",
    date: "2026-12-21",
    title: "Bill reading fixed, simpler reports, smoother tabs",
    items: [
      {
        id: "lead-broker", who: "Sales", title: "Broker tick on leads",
        body: "On a lead, click the Broker box next to the name to mark it as a broker / dealer (click again to unmark). Brokers show a ✓ Broker tag in the leads list, and the filter has Brokers: only / hide.",
        href: "/crm/leads", show: m("crm.leads"),
        check: ["Open a lead → click Broker: it turns gold with a tick.", "Leads → filter → Brokers: Brokers only → just the ticked leads."],
      },
      {
        id: "photos-hd", who: "Everyone in Inventory", title: "Sharper photos, lighter uploads",
        body: "Listing and project photos now show in HD on sharp screens, and new photos are compressed once when uploaded (big phone photos become about half a megabyte with no visible loss), so pages load faster.",
        href: "/inventory", show: m("inventory.projects"),
        check: ["Open a project or listing on a laptop / phone: photos look crisp.", "Upload a 5 MB phone photo: it saves and shows quickly."],
      },
      {
        id: "areas-projects", who: "Everyone in Inventory", title: "Areas: Listings or Projects view",
        body: "Inventory → Areas has a Listings / Projects switch. Projects shows each area's projects with price range, delivery and developers, and “Projects here” opens them. Area cards now use a real photo from that area when the area has none.",
        href: "/inventory?tab=areas&aview=projects", show: m("inventory.projects"),
        check: ["Areas → Projects: each card lists its projects; Projects here opens only that area's projects."],
      },
      {
        id: "ocr-fix", who: "Finance", title: "Bills are read from photos and PDFs again",
        body: "Attach a bill photo or a PDF (even a scanned one) when adding an expense: AMS fills the amount, shop, date and invoice number. Small or blurry phone photos are enlarged and cleaned up first, so they read better.",
        href: "/finance/entries?new=expense", show: m("finance", "create"),
        check: ["Add expense → Choose files → a bill photo: amount, paid to, date and bill no. fill in.", "Same with a scanned PDF bill."],
      },
      {
        id: "reports-simple", who: "Managers", title: "Daily, weekly and monthly reports are shorter",
        body: "The WhatsApp text of the leads reports is now plain: leads, contacted, visits, converted, each agent on one line, who is still waiting for a call, and the sources in one line. No stage-change lists.",
        href: "/reports/daily", show: m("reports.crm"),
        check: ["Reports → Daily → Copy text: no “Stage updates” or “Reassigned” lists."],
      },
      {
        id: "tabs-smooth", who: "Everyone", title: "Smoother tab bars",
        body: "When tabs or stage chips don't fit, they fade at the edge with a small arrow inside the bar — no big round button over the tabs.",
        href: "/crm/leads", show: () => true,
        check: ["All leads: the tabs and stage chips scroll smoothly with the small arrows."],
      },
    ],
  },
  {
    id: "2026-12-21",
    date: "2026-12-21",
    title: "Stronger backups: undo, safety copies, alarms and a second copy",
    items: [
      {
        id: "projects-ai", who: "Super Admin", title: "Projects AI mode", feature: "inv-projects-ai",
        body: "Inventory → Projects → AI mode: drop in the brochure and payment plans. AMS reads them and fills the whole project (details, prices, payment plan, amenities, nearby, description) and pulls the pictures out of the brochure. Check, untick what you don't want, press Create project. Only Super Admins see it.",
        href: "/inventory/projects/ai", show: sa,
        check: ["Projects tab → AI mode → choose a brochure PDF and a payment plan → Read with AI: the details are filled and the brochure's pictures are shown ticked.", "Create project: the project opens with the photos in its gallery and both files attached."],
      },
      {
        id: "visits-v2", who: "Sales agents", title: "Site visits: meeting point, client details, book for another agent",
        body: "When you log or plan a site visit you can add the meeting point (address, “Use my current location” or a Google Maps link), the client's email and what they're after, and choose who will do it — you or another agent (they get notified). Each visit has Directions and “Send to client on WhatsApp” with the time, the location and the agent's number. Upcoming visits for the next 30 days are listed too.",
        href: "/crm/visits?log=1", show: m("crm.visits", "create"),
        check: ["Site visits → Log a visit → Client not in AMS → fill name, phone, meeting point, pick another agent, Plan for later → Save: it shows under Upcoming with “Booked by”.", "Press “Send to client on WhatsApp”: the message has the time, the map link and the agent's number."],
      },
      {
        id: "project-gallery", who: "Everyone in Inventory", title: "Project photos: arrows and a full-screen viewer",
        body: "On a project's page, flip through photos with the arrows, or press View all for a full-screen viewer with thumbnails, keyboard arrows and swipe on phones.",
        href: "/inventory?tab=projects", show: m("inventory.projects"),
        check: ["Open a project with photos → arrows change the photo → View all → ← → keys and thumbnails move through every photo; Esc closes."],
      },
      {
        id: "menu-buttons", who: "Everyone", title: "Messenger, notifications and help moved into the menu",
        body: "The round buttons on the right are gone: Messenger, notifications and help are now at the bottom of the left menu, so nothing covers the page. Help opens the guide for the page you're on. The leads list is also taller.",
        href: "/crm/leads", show: () => true,
        check: ["Any page: no round buttons on the right; bottom of the left menu has help, Messenger (with unread count) and the bell.", "Leads list shows about 10 rows before scrolling."],
      },
      {
        id: "att-only-out", who: "HR", title: "A lone evening punch counts as a check-out",
        body: "When someone forgets to check in and only punches out (e.g. 8:40 pm), AMS now shows it as a check-out with the check-in missing, instead of a very late check-in.",
        href: "/hr/attendance", show: m("hr.attendance"),
        check: ["Find a day with one evening punch: Timesheet shows In —, Out 8:40 PM, Missing, note “Check-in missing”."],
      },
      {
        id: "safety-undo", who: "Everyone who deletes in bulk", title: "Undo after a big delete",
        body: "After you delete several records at once, an Undo bar stays at the bottom of the screen for 30 minutes — one click puts everything back. Deleting 10 or more asks you to type DELETE first, and only a Super Admin can delete more than 50 important records at once.",
        href: "/settings/recycle-bin", show: () => true,
        check: ["Tick 3 test finance entries → Delete: the Undo bar appears; press Undo → they're back.", "Calls → Numbers: tick 12 numbers → Remove → it asks you to type DELETE."],
      },
      {
        id: "safety-copies", who: "Super Admin", title: "Safety copies, restore preview, change log",
        body: "AMS now saves a copy of the app right before imports, bulk deletes and merges (Settings → Backup → Safety copies). Restoring from a backup or a safety copy shows a preview first (finance by holder and month). Settings → Change log keeps the old values of every edit to finance entries and leads, and bulk number changes — undo one, or everything one person did on a day.",
        href: "/settings/backup", show: sa,
        check: ["Settings → Backup → Safety copies: a copy from before your last import is listed → Preview shows what's missing (nothing, if nothing was lost).", "Change a test entry's category → Settings → Change log → Undo: the old category is back."],
      },
      {
        id: "safety-alarms", who: "Super Admin", title: "Alarms, second copy and a recovery key",
        body: "You get an email if finance entries, leads, numbers, contacts, deals, staff or activities drop by more than 5% within 10 minutes. Backups now run every 2 hours in office hours, keep a monthly copy for a year and a yearly one for good, and monthly Excel copies of Finance, Leads and Staff go to Drive. To finish: in Settings → Backup add your Cloudflare R2 bucket (second copy that can't be deleted), a healthchecks.io link (alarm if backups stop) and make your recovery key (print it).",
        href: "/settings/backup", show: sa,
        check: ["Settings → Backup → Extra protection: fill the R2 box and the alarm link → Test second copy & alarm → both ✓.", "Make my recovery key → print it → paste it into “Test it” → ✓.", "Test site → Settings → Test site → Run restore rehearsal: it rebuilds from the newest backup and shows how long it took."],
      },
    ],
  },
  {
    id: "2026-12-18",
    date: "2026-12-18",
    title: "Finance: who can use what, personal without category, date on Add expense",
    items: [
      {
        id: "fin-personal-wipe", who: "Super Admin", title: "Sir personal is a category in Entries; delete all and import again", feature: "fin-import",
        body: "Sir personal is no longer its own page in the Boss menu: in Finance → Entries pick the Sir personal category to see those entries. With it picked, a Super Admin has “Delete all Sir personal” (type DELETE; copies go to the Recycle bin) to import the sheet fresh. Finance → Import has “Skip rows already in AMS” — untick it to import rows again.",
        href: "/finance/entries", show: (c) => c.user.isSuperAdmin,
        check: ["Boss menu: no Sir personal item.", "Entries → Category: SIR PERSONAL EXPENSE (Sir personal) → its entries are listed.", "Delete all Sir personal → type DELETE: the list is empty.", "Finance → Import → tick Sir Personal only, empty “Only rows from” → Preview: every row of the sheet is listed."],
      },
      {
        id: "fin-import-dates", who: "Finance, Super Admin", title: "Expense import reads typed dates and says why rows were skipped", feature: "fin-import",
        body: "Finance → Import now reads dates typed as text (22/12/2026, 22-Dec-2026, 22 December 2026) as well as real Excel dates. When nothing is added, it tells you per sheet how many rows it found, the latest date, how many were before your start day, and any row whose date it can't read.",
        href: "/finance/import", show: (c) => c.user.isSuperAdmin || can(c.user, "finance.import", "import"),
        check: ["Upload the expense workbook with Sir Personal ticked → Preview: the December rows are listed.", "If nothing is listed, the message names the sheet, its latest date and the row with an unreadable date."],
      },
      {
        id: "calls-numbers-quick", who: "Calls managers, Super Admin", title: "Download or move unassigned numbers in one click", feature: "calls-numbers",
        body: "A campaign's page now has Download and “Move to another campaign…” next to the unassigned count, plus “Download all numbers”. Calls → Numbers has quick buttons: Every number (all campaigns) and Unassigned (all campaigns).",
        href: "/calls/numbers?agent=none", show: (c) => c.user.isSuperAdmin || can(c.user, "calls", "edit"),
        check: ["Open a campaign: click Download next to “not given to anyone yet” → Excel of only the unassigned numbers.", "Click “Move to another campaign…” → pick the campaign → Apply to all: they show as unassigned in the other campaign.", "Calls → Numbers → Every number → Download: one Excel of all campaigns."],
      },
      {
        id: "lead-rule-who", who: "Sales managers, Super Admin", title: "Lead history names who didn't contact the lead",
        body: "When the “Nobody contacts a new lead in time” automation runs, the lead's history now says whose lead it was — e.g. “taken from Farhan Baig, assigned to Muhammad Affan” — so you can see who missed it.",
        href: "/crm/leads", show: (c) => c.user.isSuperAdmin || can(c.user, "crm.leads", "edit"),
        check: ["Wait for the automation to move a new lead nobody called: open the lead → history shows “taken from <first agent>, assigned to <new agent>”."],
      },
      {
        id: "fin-transfer-to", who: "Finance, Super Admin", title: "Transfers can go to anyone, even with a holder limit",
        body: "Finance → Settings → Who can use what: the holders someone can pay from no longer stop them sending money to other holders. A transfer must come from one of their holders and can go to anyone — or only the holders you tick under “Transfers: holders they can send money to”.",
        href: "/finance/settings#who-can-use", show: (c) => c.user.isSuperAdmin,
        check: ["Log in as Bushra → Entries → Transfer: “From” lists only her holders, “To” lists everyone.", "Tick two holders under her “Transfers” → save: “To” lists only those two."],
      },
      {
        id: "calls-import-repeats", who: "Calls managers", title: "Import: you choose whether repeated rows are skipped",
        body: "When you import numbers, the check list shows how many rows repeat (same number and name). Keep “Skip the repeated rows” ticked to add each person once, or untick it to import every row. Numbers you deleted import again normally; only do-not-call numbers stay blocked until you remove them under Calls → Do-not-call.",
        href: "/calls", show: (c) => c.user.isSuperAdmin || can(c.user, "calls", "edit"),
        check: ["Import a sheet with the same row twice: the check list says 1 repeated row; untick the box and import → both rows are added.", "Delete those numbers and import the sheet again: all rows come back."],
      },
      {
        id: "fin-reconcile", who: "Finance, Super Admin", title: "Check your expense sheet against AMS", feature: "fin-reconcile",
        body: "Finance → Check against my sheet: upload your expense workbook. AMS lists every row missing in AMS (tick and import just those), entries in AMS that aren't in the sheet, and each holder's money in the sheet vs AMS — so you can see why a balance differs.",
        href: "/finance/reconcile", show: (c) => c.user.isSuperAdmin || can(c.user, "finance.import", "import"),
        check: ["Upload the workbook: rows found, missing and extra are counted; the balance table shows Bushra's sheet net vs AMS net.", "Tick a missing row → Import: it moves to found."],
      },
      {
        id: "fin-to-filter", who: "Finance", title: "“To” filter on Finance entries",
        body: "Finance → Entries has a To box: type any name (K-Electric, Imtiaz, Samad…) — it suggests everyone you've paid and matches part of a name.",
        href: "/finance/entries", show: (c) => c.user.isSuperAdmin || can(c.user, "finance"),
        check: ["Finance → Entries → To: type “elec”: only entries paid to K-Electric show."],
      },
      {
        id: "fin-who-can-use", who: "Super Admin", title: "Choose each person's money holders and categories",
        body: "Finance → Settings → Who can use what: for each person who adds entries, tick the money holders they can pay from and the categories they see. Nothing ticked = everything.",
        href: "/finance/settings#who-can-use", show: (c) => c.user.isSuperAdmin,
        check: ["Finance → Settings → Who can use what → Bushra: tick Bushra, Muhammad, Mubeen sir, Sir personal cash and Marketing (general); save.", "Sign in as Bushra (or View as): Paid by and Category show only those."],
      },
      {
        id: "fin-personal-nocat", who: "Finance", title: "Sir personal entries don't need a category", feature: "fin-personal",
        body: "When adding Sir personal spending the category is optional.",
        href: "/finance/personal", show: (c) => c.user.isSuperAdmin || can(c.user, "finance.personal", "create"),
        check: ["Sir personal → Add: save without choosing a category."],
      },
      {
        id: "fin-quick-date", who: "Finance", title: "Pick the date on Add expense (phone)",
        body: "The phone Add expense screen now has a date, so yesterday's bill can be added with yesterday's date.",
        href: "/finance/quick", show: (c) => c.user.isSuperAdmin || can(c.user, "finance", "create"),
        check: ["Finance → Add expense on a phone: change the date, save; the entry has that date."],
      },
    ],
  },
  {
    id: "2026-12-17",
    date: "2026-12-17",
    title: "Calling reports: pick batches and rounds, clearer reached",
    items: [
      {
        id: "import-again", who: "Calling supervisors", title: "Importing numbers no longer skips old ones",
        body: "Numbers already in the campaign (finished, or left behind after a batch was removed) are added again, fresh to call. Numbers called in another campaign are no longer skipped unless you tick it. Only do-not-call numbers, and ones an agent still has to call, are skipped.",
        href: "/calls/campaigns", show: (c) => c.user.isSuperAdmin || can(c.user, "calls", "edit"),
        check: ["Import a sheet with numbers already in the campaign: the check says they're added again, and they appear as Not called yet."],
      },
      {
        id: "call-result-buttons", who: "Super Admin, calling supervisors", title: "Make the dialer's result buttons your own",
        body: "Calls → Manage → Result buttons: rename, hide or reorder the “What happened?” buttons, and add your own (e.g. Meeting fixed) with a colour, whether it counts as reached, and whether the number is finished, comes back / goes to the 2nd round, or is never called again.",
        href: "/calls/outcomes", show: (c) => c.user.isSuperAdmin || can(c.user, "calls", "edit"),
        check: ["Result buttons → Add a button “Meeting fixed”, save: it shows on the dialer, in History and Reports.", "Hide Voicemail: it's gone from the dialer; old calls still show it."],
      },
      {
        id: "call-numbers", who: "Super Admin, calling supervisors", title: "Numbers: find, download, move or remove numbers",
        body: "Calls → Manage → Numbers: filter by campaign, batch (with its 2nd round), agent, status, last result, round or text. Download them as Excel, or move them to another batch, campaign or agent, call again, DNC or remove — ticked ones or all matching.",
        href: "/calls/numbers", show: (c) => c.user.isSuperAdmin || can(c.user, "calls", "edit"),
        check: ["Numbers → pick a campaign and “Switched off”: Download gives an Excel of them.", "Move to a batch: they appear in that batch for its agent."],
      },
      {
        id: "call-scope-picker", who: "Calling supervisors", title: "Pick several campaigns and batches in calling reports",
        body: "Reports → Agents and each person's report have a Campaigns & batches picker: tick several campaigns or batches, and for each batch choose 1st + 2nd round, 1st round only or 2nd round only.",
        href: "/calls/reports?tab=agents", show: (c) => c.user.isSuperAdmin || can(c.user, "calls"),
        check: ["Calls → Reports → Agents → Campaigns & batches: tick Batch 4 with 2nd round only; the numbers change to that round."],
      },
      {
        id: "call-reached-rule", who: "Calling team", title: "Reached and Not reached counted the same everywhere",
        body: "Reached = interested, call back, not interested, do not call and WhatsApp sent. Not reached = not answered / busy, voicemail, switched off and wrong number.",
        href: "/calls/history",
        check: ["Calls → History: Reached + Not reached + duplicates = all calls."],
      },
    ],
  },
  {
    id: "2026-12-16c",
    date: "2026-12-16",
    title: "Daily report for your role, to-do list and email",
    items: [
      {
        id: "login-links", who: "Super Admin, HR", title: "Logins & HR profiles: join each person up",
        body: "HR → Employees → Logins & HR profiles lists people with an HR profile but no login, logins with no HR profile, and pairs that look wrongly joined. AMS suggests the match (same email, phone or name): one click links them, or create the login / HR profile that's missing.",
        href: "/hr/employees/logins", show: m("hr.employees", "edit"),
        check: ["HR → Employees → Logins & HR profiles shows three counts.", "Link a suggested pair: the person disappears from the list and their profile shows the login.", "Make HR profile for a login: a new employee code opens, already linked."],
      },
      {
        id: "dayreport-templates", who: "Everyone", title: "Your daily report is now your team's numbered list",
        body: "Sales fill the same list they send on WhatsApp (arrival, calls 10/50, group postings, leads assigned and connected, visits, meetings…). Videographers, social media and designers have their own. AMS fills in what it knows; tap “Copy for WhatsApp” for the exact text.",
        href: "/me/report", feature: "me-dayreport",
        check: ["My Space → Daily report: a numbered list for your department / designation, with targets like /50.", "Copy for WhatsApp gives *Name:* *Date:* and the numbered lines."],
      },
      {
        id: "dayreport-todo", who: "Everyone", title: "To-do list inside the daily report",
        body: "Plan today and tomorrow with times. Ticked items go into your report as “Done today”, the rest as “To-do”. They also show in your Tasks.",
        href: "/me/report", feature: "me-dayreport",
        check: ["Daily report → My to-do list: add one for today at a time, tick it, and it shows under Done today in the WhatsApp text."],
      },
      {
        id: "dayreport-email", who: "Everyone", title: "Email your report from your own mailbox",
        body: "Connect your Hostinger email once (Daily report → My email). Then “Send report” also emails it from your address to the Super Admins, the Boss and your manager.",
        href: "/me/report", feature: "me-dayreport",
        check: ["Daily report → My email: enter a Hostinger email and password → Connect & test says Connected.", "Send report with the email box ticked: the admins and the manager get the email from that address."],
      },
      {
        id: "dayreport-template-editor", who: "Super Admin, HR", title: "Edit each team's daily report",
        body: "Day reports → Report templates: change the lines, targets and which lines AMS fills in, and pick which departments / designations use each template.",
        href: "/reports/day-reports/questions", feature: "me-dayreport", show: m("hr.employees", "edit"),
        check: ["Day reports → Report templates: open Sales, change the calls target to 60, save; the daily report shows /60."],
      },
    ],
  },
  {
    id: "2026-12-16b",
    date: "2026-12-16",
    title: "What's new button, Messenger moved, project editing",
    items: [
      {
        id: "project-edit-page", who: "Projects team", title: "Edit project opens as a full page, with many more amenities",
        body: "Edit project now opens on its own page (same as New project) instead of a narrow side panel. Amenities are grouped — security, utilities, parking, leisure, sports, community, in the home — with about 90 options from Pakistani and Dubai projects, each with its own icon.",
        href: "/inventory?tab=projects", show: m("inventory.projects", "edit"),
        check: ["Open a project → Edit project: a full page opens (not a side panel).", "Amenities show in 7 groups with icons; ticking some and saving shows them on the project page."],
      },
      {
        id: "whats-new-button", who: "Everyone", title: "A button for new AMS updates",
        body: "The ✨ button at the bottom of the menu (next to ? and the bell) opens What's new. A gold dot on it means there are updates you haven't seen yet.",
        href: "/help/whats-new",
        check: ["Bottom of the left menu: ✨ sits between ? and the bell and opens Tutorials → What's new.", "When a new release is out the ✨ shows a gold dot; after opening it the dot goes."],
      },
      {
        id: "messenger-float", who: "Everyone with Messenger", title: "Messenger is now a round button on the right",
        body: "On computers Messenger sits above the bell at the bottom right, with the unread count on it. On phones it's in the top bar next to the bell.",
        href: "/chat",
        check: ["On a computer: round Messenger button above the bell at the bottom right, green number when there are unread messages.", "On a phone: Messenger icon in the top bar next to the bell.", "The Messenger icon is gone from the bottom of the left menu."],
      },
    ],
  },
  {
    id: "2026-12-16",
    date: "2026-12-16",
    title: "AMS for Windows, and a separate Do not call",
    items: [
      {
        id: "do-not-call", who: "Calling team", title: "“Do not call” is now its own button",
        body: "Not interested = they said no this time. Do not call = never call this number again: it goes on the do-not-call list and every campaign skips it. Keys 1–9 and 0 pick the result.",
        href: "/calls", show: (c) => c.user.isSuperAdmin || can(c.user, "calls"),
        check: ["Calls → open a number → What happened? shows Not interested and Do not call as two buttons.", "Pick Do not call: the number appears in the do-not-call list; Not interested does not add it."],
      },
      {
        id: "windows-app", who: "Everyone (computers)", title: "AMS as a Windows app",
        body: "Download it from ams.theadvisorassociates.com/app/AMS-Windows.exe (or “Get the Windows app” on the sign-in page) and double-click it — no install. It opens AMS in its own window and is always the latest version. First time: Windows may say “Windows protected your PC” → More info → Run anyway.",
        check: ["On a computer, sign out: the sign-in page shows “Get the Windows app” under the form.", "Download and double-click AMS-Windows.exe: AMS opens in its own window, signed in after the first time."],
      },
    ],
  },
  {
    id: "2026-12-15",
    date: "2026-12-15",
    title: "Daily report, better finance report, and more",
    items: [
      {
        id: "install-app", who: "Everyone", title: "Put AMS on your phone like an app",
        body: "Short videos show how: iPhone (Safari → Share → Add to Home Screen) and Android (Chrome ⋮ → Install and create shortcut → Install). Find them in Tutorials → Getting started.",
        href: "/help?g=start",
        check: ["Tutorials → Getting started: “Install AMS on your iPhone” and “Install AMS on your Android phone” each play a video."],
      },
      {
        id: "dayreport", who: "Everyone", title: "Daily report for everyone",
        body: "Write what you did today in My Space → Daily report. Your calls, follow-ups, visits and check-in times are already filled in with exact times; add a photo or a voice note if you like. A reminder comes at 6:30 pm.",
        href: "/me/report", feature: "me-dayreport",
        check: ["Open My Space → Daily report: the left side lists today's work with times.", "Write a line, press Send report, then open Team daily reports to see it."],
      },
      {
        id: "dayreport-team", who: "Managers & Boss", title: "See your team's daily reports",
        body: "Managers see who sent a report and who hasn't, with each person's day minute by minute and any blockers. Long breaks with nothing in AMS (90 min or more) are marked in red.",
        href: "/reports/day-reports", feature: "me-dayreport", show: (c) => c.manager || boss(c),
        check: ["Reports → Team daily reports (or the button on My Space → Daily report).", "Click a name: what they wrote, their timeline and any long gap."],
      },
      {
        id: "dayreport-questions", who: "HR & Super Admin", title: "Department questions on the daily report",
        body: "Add each department's own questions (e.g. Sales: Meetings fixed today?) — they appear on everyone's report in that department.",
        href: "/reports/day-reports/questions", feature: "me-dayreport", show: (c) => m("hr.employees", "edit")(c),
        check: ["Team daily reports → Department questions: one question per line, Save.", "Open your own Daily report: the questions show under What I did."],
      },
      {
        id: "boss-reports", who: "Boss", title: "Boss dashboard: Daily reports tab",
        body: "Today's reports live (sent / not yet / blockers) and everyone's record for the month. A summary also comes every Saturday at 8 pm.",
        href: "/boss?tab=reports", show: boss,
        check: ["Boss dashboard → Daily reports tab."],
      },
      {
        id: "fin-report", who: "Finance (report access)", title: "Finance report: clearer, and for a whole year",
        body: "Every rupee now sits on a line (no more totals that don't add up), Marketing is split by who paid (Bushra / Samad), and you can print a whole year or any months. Expenses are in date order.",
        href: "/finance/report", show: m("finance.report"),
        check: ["Finance → Year / range → Whole year → PDF.", "Check that Marketing shows 'Paid by …' lines that add up to its total."],
      },
      {
        id: "fin-bulk", who: "Finance (edit)", title: "Change many entries at once",
        body: "In Finance → Entries, tick the entries and pick an action: change category, who paid, add a tag, approve, mark proof checked or delete.",
        href: "/finance/entries", show: m("finance", "edit"),
        check: ["Finance → Entries: tick 2 rows, choose Add a tag, Apply."],
      },
      {
        id: "fin-photos", who: "Finance (add expenses)", title: "Add expense on the phone: pick photos",
        body: "Besides Take photo, you can now pick bills already on your phone (From photos), several at once.",
        href: "/finance/quick", show: m("finance", "create"),
        check: ["On a phone: Finance → Add expense → From photos."],
      },
      {
        id: "fin-categories", who: "Finance (categories)", title: "Merge duplicate categories",
        body: "Finance → Categories: 'Move entries to…' moves everything from one category to another (e.g. two 'Guest Lunches' categories).",
        href: "/finance/categories", show: m("finance.categories", "edit"),
        check: ["Finance → Categories → on a duplicate, pick the right one in Move entries to…, press Move."],
      },
      {
        id: "fin-access", who: "Super Admin", title: "Detailed Finance access options",
        body: "Settings → Access permissions has new Finance rows: transfer money, money in, closed months, monthly report, everyone's balances and private holders. Private holders (Samad's) also have a 'Who else can see it' list.",
        href: "/settings/roles", show: sa,
        check: ["Settings → Roles → a role → Finance rows (Give / transfer money, Detailed monthly report…).", "Finance → Money holders → Samad → Edit → Who else can see it → tick Bushra."],
      },
      {
        id: "area-assign", who: "Super Admin", title: "Area assignment: branches and bulk actions",
        body: "Give an area to a whole branch or to agents, approve or skip many suggestions at once, and pick a different agent per lead.",
        href: "/crm/area-assign", show: sa,
        check: ["CRM → Area assignment → Areas & agents → Edit an area → tick a branch.", "Suggestions tab: tick leads → Approve."],
      },
      {
        id: "lead-branch", who: "CRM", title: "A lead's branch follows its agent",
        body: "Leads and deals now take the branch of the person they're assigned to, and change by themselves when reassigned.",
        show: m("crm.leads"),
        check: ["Open any lead → More → Branch shows e.g. 'DHA · Saad's branch'."],
      },
      {
        id: "followup-plan", who: "CRM", title: "Follow-up plan, easier to pick",
        body: "On a lead, choose Standard, Hot lead or Slow and see exactly which days the calls fall on, then Schedule.",
        show: m("crm.activities", "create"),
        check: ["Open an open lead: the Follow-up plan card is under the lead score."],
      },
      {
        id: "shifts-night", who: "HR", title: "Shifts that end after midnight",
        body: "A shift can now end the next day (e.g. 11 am – 3 am). Flexible shifts can also say how many hours are needed inside that window.",
        href: "/hr/attendance/shifts", show: m("hr.employees", "edit"),
        check: ["Attendance → Shifts → Edit → Flexible hours → Latest out 3:00 am (shows 'next day') → Hours needed 9."],
      },
      {
        id: "attendance-edit", who: "HR (attendance)", title: "Editing attendance is simpler",
        body: "Choose what to change (check-in, check-out, both or status), and you stay on the view you were on. Time boxes use AMS's own clock picker.",
        href: "/hr/attendance", show: m("hr.attendance", "edit"),
        check: ["Attendance → Timesheet → click a day → Edit → pick Check-out only."],
      },
    ],
  },
];

type Overrides = { hidden?: string[]; text?: Record<string, { title?: string; body?: string }> };
export const OVERRIDES_KEY = "whatsnew.overrides";
export async function overrides(): Promise<Overrides> {
  const raw = (await db.setting.findUnique({ where: { key: OVERRIDES_KEY } }))?.value;
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
export const itemKey = (r: Release, i: WhatsNewItem) => `${r.id}:${i.id}`;

/** The releases with only what this person can use (hidden items left out, edited text applied). */
export async function releasesFor(user: SessionUser, off: Set<string>, opts: { all?: boolean } = {}) {
  const [ov, team] = await Promise.all([overrides(), user.isSuperAdmin ? Promise.resolve([]) : teamUserIds(user.id)]);
  const ctx: Ctx = { user, off, manager: team.length > 1 };
  const hidden = new Set(ov.hidden ?? []);
  return RELEASES.map((r) => ({
    ...r,
    items: r.items
      .filter((i) => opts.all || ((!i.feature || !off.has(i.feature)) && (!i.show || i.show(ctx)) && !hidden.has(itemKey(r, i))))
      .map((i) => ({ ...i, show: undefined, ...ov.text?.[itemKey(r, i)], hidden: hidden.has(itemKey(r, i)) })),
  })).filter((r) => r.items.length);
}

/** The newest release (last 30 days) this person hasn't seen yet and has something in it for them. */
export async function unseenRelease(user: SessionUser, off: Set<string>) {
  const recent = RELEASES.filter((r) => Date.now() - +new Date(`${r.date}T00:00:00+05:00`) < 30 * 86_400_000);
  if (!recent.length) return null;
  const seen = new Set((await db.whatsNewSeen.findMany({ where: { userId: user.id, releaseId: { in: recent.map((r) => r.id) } }, select: { releaseId: true } })).map((s) => s.releaseId));
  const mine = (await releasesFor(user, off)).find((r) => recent.some((x) => x.id === r.id) && !seen.has(r.id));
  return mine ?? null;
}

/** Menu paths that changed in the last 7 days (a small dot shows next to them). */
export async function freshPaths(user: SessionUser, off: Set<string>) {
  const rs = (await releasesFor(user, off)).filter((r) => Date.now() - +new Date(`${r.date}T00:00:00+05:00`) < 7 * 86_400_000);
  return [...new Set(rs.flatMap((r) => r.items.map((i) => i.href?.split("?")[0]).filter((x): x is string => !!x)))];
}

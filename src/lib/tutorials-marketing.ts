// Marketing app guides (shown in the ? help on each Marketing page and on the Tutorials page). Client-safe.
import type { Tutorial } from "./tutorials";

const M = (t: Omit<Tutorial, "group">): Tutorial => ({ group: "Marketing", ...t });

export const MARKETING_TUTORIALS: Tutorial[] = [
  M({ key: "mkt-dashboard", module: "marketing", title: "Marketing dashboard", who: "Marketing team, owner", href: "/marketing",
    summary: "This month's real ad cost, leads, cost per lead, visits and deals, ad account balances and the latest posts.",
    steps: ["Real ad cost = what campaigns spent plus the platform's tax and bank charges on it, so cost per lead is the true number.", "A red banner warns when an ad account's balance is running low.", "Click a campaign to see its funnel and leads."] }),
  M({ key: "mkt-accounts", module: "marketing", title: "Ad accounts & payments (Facebook / Google balance)", who: "Marketing team, Finance", href: "/marketing/accounts",
    summary: "Treat each ad account like a prepaid wallet: payments go in (split into ad credit, tax and bank charges), campaign spend comes out.",
    steps: [
      "Add the ad account once (e.g. Meta – main) with the tax % the platform adds — check one receipt — and the words it shows as on the bank statement (FACEBK, META…).",
      "Paid in parts? Add each part as its own payment, whenever it happens. The balance adds them up.",
      "Add payment: if the bank statement is already uploaded in Finance → Bank, the matching lines are listed — tick the payment and its charge lines next to it (bank fee, FED, exchange) are ticked too. The amount fills itself.",
      "Otherwise type the amount that left the bank and any bank charges. AMS splits it: ad credit + tax (from the rate, or type the exact tax from the receipt) + charges.",
      "Receipt is optional: choose the PDF or photo and AMS reads the amount, date, tax and invoice number. You can also attach it later (Attach on the payment).",
      "Leave “Record it in Finance” ticked: one expense goes into Finance with the receipt, and the bank lines are marked matched, so nothing is entered twice.",
    ],
    tips: ["A yellow banner shows how many bank lines look like ad payments and aren't matched yet."] }),
  M({ key: "mkt-campaigns", module: "marketing", title: "Campaigns & cost per lead", who: "Marketing team, owner", href: "/marketing/campaigns", paths: ["/marketing/campaigns/"],
    summary: "Each campaign's real cost, leads, cost per lead, contacted, junk, visits, deals and return, counted from the CRM.",
    steps: [
      "New campaign: name, channel, the ad account it's paid from, dates and budget.",
      "Which leads count: pick the lead source and project, and type words from the lead's campaign / source info (e.g. the Meta form name). Leads created between the dates that match are counted.",
      "Add spend from the Ads Manager on the campaign page (weekly, or once at the end).",
      "Return = (commission from won deals − real cost) ÷ real cost. Copy report sends the picture and the text to WhatsApp.",
      "Excel downloads every campaign and every payment.",
    ] }),
  M({ key: "mkt-posts", title: "We just posted: like & share reminders", who: "Everyone (marketing team posts)", href: "/marketing/posts",
    summary: "When marketing posts on our page, everyone gets a pop-up and a notification to open it, like and share it.",
    steps: [
      "Everyone: the pop-up has Open the post, WhatsApp, Copy link, I've liked / shared it, and Later (asks again in 4 hours).",
      "Marketing team: paste the post link, add a title (and a picture if you like), choose how long the pop-up shows, and press Send to everyone.",
      "Under each post: how many saw it, opened it and marked it shared. Who → shows the names, including who hasn't seen it.",
      "Top sharers ranks people by posts shared in the last 30 days.",
    ] }),
  M({ key: "mkt-library", title: "Creative library", who: "Everyone (marketing team uploads)", href: "/marketing/library",
    summary: "Post graphics, videos, brochures, payment plans, floor plans, renders and logos for every project, old and new.",
    steps: [
      "Filter by project and type, or search by title and tags. Old / archived shows older material.",
      "Save downloads the file. Share sends the file itself on a phone (WhatsApp, etc.); on a computer it saves the file and opens WhatsApp Web so you can attach it. Videos share their link.",
      "Marketing team: Upload several files at once (JPG, PNG, WebP, PDF), or paste a YouTube / Drive link for videos, and pick the project and type.",
      "Edit an item to rename it, change its project or move it to Old.",
    ] }),
];

// Sending from a person's own mailbox (their Hostinger email): used for the daily report, so it reaches the admins
// and their manager from the person's own address. The password is sealed with the vault key; never stored plain.
import nodemailer from "nodemailer";
import { db } from "./db";
import { open, seal, vaultReady } from "./vault";
import { brandedEmail } from "./email-template";
import { adminAddresses, emailMode } from "./mail";

const transport = (host: string, port: number, user: string, pass: string) =>
  nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });

/** Signs in to the mailbox to check the password, then keeps it (sealed). */
export async function connectMailbox(userId: string, email: string, pass: string, host = "smtp.hostinger.com", port = 465) {
  if (!vaultReady()) return { error: "The server's secret key isn't set yet (VAULT_KEY), so passwords can't be kept safely. Ask the Super Admin." };
  try { await transport(host, port, email, pass).verify(); }
  catch (e) { return { error: `Couldn't sign in to ${email}: ${e instanceof Error ? e.message.slice(0, 160) : "unknown error"}. Check the email and password (the one you use for Hostinger webmail).` }; }
  const data = { email, host, port, passSealed: seal(pass), verifiedAt: new Date(), lastError: null };
  await db.userMailbox.upsert({ where: { userId }, update: data, create: { userId, ...data } });
  return { ok: true as const };
}

export const myMailbox = (userId: string) => db.userMailbox.findUnique({ where: { userId }, select: { email: true, verifiedAt: true, lastError: true } });

/**
 * Sends from the person's own mailbox to each address (one email each, so one bad address doesn't stop the rest).
 * Follows the same rules as all AMS email: test site redirects to the tester, testing mode only reaches Super Admins.
 */
export async function sendAsUser(userId: string, to: string[], subject: string, body: string) {
  const box = await db.userMailbox.findUnique({ where: { userId } });
  const pass = open(box?.passSealed ?? null);
  if (!box || !pass) return { sent: 0, error: "Connect your email first." };
  const { isTestSite, testMailTo } = await import("./test-site");
  const [mode, admins] = await Promise.all([emailMode(), adminAddresses()]);
  const t = transport(box.host, box.port, box.email, pass);
  let sent = 0; let lastError: string | null = null;
  for (const raw of [...new Set(to.map((x) => x.trim().toLowerCase()).filter(Boolean))]) {
    let rcpt = raw, subj = subject, status = "sent", error: string | null = null;
    if (isTestSite()) { const tester = testMailTo(); if (!tester) { status = "held"; error = "Test site: emails are held"; } else { subj = `[TEST for ${raw}] ${subject}`; rcpt = tester; } }
    else if (mode === "off" || (mode === "admins" && !admins.includes(raw))) { status = "held"; error = mode === "off" ? "Held: email sending is off (Settings → Integrations)" : "Held: testing mode, only Super Admins get email (Settings → Integrations)"; }
    if (status === "sent") {
      try { await t.sendMail({ from: box.email, to: rcpt, subject: subj, text: body, html: brandedEmail(subj, body) }); sent++; }
      catch (e) { status = "failed"; error = lastError = e instanceof Error ? e.message.slice(0, 500) : "Unknown error"; }
    }
    await db.emailLog.create({ data: { to: raw, subject: subj, body, status, error, userId } }).catch(() => {});
  }
  await db.userMailbox.update({ where: { userId }, data: { lastError } }).catch(() => {});
  t.close();
  return { sent, error: lastError };
}

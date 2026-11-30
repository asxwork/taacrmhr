// Demo data for the tutorial videos: fills the newer screens (daily report, lead history, commissions, interviews,
// payables calendar, announcements to confirm, password vault, celebrations, quiz progress…) so nothing a tutorial
// talks about is empty. LOCAL DEMO DATABASE ONLY — refuses to run against MySQL (the live site).
//   DATABASE_URL=file:./dev.db SIP_SECRET_KEY=… npx tsx scripts/demo-tutorial-data.ts
import { PrismaClient } from "@prisma/client";
import { seal, vaultReady } from "../src/lib/vault";

if ((process.env.DATABASE_URL ?? "").startsWith("mysql")) { console.error("Refusing: this is for the local demo database only."); process.exit(1); }
const db = new PrismaClient();
const DAY = 86_400_000, now = Date.now();
const at = (daysAgo: number, hour: number, min = 0) => { const d = new Date(now - daysAgo * DAY); d.setHours(hour, min, 0, 0); return d; };
const pick = <T,>(a: T[], i: number) => a[i % a.length]!;

async function main() {
  const users = await db.user.findMany({ where: { active: true }, select: { id: true, name: true, isSuperAdmin: true } });
  const admin = users.find((u) => u.isSuperAdmin)!;
  const agents = users.filter((u) => !u.isSuperAdmin).slice(0, 4);
  const statuses = await db.leadStatus.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } });
  const newSt = statuses.find((s) => s.systemKey === "new") ?? statuses[0]!;
  const open = statuses.filter((s) => s.kind === "open" && s.id !== newSt.id);
  const sources = await db.leadSource.findMany({ where: { active: true } });

  // 1. Yesterday's leads with history: created → assigned (some via the Super Admin first) → stage changes.
  if (!(await db.lead.count({ where: { name: { startsWith: "Demo Yday" } } }))) {
    const names = ["Ahmed Raza", "Sara Malik", "Bilal Khan", "Hina Shah", "Omar Farooq", "Ayesha Siddiqui", "Usman Ali", "Mariam Iqbal", "Faisal Ahmed", "Zara Hussain", "Kamran Butt", "Nida Aslam"];
    for (let i = 0; i < names.length; i++) {
      const owner = pick(agents, i), createdAt = at(1, 9 + (i % 9), (i * 7) % 60);
      const moved = i % 3 !== 0; // every third one is still untouched in New Request
      const lead = await db.lead.create({ data: { name: `Demo Yday ${names[i]}`, phone: `0300${String(5550000 + i)}`, phoneKey: `0300${String(5550000 + i)}`, sourceId: pick(sources, i)?.id, ownerId: owner.id, statusId: moved ? pick(open, i).id : newSt.id, createdAt, assignedAt: createdAt, lastActivityAt: moved ? new Date(+createdAt + 2 * 3_600_000) : null } });
      const ev = [
        { kind: "created", toId: newSt.id, toName: newSt.name, at: createdAt },
        ...(i % 4 === 0 ? [{ kind: "assigned", toId: admin.id, toName: admin.name, at: new Date(+createdAt + 1000) }, { kind: "assigned", fromId: admin.id, fromName: admin.name, toId: owner.id, toName: owner.name, byId: admin.id, byName: admin.name, at: new Date(+createdAt + 20 * 60_000) }]
          : [{ kind: "assigned", toId: owner.id, toName: owner.name, at: new Date(+createdAt + 1000) }]),
        ...(moved ? [{ kind: "stage", fromId: newSt.id, fromName: newSt.name, toId: pick(open, i).id, toName: pick(open, i).name, byId: owner.id, byName: owner.name, at: new Date(+createdAt + 2 * 3_600_000) }] : []),
      ];
      await db.leadEvent.createMany({ data: ev.map((e) => ({ leadId: lead.id, ...e })) });
      if (moved) await db.activity.create({ data: { leadId: lead.id, type: "call", subject: "Called: interested, wants payment plan", doneAt: new Date(+createdAt + 2 * 3_600_000), ownerId: owner.id, createdById: owner.id } });
      if (i % 2 === 0) await db.activity.create({ data: { leadId: lead.id, type: "call", subject: "Follow-up call", dueAt: at(0, 11 + (i % 6)), ownerId: owner.id, createdById: owner.id } });
    }
  }
  // 2. Commission states on closed deals.
  const won = await db.deal.findMany({ where: { stage: { kind: "won" } }, take: 8 });
  for (const [i, d] of won.entries()) {
    if (d.commissionAmount) continue;
    await db.deal.update({ where: { id: d.id }, data: { commissionAmount: Math.round((d.value ?? 20_000_000) * 0.02), agentSharePct: 40, companySharePct: 60, projectName: d.projectName ?? "Emaar Oceans", unitNo: d.unitNo ?? `A-${1200 + i}`, closedAt: d.closedAt ?? at(10 + i, 13),
      ...(i % 3 === 1 ? { commissionReceivedAt: at(3, 12) } : i % 3 === 2 ? { commissionReceivedAt: at(6, 12), agentPaidAt: at(2, 15), agentPaidAmount: Math.round((d.value ?? 20_000_000) * 0.02 * 0.4) } : {}) } });
  }
  // 3. Interviews coming up, with places and links.
  const cands = await db.candidate.findMany({ where: { stage: { not: "hired" } }, take: 4 });
  for (const [i, c] of cands.entries()) {
    if (await db.interview.count({ where: { candidateId: c.id, at: { gte: new Date() } } })) continue;
    await db.interview.create({ data: { candidateId: c.id, at: at(-1 - (i % 3), 11 + i), durationMin: 30 + (i % 2) * 15, mode: i % 2 ? "video" : "onsite", location: i % 2 ? null : "Head office, 3rd floor meeting room", meetingLink: i % 2 ? "https://meet.google.com/abc-defg-hij" : null, interviewerId: admin.id, invitedAt: new Date() } });
  }
  // 4. Supplier bills due this month (bills calendar).
  if (!(await db.finPayable.count())) {
    const parties = [["Al-Habib Printers", "Brochures and flyers"], ["Pak Telecom", "Office internet"], ["Clean & Co", "Office cleaning"], ["Metro Furniture", "Two desks"]];
    for (const [i, [party, description]] of parties.entries()) await db.finPayable.create({ data: { party: party!, description: description!, amount: [45_000, 18_500, 12_000, 96_000][i]!, billDate: at(12 - i, 12), dueDate: at(-3 + i * 3, 12), status: i === 3 ? "paid" : "open" } });
  }
  // 5. An announcement everyone must confirm, partly read.
  if (!(await db.feedPost.count({ where: { requireAck: true } }))) {
    const post = await db.feedPost.create({ data: { kind: "announcement", authorId: admin.id, title: "New leave policy from 1 December", body: "Please read the updated leave policy in My Space → Policies and press Got it.", pinned: true, requireAck: true, createdAt: at(1, 10) } });
    for (const [i, u] of agents.entries()) await db.feedRead.create({ data: { postId: post.id, userId: u.id, ackedAt: i % 2 ? null : at(1, 11 + i) } });
  }
  // 6. Password vault: a few work logins with an access log.
  if (vaultReady() && !(await db.employeeCredential.count())) {
    const emps = await db.employee.findMany({ where: { userId: { not: null } }, take: 3 });
    for (const e of emps) {
      for (const [title, user] of [["Zameen agent login", "agent@taa.pk"], ["Company email", `${e.fullName.split(" ")[0]!.toLowerCase()}@taa.pk`], ["Office Wi-Fi", "TAA-Staff"]] as const) {
        const c = await db.employeeCredential.create({ data: { employeeId: e.id, title, username: user, secret: seal("Demo-Pass-123"), url: title === "Zameen agent login" ? "https://www.zameen.com" : null, createdById: admin.id } });
        await db.credentialLog.create({ data: { credentialId: c.id, employeeId: e.id, userId: admin.id, userName: admin.name, action: "added", title } });
      }
    }
  }
  // 7. Celebrations this week and kudos.
  const emps = await db.employee.findMany({ where: { status: { not: "left" } }, take: 3 });
  if (emps[1]) { const d = new Date(now + 2 * DAY); await db.employee.update({ where: { id: emps[1].id }, data: { dob: new Date(1994, d.getMonth(), d.getDate()) } }); }
  if (!(await db.feedPost.count({ where: { kind: "kudos", createdAt: { gte: at(25, 0) } } }))) for (const [i, e] of emps.entries()) await db.feedPost.create({ data: { kind: "kudos", authorId: admin.id, employeeId: e.id, title: ["deal_closer", "team_player", "client_hero"][i] ?? null, body: "Great work this month!", createdAt: at(i + 1, 12) } });
  // 8. Letters to sign.
  const signEmp = await db.employee.findFirst({ where: { userId: { not: null } } });
  if (signEmp && !(await db.employeeLetter.count({ where: { requireSign: true } }))) await db.employeeLetter.create({ data: { employeeId: signEmp.id, title: "Employment letter", body: "Dear colleague,\\n\\nThis letter confirms your employment with The Advisor Associates.\\n\\nHR", requireSign: true, issuedById: admin.id } });
  // 9. Price history and a share link on a few units.
  for (const [i, u] of (await db.unit.findMany({ where: { price: { not: null } }, take: 4 })).entries()) {
    if (await db.unitPrice.count({ where: { unitId: u.id } })) continue;
    await db.unitPrice.createMany({ data: [{ unitId: u.id, oldPrice: null, price: Math.round(u.price! * 1.1), changedAt: at(40, 12) }, { unitId: u.id, oldPrice: Math.round(u.price! * 1.1), price: u.price, changedAt: at(8 + i, 12) }] });
  }
  // 10. Tutorial quiz passes (progress page).
  const keys = ["leads-list", "dialer", "deals", "my-day", "commissions", "feed"];
  for (const [i, u] of users.slice(0, 4).entries()) for (const k of keys.slice(0, 5 - i)) await db.tutorialQuiz.upsert({ where: { userId_key: { userId: u.id, key: k } }, update: {}, create: { userId: u.id, key: k, score: 3, total: 3, passedAt: at(i + 1, 12) } });
  console.log("Demo data for the tutorials is in place.");
}
main().finally(() => db.$disconnect());

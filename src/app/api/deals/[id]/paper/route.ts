import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { can, scopeWhere } from "@/lib/permissions";
import { disabledFeatures } from "@/lib/features";

const pkr = (n: number | null | undefined) => (n == null ? "—" : `PKR ${Math.round(n).toLocaleString("en-PK")}`);
const dmy = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Karachi" }) : "—");

/**
 * Deal papers made from the deal: /api/deals/<id>/paper?kind=token (token receipt) or kind=booking (booking form).
 * A plain A4 PDF with the company name, client, property, amounts and signature lines, ready to print and sign.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !can(user, "crm.deals")) return new Response("Not found", { status: 404 });
  if ((await disabledFeatures()).has("crm-dealpapers")) return new Response("Switched off in Settings → Apps & features", { status: 403 });
  const { id } = await params;
  const kind = new URL(req.url).searchParams.get("kind") === "booking" ? "booking" : "token";
  const scope = await scopeWhere(user, "crm.deals");
  const deal = scope ? await db.deal.findFirst({ where: { id, ...scope }, include: { contact: true, owner: { select: { name: true } }, paymentPlan: { include: { items: { orderBy: { seq: "asc" } } } } } }) : null;
  if (!deal) return new Response("Not found", { status: 404 });
  const company = (await db.setting.findUnique({ where: { key: "company.name" } }))?.value || "The Advisor Associates";

  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const [font, bold] = await Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  const navy = rgb(0.06, 0.12, 0.25), grey = rgb(0.4, 0.42, 0.47), line = rgb(0.85, 0.86, 0.88);
  // Standard fonts only know Latin-1: anything else (Urdu, "–") becomes a safe stand-in.
  const safe = (t: string) => t.replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
  let y = 790;
  const text = (t: string, x: number, size = 10, f = font, color = rgb(0.1, 0.1, 0.12)) => page.drawText(safe(t), { x, y, size, font: f, color });

  page.drawRectangle({ x: 0, y: 812, width: 595, height: 30, color: navy });
  page.drawText(safe(company.toUpperCase()), { x: 40, y: 822, size: 12, font: bold, color: rgb(1, 1, 1) });
  y = 770;
  text(kind === "token" ? "TOKEN RECEIPT" : "BOOKING FORM", 40, 20, bold, navy);
  y -= 18;
  text(`Ref: ${deal.id.slice(-8).toUpperCase()}   ·   Date: ${dmy(kind === "token" ? deal.tokenDate ?? new Date() : new Date())}`.replace("·", "|"), 40, 9, font, grey);
  y -= 28;

  const section = (title: string, rows: [string, string | null | undefined][]) => {
    text(title, 40, 11, bold, navy); y -= 6;
    page.drawLine({ start: { x: 40, y }, end: { x: 555, y }, thickness: 0.7, color: line }); y -= 16;
    for (const [k, v] of rows) { text(k, 40, 10, font, grey); text(v || "—", 200, 10); y -= 17; }
    y -= 10;
  };
  section("Client", [["Name", deal.contact?.name ?? deal.title], ["Phone", deal.contact?.phone], ["CNIC", deal.contact?.cnic], ["Address", deal.contact?.address]]);
  section("Property", [["Project", deal.projectName], ["Developer", deal.developer], ["Unit no.", deal.unitNo], ["Community / area", deal.community], ["Deal", deal.title]]);
  if (kind === "token") {
    section("Payment received", [["Token amount", pkr(deal.tokenAmount)], ["Received on", dmy(deal.tokenDate)], ["Total price", pkr(deal.value)], ["Down payment due", deal.downPaymentAmount ? `${pkr(deal.downPaymentAmount)} by ${dmy(deal.downPaymentDue)}` : "—"]]);
    text("Received with thanks the token amount above against the property described, subject to the", 40, 9, font, grey); y -= 13;
    text("developer's / owner's terms. The token is adjusted in the total price.", 40, 9, font, grey); y -= 20;
  } else {
    section("Price & payment plan", [["Total price", pkr(deal.value)], ["Token paid", deal.tokenAmount ? `${pkr(deal.tokenAmount)} on ${dmy(deal.tokenDate)}` : "—"], ["Down payment", deal.downPaymentAmount ? `${pkr(deal.downPaymentAmount)} due ${dmy(deal.downPaymentDue)}` : deal.downPaymentPct != null ? `${deal.downPaymentPct}%` : "—"], ["Installments", deal.installmentPlan], ["On handover", deal.handoverPct != null ? `${deal.handoverPct}%` : "—"]]);
    const items = deal.paymentPlan?.items ?? [];
    if (items.length) {
      text("Schedule", 40, 11, bold, navy); y -= 16;
      for (const i of items.slice(0, 14)) { text(`${i.seq}. ${i.label}`, 50, 9); text(dmy(i.dueDate), 300, 9); text(pkr(i.amount), 420, 9); y -= 13; }
      if (items.length > 14) { text(`… and ${items.length - 14} more installments`, 50, 9, font, grey); y -= 13; }
      y -= 10;
    }
  }
  section("Handled by", [["Agent", deal.owner?.name]]);

  // Signatures at the bottom.
  y = Math.min(y, 140);
  for (const [x, label] of [[40, "Client signature"], [225, "Agent signature"], [410, `For ${company}`]] as const) {
    page.drawLine({ start: { x, y: y + 12 }, end: { x: x + 145, y: y + 12 }, thickness: 0.7, color: grey });
    page.drawText(safe(label), { x, y, size: 8, font, color: grey });
  }
  page.drawText(safe(`Made in AMS on ${dmy(new Date())}`), { x: 40, y: 30, size: 7, font, color: grey });

  const bytes = await pdf.save();
  const name = `${kind === "token" ? "Token receipt" : "Booking form"} - ${(deal.contact?.name ?? deal.title).replace(/[^\w\s-]/g, "")}.pdf`;
  return new Response(Buffer.from(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${name}"` } });
}

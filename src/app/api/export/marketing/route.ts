import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { CAMPAIGN_STATUS, campaignStats, channelName } from "@/lib/marketing";

const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : "");

/** Marketing as Excel: Campaigns (cost, leads, CPL, funnel, return) and Payments (each top-up with its split). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !can(user, "marketing", "view")) return new Response("Forbidden", { status: 403 });
  const [campaigns, platforms, tops] = await Promise.all([
    db.mktCampaign.findMany({ orderBy: { startDate: "desc" } }),
    db.mktPlatform.findMany(),
    db.mktTopUp.findMany({ orderBy: { date: "desc" } }),
  ]);
  const stats = await campaignStats(campaigns);
  const pName = new Map(platforms.map((p) => [p.id, p.name]));
  const wb = new ExcelJS.Workbook();
  const head = (ws: ExcelJS.Worksheet) => { ws.getRow(1).font = { bold: true }; ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } }; ws.views = [{ state: "frozen", ySplit: 1 }]; };

  const cs = wb.addWorksheet("Campaigns");
  cs.addRow(["Campaign", "Channel", "Ad account", "Status", "Start", "End", "Budget", "Spend", "Tax + charges", "Real cost", "Leads", "Cost per lead", "Contacted", "Junk", "Visits", "Deals", "Deal value", "Commission", "Return %"]);
  head(cs);
  for (const c of campaigns) {
    const s = stats.get(c.id)!;
    cs.addRow([c.name, channelName(c.channel), c.platformId ? pName.get(c.platformId) ?? "" : "", CAMPAIGN_STATUS.find(([k]) => k === c.status)?.[1] ?? c.status, d(c.startDate), d(c.endDate), c.budget ?? "",
      Math.round(s.spend), Math.round(s.overhead), Math.round(s.cost), s.leads, s.cpl == null ? "" : Math.round(s.cpl), s.contacted, s.junk, s.visits, s.deals, Math.round(s.value), Math.round(s.commission), s.roi == null ? "" : Math.round(s.roi * 100)]);
  }
  cs.columns = [{ width: 34 }, { width: 22 }, { width: 22 }, { width: 10 }, { width: 11 }, { width: 11 }, ...Array(13).fill({ width: 12 })];

  const ps = wb.addWorksheet("Payments");
  ps.addRow(["Date", "Ad account", "Paid", "Ad credit", "Tax", "Bank charges", "Invoice no.", "Reference", "Bank lines matched", "In Finance", "Notes"]);
  head(ps);
  for (const t of tops) ps.addRow([d(t.date), pName.get(t.platformId) ?? "", t.total, t.credit, t.tax, t.charges, t.invoiceNo ?? "", t.reference ?? "", t.bankLineIds ? (JSON.parse(t.bankLineIds) as string[]).length : 0, t.finEntryId ? "Yes" : "", t.notes ?? ""]);
  ps.columns = [{ width: 11 }, { width: 24 }, ...Array(4).fill({ width: 12 }), { width: 16 }, { width: 18 }, { width: 10 }, { width: 10 }, { width: 40 }];

  await audit(user.id, "export", "marketing", null, `Downloaded marketing report (${campaigns.length} campaigns, ${tops.length} payments)`);
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="marketing-${d(new Date())}.xlsx"`, "Cache-Control": "private, no-store" } });
}

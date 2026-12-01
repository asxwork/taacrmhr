import { redirect } from "next/navigation";

/** CRM reports were folded into Reports → CRM (daily, weekly & monthly, agent report…). Old links land on the daily report. */
export default function OldCrmReports() {
  redirect("/reports/daily");
}

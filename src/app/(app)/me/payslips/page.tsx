import { redirect } from "next/navigation";

/** Payslips are kept by HR (Dec 2026): employees ask for one in My Space → HR documents. */
export default function MyPayslipsPage() {
  redirect("/me/documents");
}

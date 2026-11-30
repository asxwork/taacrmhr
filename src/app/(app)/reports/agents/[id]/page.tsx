import { redirect } from "next/navigation";

/** Old link: one agent's detail now lives in the Agent report (Reports → Agent report). */
export default async function AgentDetailRedirect({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const q = new URLSearchParams({ id, ...Object.fromEntries(Object.entries(sp).filter(([, v]) => v) as [string, string][]) });
  redirect(`/reports/agent-report?${q}`);
}

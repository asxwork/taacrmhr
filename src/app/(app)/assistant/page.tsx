import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { assistantOn } from "@/lib/assistant/engine";
import { AssistantChat } from "@/components/assistant/assistant-chat";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "AMS Assistant" };

export default async function AssistantPage() {
  const user = await requireUser();
  const off = await disabledFeatures();
  if (off.has("app-ai")) redirect("/");
  return (
    <>
      <PageHeader title="Ask AMS" description="Homi answers about your leads, follow-ups, properties, deals, calls, attendance and leave, or how to do something in AMS. It only sees what you can see." />
      {!assistantOn() && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">The AI isn&apos;t set up on the server yet: the Super Admin adds the AI key (ANTHROPIC_API_KEY) in Hostinger. Until then questions get a notice.</p>}
      <AssistantChat canAct={!off.has("ai-agent-actions")} voice={!off.has("ai-voice")} name={user.name} history />
    </>
  );
}

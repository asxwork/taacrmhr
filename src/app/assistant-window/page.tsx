import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { disabledFeatures } from "@/lib/features";
import { AssistantWindow } from "@/components/assistant/assistant-window";

export const metadata = { title: "Ask AMS · Homi" };

/** Ask AMS in a window of its own (opened from Homi's pop-up): no menu, just Homi and the chat. */
export default async function AssistantWindowPage() {
  const user = await requireUser();
  const off = await disabledFeatures();
  if (off.has("app-ai")) redirect("/");
  return <AssistantWindow canAct={!off.has("ai-agent-actions")} voice={!off.has("ai-voice")} name={user.name} />;
}

import { touchMachine } from "@/lib/attendance-machine";
import { nextCommands } from "@/lib/machine-transfer";

// The machine polls for commands: queued user changes (Machines → Transfer) go out here, else "OK".
export async function GET(req: Request) {
  const m = await touchMachine(req);
  const cmds = m?.status === "approved" ? await nextCommands(m.id).catch(() => "") : "";
  return new Response(cmds || "OK", { headers: { "Content-Type": "text/plain" } });
}

import { touchMachine } from "@/lib/attendance-machine";
import { ackCommands } from "@/lib/machine-transfer";

// The machine's answers to the commands it picked up from /iclock/getrequest.
export async function POST(req: Request) {
  const m = await touchMachine(req);
  if (m) await ackCommands(m.id, (await req.text()).slice(0, 200_000)).catch(() => null);
  return new Response("OK", { headers: { "Content-Type": "text/plain" } });
}

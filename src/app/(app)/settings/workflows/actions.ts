"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { WF_TRIGGERS, type WfConfig } from "@/lib/workflows";
import { str, type FormState } from "@/lib/utils";

const money = (v: string) => {
  const t = v.replace(/[,\s]/g, "").toLowerCase();
  const m = t.match(/^(\d+(?:\.\d+)?)(crore|cr|lakh|lac|k)?$/);
  if (!m) return 0;
  const n = Number(m[1]);
  return Math.round(m[2]?.startsWith("c") ? n * 1e7 : m[2]?.startsWith("la") ? n * 1e5 : m[2] === "k" ? n * 1e3 : n);
};
const sa = async () => { const u = await requireUser(); return u.isSuperAdmin ? u : null; };

export async function saveWorkflow(_: FormState, fd: FormData): Promise<FormState> {
  const user = await sa();
  if (!user) return { error: "Super Admins only." };
  const name = str(fd, "name").slice(0, 120);
  const trigger = str(fd, "trigger");
  if (name.length < 2) return { error: "Give the workflow a name." };
  if (!WF_TRIGGERS.some((t) => t.key === trigger)) return { error: "Choose when it runs." };
  const all = (k: string) => fd.getAll(k).map(String).filter(Boolean).slice(0, 50);
  const cfg: WfConfig = {
    conditions: {
      minAmount: money(str(fd, "minAmount")), branchId: str(fd, "branchId"), words: str(fd, "words").slice(0, 300), types: all("types"),
      decision: (["approved", "rejected"].includes(str(fd, "decision")) ? str(fd, "decision") : "") as WfConfig["conditions"]["decision"],
      days: Math.max(0, Math.min(365, Math.round(Number(str(fd, "days")) || 0))), times: Math.max(1, Math.min(31, Math.round(Number(str(fd, "times")) || 3))),
    },
    actions: {
      notify: all("notify").filter((v): v is WfConfig["actions"]["notify"][number] => ["owner", "manager", "superadmins", "boss"].includes(v)),
      userIds: all("userIds"), roleIds: all("roleIds"), email: fd.get("email") === "on",
      title: str(fd, "title").slice(0, 160), body: str(fd, "body").slice(0, 1500), task: str(fd, "task").slice(0, 180),
      taskHours: Math.max(0, Math.min(720, Math.round(Number(str(fd, "taskHours")) || 0))), note: str(fd, "note").slice(0, 1000),
    },
  };
  const a = cfg.actions;
  if (!a.notify.length && !a.userIds.length && !a.roleIds.length && !a.task && !a.note) return { error: "Choose at least one thing to do (tell someone, add a task or a note)." };
  const id = str(fd, "id");
  const data = { name, trigger, config: JSON.stringify(cfg), active: fd.get("active") === "on" };
  const wf = id ? await db.workflow.update({ where: { id }, data }) : await db.workflow.create({ data });
  await audit(user.id, id ? "update" : "create", "workflow", wf.id, `${id ? "Changed" : "Added"} workflow ${name}`);
  revalidatePath("/settings/workflows");
  redirect("/settings/workflows");
}

export async function toggleWorkflow(fd: FormData) {
  const user = await sa();
  if (!user) return;
  const wf = await db.workflow.findUnique({ where: { id: str(fd, "id") } });
  if (!wf) return;
  await db.workflow.update({ where: { id: wf.id }, data: { active: !wf.active } });
  await audit(user.id, "update", "workflow", wf.id, `${wf.active ? "Paused" : "Turned on"} workflow ${wf.name}`);
  revalidatePath("/settings/workflows");
}

export async function deleteWorkflow(fd: FormData) {
  const user = await sa();
  if (!user) return;
  const wf = await db.workflow.findUnique({ where: { id: str(fd, "id") } });
  if (!wf) return;
  await db.workflowRun.deleteMany({ where: { workflowId: wf.id } });
  await db.workflow.delete({ where: { id: wf.id } });
  await audit(user.id, "delete", "workflow", wf.id, `Deleted workflow ${wf.name}`);
  revalidatePath("/settings/workflows");
}

// Lead changes shared by the page actions (leads/actions.ts) and the in-place list (leads/list-actions.ts).
// Callers check the module permission; these check the record scope.
import { leadChangeWhere } from "./lead-lock";
import { db } from "./db";
import { can } from "./permissions";
import { assignableUsers, logSystem } from "./crm";
import { leadWhere, type LeadFilters } from "./lead-filters";
import { manualHoldError } from "./lead-hold";
import { audit } from "./audit";
import { notify } from "./notify";
import { str, type FormState } from "./utils";
import type { SessionUser } from "./auth";

export async function editableLead(user: SessionUser, id: string) {
  const scope = await leadChangeWhere(user, "edit");
  return scope ? db.lead.findFirst({ where: { id, ...scope }, include: { status: true } }) : null;
}

/** Moves a lead to a stage. `note` is required for On Hold (the reason goes on the lead's timeline). */
export async function applyLeadStatus(user: SessionUser, id: string, statusId: string, note?: string, closeReason?: string) {
  const lead = await editableLead(user, id);
  if (!lead) return { error: "You can't change this lead." };
  const status = await db.leadStatus.findUnique({ where: { id: statusId } });
  if (!status) return { error: "Unknown status." };
  if (status.kind === "converted") return { error: "Use “Convert” on the lead to create a deal." };
  if (lead.statusId === statusId) return {};
  // Moving backwards in the pipeline, or reopening a closed lead, is its own permission.
  // On Hold sits beside the sequence: leaving it (or going into it) is not moving back.
  const side = lead.status.systemKey === "hold" || status.systemKey === "hold";
  const back = !side && (lead.status.kind !== "open" || status.sortOrder < lead.status.sortOrder);
  if (back && !can(user, "crm.leads", "reopen")) return { error: "Your role can't move leads back or reopen them." };
  const holdError = await manualHoldError(statusId);
  if (holdError) return { error: holdError };
  const reason = (note ?? "").trim().slice(0, 1000);
  if (status.systemKey === "hold" && !reason) return { error: `Write why “${lead.name}” is going ${status.name} (remarks are required).` };
  // Closed without a deal: keep why (for Reports → Lost reasons). Reopened: the old reason is cleared.
  const why = (closeReason ?? "").trim().slice(0, 120);
  await db.lead.update({ where: { id }, data: { statusId, ...(status.kind === "junk" ? (why ? { closeReason: why } : {}) : { closeReason: null }) } });
  await logSystem({ leadId: id }, `Status: ${lead.status.name} → ${status.name}${status.kind === "junk" && why ? ` · reason: ${why}` : ""}`, user.id);
  if (reason) await db.activity.create({ data: { type: "note", subject: `${status.name}: ${reason}`, body: reason, doneAt: new Date(), leadId: id, createdById: user.id, ownerId: user.id } });
  await (await import("./lead-rules")).leadEvent("stage", id);
  return {};
}

/** Selected ids, or with "For all" ticked every lead matching the posted filter (up to 5,000). */
async function bulkIds(user: SessionUser, fd: FormData) {
  if (fd.get("forAll") !== "on") return fd.getAll("ids").map(String);
  const filters = Object.fromEntries(new URLSearchParams(str(fd, "query"))) as LeadFilters;
  const statuses = await db.leadStatus.findMany({ where: { active: true }, select: { id: true, kind: true } });
  const rows = await db.lead.findMany({ where: await leadWhere(user, filters, statuses), select: { id: true }, take: 5000 });
  return rows.map((r) => r.id);
}

export async function runBulkLeads(user: SessionUser, fd: FormData): Promise<FormState> {
  if (!can(user, "crm.leads", "bulk")) return { error: "Your role can't use bulk actions (Roles & Permissions → Leads → Bulk actions)." };
  const ids = await bulkIds(user, fd);
  const op = str(fd, "op");
  if (!ids.length) return { error: "Select at least one lead." };

  if (op === "delete") {
    const scope = await leadChangeWhere(user, "delete");
    if (!scope) return { error: "You can't delete leads." };
    const allowed = (await db.lead.findMany({ where: { id: { in: ids }, ...scope }, select: { id: true } })).map((l) => l.id);
    const count = await (await import("./lead-trash")).trashLeads(allowed, user);
    await audit(user.id, "delete", "lead", null, `Moved ${count} lead(s) to the Trash`);
    return { ok: true, message: `Moved ${count} lead(s) to the Trash (restore within 30 days from Leads → Trash).` };
  }

  const scope = await leadChangeWhere(user, "edit");
  const leads = scope ? await db.lead.findMany({ where: { id: { in: ids }, ...scope }, select: { id: true, ownerId: true, branchId: true } }) : [];

  if (op === "assign") {
    const target = (await assignableUsers(user, "crm.leads")).find((u) => u.id === str(fd, "ownerId"));
    if (!target) return { error: "Choose someone you can assign to." };
    for (const l of leads) {
      await db.lead.update({ where: { id: l.id }, data: { ownerId: target.id, branchId: target.branchId } });
      await logSystem({ leadId: l.id }, `Assigned to ${target.name}`, user.id);
    }
    if (target.id !== user.id && leads.length) await notify(target.id, `${leads.length} lead(s) assigned to you`, { body: `By ${user.name}`, link: "/crm/leads", email: true });
    return { ok: true, message: `Assigned ${leads.length} lead(s) to ${target.name}.` };
  }

  if (op === "automation") {
    const { runAutomation } = await import("@/lib/automations");
    if (fd.get("confirmRun") !== "on") return { error: "Tick the box to confirm what this automation will do." };
    const res = await runAutomation(user, str(fd, "automationId"), ids, fd.getAll("agentIds").map(String));
    if ("error" in res) return { error: res.error };
    return { ok: true, message: `Done on ${res.count} lead(s)${res.agents.length ? ` — ${res.agents.join(", ")}` : ""}.` };
  }

  if (op === "task") {
    const subject = str(fd, "subject") || "Call the client";
    const dueAt = new Date(str(fd, "dueAt"));
    if (Number.isNaN(dueAt.getTime())) return { error: "Choose when the task is due." };
    for (const l of leads) {
      await db.activity.create({ data: { leadId: l.id, type: "task", subject, dueAt, ownerId: l.ownerId ?? user.id, createdById: user.id, branchId: l.branchId } });
      await db.lead.update({ where: { id: l.id }, data: { lastActivityAt: new Date() } });
    }
    await audit(user.id, "create", "activity", null, `Added task “${subject}” to ${leads.length} lead(s)`);
    return { ok: true, message: `Added “${subject}” to ${leads.length} lead(s).` };
  }

  if (op === "status") {
    let changed = 0;
    for (const l of leads) if (!(await applyLeadStatus(user, l.id, str(fd, "statusId"), str(fd, "note"))).error) changed++;
    return { ok: true, message: `Updated ${changed} lead(s).` };
  }
  if (op === "fields") {
    // Bulk editor: set one field on every selected lead (or clear it). Source info can be replaced or added to.
    const field = str(fd, "field");
    const raw = str(fd, "value");
    const clear = fd.get("clear") === "on";
    const { parseAmount, INTERESTS, PROPERTY_TYPES } = await import("./crm-shared");
    let data: Record<string, unknown> | null = null;
    let label = "";
    let shown = raw;
    switch (field) {
      case "sourceId": {
        const src = clear ? null : await db.leadSource.findUnique({ where: { id: raw }, select: { id: true, name: true } });
        if (!clear && !src) return { error: "Choose a source." };
        data = { sourceId: src?.id ?? null }; label = "Source"; shown = src?.name ?? "—"; break;
      }
      case "projectId": {
        const pr = clear ? null : await db.project.findUnique({ where: { id: raw }, select: { id: true, name: true } });
        if (!clear && !pr) return { error: "Choose a project." };
        data = { projectId: pr?.id ?? null, ...(pr && { projectName: pr.name }) }; label = "Project"; shown = pr?.name ?? "—"; break;
      }
      case "branchId": {
        const br = clear ? null : await db.branch.findUnique({ where: { id: raw }, select: { id: true, name: true } });
        if (!clear && !br) return { error: "Choose a branch." };
        data = { branchId: br?.id ?? null }; label = "Branch"; shown = br?.name ?? "—"; break;
      }
      case "interest":
        if (!clear && !INTERESTS.some((i) => i.value === raw)) return { error: "Choose buy, rent, invest or sell." };
        data = { interest: clear ? null : raw }; label = "Interest"; break;
      case "propertyType":
        if (!clear && !(PROPERTY_TYPES as readonly string[]).includes(raw)) return { error: "Choose a property type." };
        data = { propertyType: clear ? null : raw }; label = "Property type"; break;
      case "location": case "campaign": case "csrAgent":
        if (!clear && !raw) return { error: "Type the new value (or tick Clear)." };
        data = { [field]: clear ? null : raw.slice(0, 190) }; label = { location: "Area", campaign: "Campaign", csrAgent: "CSR agent" }[field]!; break;
      case "budget": {
        const a = parseAmount(str(fd, "bmin")), b = parseAmount(str(fd, "bmax"));
        if (!clear && !a && !b) return { error: "Enter a budget, e.g. 50 lac or 2 cr." };
        data = clear ? { budgetMin: null, budgetMax: null } : { budgetMin: a ?? b, budgetMax: b ?? a }; label = "Budget"; shown = clear ? "—" : `${str(fd, "bmin") || str(fd, "bmax")}${str(fd, "bmax") && str(fd, "bmin") ? ` – ${str(fd, "bmax")}` : ""}`; break;
      }
      case "isBroker":
        data = { isBroker: raw === "yes" }; label = "Broker"; shown = raw === "yes" ? "yes" : "no"; break;
      case "sourceInfo": {
        if (!clear && !raw) return { error: "Type the source info (or tick Clear)." };
        label = "Source info";
        if (!clear && str(fd, "mode") === "append") {
          // Added on a new line under what's there, lead by lead.
          const rows = await db.lead.findMany({ where: { id: { in: leads.map((l) => l.id) } }, select: { id: true, sourceInfo: true } });
          for (const r of rows) await db.lead.update({ where: { id: r.id }, data: { sourceInfo: r.sourceInfo ? `${r.sourceInfo}\n${raw}`.slice(0, 5000) : raw.slice(0, 5000) } });
          for (const l of leads) await logSystem({ leadId: l.id }, `Source info added: ${raw.slice(0, 120)}`, user.id);
          await audit(user.id, "update", "lead", null, `Bulk edit: added to source info on ${leads.length} lead(s): ${raw.slice(0, 200)}`);
          return { ok: true, message: `Added to the source info of ${leads.length} lead(s).` };
        }
        data = { sourceInfo: clear ? null : raw.slice(0, 5000) }; break;
      }
      default: return { error: "Choose the field to change." };
    }
    const ids2 = leads.map((l) => l.id);
    for (let i = 0; i < ids2.length; i += 500) await db.lead.updateMany({ where: { id: { in: ids2.slice(i, i + 500) } }, data });
    const what = clear ? `${label} cleared` : `${label} set to ${shown.slice(0, 120)}`;
    for (const id of ids2) await logSystem({ leadId: id }, `${what} (bulk edit)`, user.id);
    await audit(user.id, "update", "lead", null, `Bulk edit: ${what} on ${ids2.length} lead(s)`);
    const skipped = ids.length - ids2.length;
    return { ok: true, message: `${what} on ${ids2.length} lead(s)${skipped ? ` · ${skipped} skipped (not yours to edit)` : ""}.` };
  }
  return { error: "Choose an action." };
}

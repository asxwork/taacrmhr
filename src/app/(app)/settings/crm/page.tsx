import { holdDays } from "@/lib/unit-holds";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/permissions";
import { COLOR_NAMES, color } from "@/lib/crm-shared";
import { cn } from "@/lib/utils";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Card, LinkButton, PageHeader } from "@/components/ui";
import { ChevronDown, ChevronUp, LayoutTemplate } from "lucide-react";
import { holdConfig } from "@/lib/lead-hold";
import { HOLD_PAUSED } from "@/lib/lead-hold-core";
import { dealTypes } from "@/lib/deal-types";
import { stagePlan } from "@/lib/lead-stage-plan";
import { applyLeadStagePlan, deleteStage, moveLeadStatus, saveDealTypes, applyBitrixStageColors, saveHoldRules, saveLeadSource, saveLeadStatus, savePipeline, saveStage, saveUnitHoldDays } from "./actions";

export const metadata = { title: "CRM Settings" };

function ColorSelect({ value }: { value?: string }) {
  return (
    <select name="color" defaultValue={value ?? "slate"} className="input w-24" aria-label="Colour">
      {COLOR_NAMES.map((c) => (
        <option key={c} value={c}>{c}</option>
      ))}
    </select>
  );
}

const Dot = ({ c }: { c: string }) => <span className={cn("size-2.5 shrink-0 rounded-full", color(c).dot)} />;
function UnitStatusSelect({ value, disabled }: { value?: string | null; disabled?: boolean }) {
  return (
    <select name="unitStatus" defaultValue={value ?? ""} disabled={disabled} className="input w-36" aria-label="Sets unit to" title="Linked units are set to this status when a deal enters the stage">
      <option value="">Unit: no change</option>
      <option value="hold">Unit → On hold</option>
      <option value="booked">Unit → Booked</option>
      <option value="sold">Unit → Sold</option>
      <option value="rented">Unit → Rented</option>
    </select>
  );
}

const Order = ({ value }: { value: number }) => <input name="sortOrder" type="number" defaultValue={value} className="input w-16" aria-label="Order" title="Order" />;

export default async function CrmSettingsPage() {
  const user = await requirePermission("settings.company");
  const editable = can(user, "settings.company", "edit");
  const [statuses, pipelines, sources, hold, people, unitHoldDays, types] = await Promise.all([
    db.leadStatus.findMany({ include: { _count: { select: { leads: true } } }, orderBy: { sortOrder: "asc" } }),
    db.pipeline.findMany({ include: { stages: { include: { _count: { select: { deals: true } } }, orderBy: { sortOrder: "asc" } } }, orderBy: { sortOrder: "asc" } }),
    db.leadSource.findMany({ include: { _count: { select: { leads: true } } }, orderBy: { sortOrder: "asc" } }),
    holdConfig(db),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    holdDays(),
    dealTypes(),
  ]);
  const plan = user.isSuperAdmin ? await stagePlan() : null;
  const newStage = statuses.find((s) => s.systemKey === "new");
  const holdStage = statuses.find((s) => s.systemKey === "onhold");

  return (
    <>
      <PageHeader title="CRM Settings" description="Lead statuses, deal pipelines and lead sources. Lower order numbers come first. “Unit →” sets linked property units when a deal enters that stage; Lost always releases them."  actions={<><LinkButton href="/settings/crm/sales-team" variant="secondary">Sales team in reports</LinkButton>{user.isSuperAdmin && <LinkButton href="/crm/settings/layouts" variant="secondary"><LayoutTemplate className="size-4" /> CRM layouts</LinkButton>}</>} />
      <fieldset disabled={!editable} className="min-w-0 space-y-10">
        <Section title="Lead statuses" hint="One sequence, top to bottom: leads show their stages in this order (1, 2, 3…) everywhere. Use the arrows to change it. Open = active work. Converted = set automatically on convert. Junk = closed without a deal.">
          {plan && !plan.applied && (
            <Card className="mb-4 overflow-hidden border-gold-400/60">
              <div className="border-b border-line bg-gold-400/10 px-4 py-3">
                <p className="font-medium">Suggested stage order</p>
                <p className="text-xs text-muted">One sequence from a new lead to a closed one. Similar stages are merged (their leads move, nothing is deleted), Broker is added, On Hold is open to everyone with remarks, and the 24-hour rule and automations use their own “Not Contacted” stage.</p>
              </div>
              <ol className="divide-y divide-line text-sm">
                {plan.rows.map((r, i) => (
                  <li key={r.name} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2", r.kind !== "open" && i > 0 && plan.rows[i - 1]!.kind === "open" && "border-t-2 border-t-line")}>
                    <span className="w-6 text-right font-semibold tabular-nums text-muted">{i + 1}</span>
                    <span className="w-36 font-medium">{r.name}</span>
                    <span className="min-w-0 flex-1 text-xs text-muted">{r.why}</span>
                    <span className="text-xs">
                      {r.isNew ? <Badge tone="green">New stage</Badge> : r.existing.map((e, j) => (
                        <span key={e.id} className="ml-1 inline-flex items-center gap-1">{j > 0 && <span className="text-muted">+</span>}<Badge tone={j ? "amber" : "neutral"}>{e.name === r.name ? "" : `${e.name} · `}{e.leads} leads</Badge></span>
                      ))}
                    </span>
                  </li>
                ))}
                {plan.extras.length > 0 && <li className="px-4 py-2 text-xs text-muted">Kept as they are: {plan.extras.map((e) => `${e.name} (${e.leads})`).join(", ")}.</li>}
              </ol>
              <ActionForm action={applyLeadStagePlan} className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
                <SubmitButton pendingText="Applying…">Apply this order</SubmitButton>
                <span className="text-xs text-muted">{plan.moves ? `${plan.moves} lead(s) move to their merged stage. ` : ""}Saved automations and filters are updated to match.</span>
              </ActionForm>
            </Card>
          )}
          <ActionForm action={applyBitrixStageColors} className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-line bg-canvas/50 px-3 py-2 text-sm">
            <span className="flex gap-1" aria-hidden>{["yellow", "green", "sky", "blue", "pink", "cyan", "orange", "teal", "red", "lime"].map((c) => <span key={c} className={`size-3 rounded-full ${color(c).dot}`} />)}</span>
            <span className="flex-1">Bitrix colours: New Request yellow, In Progress green, Appointment light blue, Not Answered blue, Not Valid pink, Follow-up cyan, On-hold orange, Finalizing teal, Not Interested red, Complete lead lime.</span>
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="order" className="accent-navy-900" /> Also Bitrix&apos;s order</label>
            <SubmitButton variant="secondary" className="h-8 px-3 text-xs">Use Bitrix colours</SubmitButton>
          </ActionForm>
          <Card className="divide-y divide-line">
            {statuses.map((s, i) => (
              <div key={s.id} className="flex items-center gap-1 pl-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-navy-900/10 text-[11px] font-semibold tabular-nums" title="Position in the sequence">{i + 1}</span>
              {editable && (
                <span className="flex shrink-0 flex-col">
                  <form action={moveLeadStatus}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="dir" value="up" />
                    <button disabled={i === 0} aria-label={`Move ${s.name} up`} title="Move up" className="rounded p-0.5 text-muted hover:bg-canvas hover:text-ink disabled:opacity-30"><ChevronUp className="size-3.5" /></button></form>
                  <form action={moveLeadStatus}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="dir" value="down" />
                    <button disabled={i === statuses.length - 1} aria-label={`Move ${s.name} down`} title="Move down" className="rounded p-0.5 text-muted hover:bg-canvas hover:text-ink disabled:opacity-30"><ChevronDown className="size-3.5" /></button></form>
                </span>
              )}
              <ActionForm action={saveLeadStatus} className="flex min-w-0 flex-1 flex-wrap items-center gap-2 p-3">
                <input type="hidden" name="id" value={s.id} />
                <Dot c={s.color} />
                <input name="name" defaultValue={s.name} required className="input w-44" aria-label="Name" />
                <ColorSelect value={s.color} />
                <select name="kind" defaultValue={s.kind} className="input w-32" aria-label="Kind">
                  <option value="open">Open</option>
                  <option value="converted">Converted</option>
                  <option value="junk">Junk</option>
                </select>
                <label className="flex items-center gap-1.5 px-1 text-sm text-muted">
                  <input type="checkbox" name="active" defaultChecked={s.active} className="accent-navy-900" /> Active
                </label>
                <span className="flex-1" />
                {s.systemKey && <Badge tone="gold">{s.systemKey === "onhold" ? "Set by automations only" : s.systemKey === "hold" ? "Asks for remarks" : "System: start stage"}</Badge>}
                <Badge>{s._count.leads} leads</Badge>
                <SubmitButton variant="secondary">Save</SubmitButton>
              </ActionForm>
              </div>
            ))}
            <ActionForm action={saveLeadStatus} className="flex flex-wrap items-center gap-2 bg-canvas/50 p-3">
              <input name="name" required placeholder="New status" className="input w-44" />
              <ColorSelect />
              <select name="kind" className="input w-32" defaultValue="open">
                <option value="open">Open</option>
                <option value="junk">Junk</option>
              </select>
              <span className="text-xs text-muted">Added at the end — use the arrows to place it.</span>
              <SubmitButton>Add status</SubmitButton>
            </ActionForm>
          </Card>
        </Section>

        <Section title="Unit holds" hint="A unit put “On hold” by hand goes back to Available after this many days, and its agent is told. Units held by a deal stage aren't affected.">
          <Card className="p-4">
            <ActionForm action={saveUnitHoldDays} className="flex flex-wrap items-center gap-2 text-sm">
              Release manual holds after
              <input name="days" type="number" min={0} max={365} defaultValue={unitHoldDays} className="input w-20" aria-label="Days" />
              days <span className="text-muted">(0 = never)</span>
              <SubmitButton variant="secondary">Save</SubmitButton>
            </ActionForm>
          </Card>
        </Section>

        <Section title="On-hold rules" hint="Keeps new leads moving. Only the system moves leads to On-hold; nobody can pick it by hand.">
          <Card className="p-4">
            {HOLD_PAUSED && <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="note"><b>Paused for now.</b> No lead is moved to On-hold or handed to someone else, whatever is set below. Your settings are kept for when it&apos;s switched back on.</p>}
            <ActionForm action={saveHoldRules} className="space-y-4">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="enabled" defaultChecked={hold.enabled} disabled={HOLD_PAUSED} className="accent-navy-900" /> On
              </label>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                A lead still in <b className="font-medium">{newStage?.name ?? "New Request"}</b>
                <input name="toHoldHours" type="number" min={1} max={720} defaultValue={hold.toHoldHours} className="input w-20" aria-label="Hours until On-hold" />
                hours after it was assigned moves to <b className="font-medium">{holdStage?.name ?? "On-hold"}</b>.
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                After
                <input name="reassignHours" type="number" min={1} max={720} defaultValue={hold.reassignHours} className="input w-20" aria-label="Hours on hold until reassignment" />
                hours on hold, the responsible person becomes
                <select name="holdingUserId" defaultValue={hold.holdingUserId ?? ""} className="input w-48" aria-label="Held leads go to">
                  <option value="">— nobody (stay with agent) —</option>
                  {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
                and every Super Admin is asked who should get it, with recommended agents (same area, project and branch, lighter workload).
              </div>
              <p className="text-xs text-muted">Giving a held lead to an agent puts it back in {newStage?.name ?? "New Request"} and restarts the clock. Checks run every few minutes while the app is in use, and on the hourly cron link.</p>
              <SubmitButton>Save rules</SubmitButton>
            </ActionForm>
          </Card>
        </Section>

        <Section title="Deal pipelines" hint="Each pipeline has its own stages. Won and Lost close the deal.">
          <div className="space-y-4">
            {pipelines.map((p) => (
              <Card key={p.id} className="overflow-hidden">
                <ActionForm action={savePipeline} className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas/50 p-3">
                  <input type="hidden" name="id" value={p.id} />
                  <input name="name" defaultValue={p.name} required className="input w-48 font-medium" aria-label="Pipeline name" />
                  <Order value={p.sortOrder} />
                  <label className="flex items-center gap-1.5 px-1 text-sm text-muted">
                    <input type="checkbox" name="isDefault" defaultChecked={p.isDefault} className="accent-navy-900" /> Default
                  </label>
                  <span className="flex-1" />
                  <SubmitButton variant="secondary">Save</SubmitButton>
                </ActionForm>
                <div className="divide-y divide-line">
                  {p.stages.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center gap-2 p-3">
                      <ActionForm action={saveStage} className="flex flex-1 flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={s.id} />
                        <Dot c={s.color} />
                        <input name="name" defaultValue={s.name} required className="input w-44" aria-label="Stage name" />
                        <ColorSelect value={s.color} />
                        <input name="probability" type="number" min={0} max={100} defaultValue={s.probability} className="input w-20" aria-label="Probability %" title="Probability %" />
                        <Order value={s.sortOrder} />
                        <UnitStatusSelect value={s.unitStatus} disabled={s.kind === "lost"} />
                        {s.kind !== "open" && <Badge tone={s.kind === "won" ? "green" : "red"}>{s.kind}</Badge>}
                        <span className="flex-1" />
                        <Badge>{s._count.deals} deals</Badge>
                        <SubmitButton variant="secondary">Save</SubmitButton>
                      </ActionForm>
                      {s.kind === "open" && (
                        <ActionForm action={deleteStage}>
                          <input type="hidden" name="id" value={s.id} />
                          <SubmitButton variant="danger">Remove</SubmitButton>
                        </ActionForm>
                      )}
                    </div>
                  ))}
                  <ActionForm action={saveStage} className="flex flex-wrap items-center gap-2 bg-canvas/30 p-3">
                    <input type="hidden" name="pipelineId" value={p.id} />
                    <input name="name" required placeholder="New stage" className="input w-44" />
                    <ColorSelect />
                    <input name="probability" type="number" min={0} max={100} placeholder="%" className="input w-20" />
                    <Order value={(p.stages.filter((s) => s.kind === "open").at(-1)?.sortOrder ?? 0) + 1} />
                    <SubmitButton>Add stage</SubmitButton>
                  </ActionForm>
                </div>
              </Card>
            ))}
            <Card>
              <ActionForm action={savePipeline} className="flex flex-wrap items-center gap-2 p-3">
                <input name="name" required placeholder="New pipeline, e.g. Investments" className="input w-64" />
                <Order value={(pipelines.at(-1)?.sortOrder ?? 0) + 1} />
                <SubmitButton>Add pipeline</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        </Section>

        <Section title="Deal & inventory types" hint="The Type on every deal and inventory unit (Off-plan, Sale, Rental…). One per line, in the order they should show. Removing one keeps it on records that already have it.">
          <Card className="p-4">
            <ActionForm action={saveDealTypes} className="space-y-3">
              <textarea name="types" rows={Math.max(4, types.length + 1)} defaultValue={types.join("\n")} className="input font-mono text-sm" aria-label="Types, one per line" />
              <SubmitButton>Save types</SubmitButton>
            </ActionForm>
          </Card>
        </Section>

        <Section title="Lead sources" hint="Turn off a source to hide it without losing history.">
          <Card className="divide-y divide-line">
            {sources.map((s) => (
              <ActionForm key={s.id} action={saveLeadSource} className="flex flex-wrap items-center gap-2 p-3">
                <input type="hidden" name="id" value={s.id} />
                <input name="name" defaultValue={s.name} required className="input w-56" aria-label="Source name" />
                <Order value={s.sortOrder} />
                <label className="flex items-center gap-1.5 px-1 text-sm text-muted">
                  <input type="checkbox" name="active" defaultChecked={s.active} className="accent-navy-900" /> Active
                </label>
                <span className="flex-1" />
                <Badge>{s._count.leads} leads</Badge>
                <SubmitButton variant="secondary">Save</SubmitButton>
              </ActionForm>
            ))}
            <ActionForm action={saveLeadSource} className="flex items-center gap-2 bg-canvas/50 p-3">
              <input name="name" required placeholder="New source, e.g. TikTok" className="input min-w-0 flex-1 sm:w-56 sm:flex-none" />
              <SubmitButton>Add source</SubmitButton>
            </ActionForm>
          </Card>
        </Section>
      </fieldset>
    </>
  );
}

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={slug(title)} className="scroll-mt-20">
      <h2 className="font-medium">{title}</h2>
      {hint && <p className="mb-3 mt-0.5 text-sm text-muted">{hint}</p>}
      {children}
    </section>
  );
}

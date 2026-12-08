import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, LinkButton } from "@/components/ui";
import { COMMON_AMENITIES, FREQUENCIES, KNOWN_AREAS, LISTING_TYPES, PROJECT_PROPERTY_TYPES, SIZE_UNITS, UNIT_TYPES, csv, lines } from "@/lib/inventory-shared";
import { dealTypes } from "@/lib/deal-types";
import { withCurrent } from "@/lib/deal-types-shared";
import { bulkCreateUnits, saveBlock, saveProject, saveUnit } from "./actions";

type Opt = { id: string; name: string };
type ProjectOpt = Opt & { blocks: Opt[] };

type UnitValues = {
  id: string; listingType: string; dealType?: string | null; purpose: string; projectId: string | null; blockId: string | null; unitNo: string; type: string;
  size: number | null; sizeUnit: string; bedrooms: number | null; bathrooms: number | null; floor: string | null; facing: string | null;
  corner: boolean; parkFacing: boolean; mainRoad: boolean; price: number | null; address: string | null; area?: string | null; lat: number | null; lng: number | null;
  propertyOwner: string | null; propertyOwnerPhone: string | null; notes: string | null; ownerId: string | null;
};

export async function UnitForm({
  unit, projects, owners, currentUserId, cancelHref, allowedTypes, defaults,
}: {
  unit?: UnitValues | null;
  projects: ProjectOpt[];
  owners: Opt[];
  currentUserId: string;
  cancelHref: string;
  /** Listing types this user may create (ignored when editing). */
  allowedTypes: string[];
  defaults?: { projectId?: string; blockId?: string };
}) {
  const types = unit ? LISTING_TYPES.filter((t) => t.value === unit.listingType) : LISTING_TYPES.filter((t) => allowedTypes.includes(t.value));
  const kinds = await dealTypes();
  return (
    <ActionForm action={saveUnit} className="space-y-4">
      {unit && <input type="hidden" name="id" value={unit.id} />}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Listing type">
          <select name="listingType" defaultValue={unit?.listingType ?? types[0]?.value} disabled={!!unit} className="input">
            {types.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Purpose">
          <select name="purpose" defaultValue={unit?.purpose ?? "sale"} className="input">
            <option value="sale">For sale</option>
            <option value="rent">For rent</option>
          </select>
        </Field>
      </div>
      <Field label="Type" hint="Off-plan, Sale, Rental… (the list is in Settings → CRM). Empty = from the listing type.">
        <select name="dealType" defaultValue={unit?.dealType ?? ""} className="input">
          <option value="">Automatic</option>
          {withCurrent(kinds, unit?.dealType).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </Field>
      <Field label="Project / block" hint="Required for project stock; optional for listings.">
        <select name="blockId" defaultValue={unit?.blockId ?? defaults?.blockId ?? ""} className="input">
          <option value="">— None —</option>
          {projects.map((p) => (
            <optgroup key={p.id} label={p.name}>
              {p.blocks.map((b) => (
                <option key={b.id} value={b.id}>{p.name} · {b.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Unit / plot no.">
          <input name="unitNo" required defaultValue={unit?.unitNo} className="input" placeholder="e.g. A-1203, Plot 45" autoFocus />
        </Field>
        <Field label="Property type">
          <select name="type" defaultValue={unit?.type ?? "Apartment"} className="input">
            {UNIT_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Size">
          <input name="size" inputMode="decimal" defaultValue={unit?.size ?? ""} className="input" />
        </Field>
        <Field label="Unit">
          <select name="sizeUnit" defaultValue={unit?.sizeUnit ?? "sqft"} className="input">
            {SIZE_UNITS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Price (PKR)" hint="Monthly rent for rentals">
          <input name="price" defaultValue={unit?.price ?? ""} className="input" placeholder="e.g. 2.5 cr" />
        </Field>
      </div>
      <div className="grid grid-cols-4 gap-3">
        <Field label="Beds">
          <input name="bedrooms" type="number" min={0} defaultValue={unit?.bedrooms ?? ""} className="input" />
        </Field>
        <Field label="Baths">
          <input name="bathrooms" type="number" min={0} defaultValue={unit?.bathrooms ?? ""} className="input" />
        </Field>
        <Field label="Floor">
          <input name="floor" defaultValue={unit?.floor ?? ""} className="input" />
        </Field>
        <Field label="Facing">
          <input name="facing" defaultValue={unit?.facing ?? ""} className="input" placeholder="Park, Sea…" />
        </Field>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        {([["corner", "Corner"], ["parkFacing", "Park facing"], ["mainRoad", "Main road"]] as const).map(([k, l]) => (
          <label key={k} className="flex items-center gap-2">
            <input type="checkbox" name={k} defaultChecked={unit?.[k]} className="accent-navy-900" /> {l}
          </label>
        ))}
      </div>

      {(unit ? unit.listingType !== "project" : types.some((t) => t.value !== "project")) && (
        <fieldset className="min-w-0 space-y-3 rounded-lg border border-line p-3">
          <legend className="px-1 text-xs font-medium text-ink/80">Listing details (resale / rental)</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_14rem]">
            <Field label="Address">
              <input name="address" defaultValue={unit?.address ?? ""} className="input" />
            </Field>
            <Field label="Area / society" hint="Used for area targeting and matching">
              <input name="area" list="known-areas" defaultValue={unit?.area ?? ""} placeholder="e.g. DHA Phase 6" className="input" />
            </Field>
          </div>
          <datalist id="known-areas">{KNOWN_AREAS.map((a) => <option key={a} value={a} />)}</datalist>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Property owner">
              <input name="propertyOwner" defaultValue={unit?.propertyOwner ?? ""} className="input" />
            </Field>
            <Field label="Owner phone">
              <input name="propertyOwnerPhone" defaultValue={unit?.propertyOwnerPhone ?? ""} className="input" />
            </Field>
          </div>
          {owners.length > 1 && (
            <Field label="Listing agent">
              <select name="ownerId" defaultValue={unit?.ownerId ?? currentUserId} className="input">
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </Field>
          )}
        </fieldset>
      )}

      <details className="group rounded-lg border border-line px-3 py-2" open={!!(unit?.notes || unit?.lat)}>
        <summary className="cursor-pointer text-sm text-muted group-open:mb-3">More details</summary>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude">
              <input name="lat" inputMode="decimal" defaultValue={unit?.lat ?? ""} className="input" placeholder="24.8" />
            </Field>
            <Field label="Longitude">
              <input name="lng" inputMode="decimal" defaultValue={unit?.lng ?? ""} className="input" placeholder="67.06" />
            </Field>
          </div>
          <Field label="Notes">
            <textarea name="notes" rows={3} defaultValue={unit?.notes ?? ""} className="input" />
          </Field>
        </div>
      </details>

      {!unit && (
        <Field label="Photos (optional)" hint="Up to 12. The first one is the cover; add more later from the unit page.">
          <input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white" />
        </Field>
      )}
      <div className="flex gap-2 pt-1">
        <SubmitButton>{unit ? "Save changes" : "Add unit"}</SubmitButton>
        <LinkButton href={cancelHref} variant="ghost" scroll={false}>Cancel</LinkButton>
      </div>
    </ActionForm>
  );
}

type ProjectValues = {
  id: string; name: string; code: string | null; developer: string | null; location: string | null; city: string; kind: string; status: string;
  description: string | null; planDownPct: number | null; planInstallments: number | null; planFrequency: string | null; planPossessionPct: number | null;
  possession?: string | null; launchPrice?: number | null; priceTo?: number | null; propertyTypes?: string | null; totalUnits?: number | null; floors?: number | null;
  buildings?: number | null; landArea?: string | null; amenities?: string | null; nearby?: string | null; mapUrl?: string | null; videoUrl?: string | null;
  launchDate?: string | null; constructionStart?: string | null; handover?: string | null;
};

const fileCls = "block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white";

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-4 shadow-xs sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-navy-900 text-xs font-semibold text-white">{n}</span>
        <div><h3 className="font-semibold leading-7">{title}</h3>{hint && <p className="text-xs text-muted">{hint}</p>}</div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

/** New / edit project: one page in numbered sections, with photos, brochure and payment plan uploads. */
export function ProjectForm({ project, cancelHref, developers = [] }: { project?: ProjectValues | null; cancelHref: string; developers?: string[] }) {
  const types = csv(project?.propertyTypes);
  const amen = lines(project?.amenities);
  const extraAmen = amen.filter((a) => !(COMMON_AMENITIES as readonly string[]).includes(a));
  return (
    <ActionForm action={saveProject} className="space-y-4">
      {project && <input type="hidden" name="id" value={project.id} />}
      <Section n={1} title="Basics" hint="Name, developer and where it is.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
          <Field label="Project name"><input name="name" required defaultValue={project?.name} placeholder="e.g. Sea View Towers" className="input" autoFocus /></Field>
          <Field label="Code"><input name="code" defaultValue={project?.code ?? ""} placeholder="ECT" className="input" /></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Developer" hint="Pick one, or type a new name.">
            <input name="developer" list="known-developers" defaultValue={project?.developer ?? ""} className="input" />
            <datalist id="known-developers">{developers.map((d) => <option key={d} value={d} />)}</datalist>
          </Field>
          <Field label="Area / location">
            <input name="location" list="project-areas" defaultValue={project?.location ?? ""} placeholder="e.g. DHA Phase 8" className="input" />
            <datalist id="project-areas">{KNOWN_AREAS.map((a) => <option key={a} value={a} />)}</datalist>
          </Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="City"><input name="city" defaultValue={project?.city ?? "Karachi"} className="input" /></Field>
          <Field label="Category">
            <select name="kind" defaultValue={project?.kind ?? "residential"} className="input">
              <option value="residential">Residential</option><option value="commercial">Commercial</option><option value="mixed">Mixed use</option>
            </select>
          </Field>
          <Field label="Stage">
            <select name="status" defaultValue={project?.status ?? "active"} className="input">
              <option value="upcoming">Upcoming (pre-launch)</option><option value="active">Off-plan / under construction</option><option value="completed">Ready / completed</option>
            </select>
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink/85">Property types</legend>
          <div className="flex flex-wrap gap-1.5">
            {PROJECT_PROPERTY_TYPES.map((t) => (
              <label key={t} className="cursor-pointer rounded-full border border-line px-3 py-1 text-sm has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900 has-[:checked]:text-white">
                <input type="checkbox" name="propertyTypes" value={t} defaultChecked={types.includes(t)} className="sr-only" />{t}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section n={2} title="Price & payment plan" hint="Shown on the project card and page. Prices like 2.5 cr or 85 lac work.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Launch price (from)"><input name="launchPrice" defaultValue={project?.launchPrice ?? ""} placeholder="e.g. 1.2 cr" className="input" /></Field>
          <Field label="Up to (optional)"><input name="priceTo" defaultValue={project?.priceTo ?? ""} placeholder="e.g. 4.5 cr" className="input" /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Down payment %"><input name="planDownPct" type="number" step="0.1" min={0} max={100} defaultValue={project?.planDownPct ?? ""} className="input" /></Field>
          <Field label="Installments"><input name="planInstallments" type="number" min={0} defaultValue={project?.planInstallments ?? ""} className="input" /></Field>
          <Field label="Every">
            <select name="planFrequency" defaultValue={project?.planFrequency ?? "monthly"} className="input">{FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
          </Field>
          <Field label="On handover %"><input name="planPossessionPct" type="number" step="0.1" min={0} max={100} defaultValue={project?.planPossessionPct ?? ""} className="input" /></Field>
        </div>
        <Field label="Payment plan files (optional)" hint="PDF or pictures. The project summary is made from these and the brochure.">
          <input name="planFiles" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className={fileCls} />
        </Field>
      </Section>

      <Section n={3} title="Timeline & building" hint="Dates can be written any way, e.g. Q3 2028 or June 2027.">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field label="Launched"><input name="launchDate" defaultValue={project?.launchDate ?? ""} placeholder="Jan 2026" className="input" /></Field>
          <Field label="Construction start"><input name="constructionStart" defaultValue={project?.constructionStart ?? ""} placeholder="Jun 2026" className="input" /></Field>
          <Field label="Delivery / possession"><input name="possession" defaultValue={project?.possession ?? ""} placeholder="Q3 2029" className="input" /></Field>
          <Field label="Handover"><input name="handover" defaultValue={project?.handover ?? ""} placeholder="Dec 2029" className="input" /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Total units"><input name="totalUnits" type="number" min={0} defaultValue={project?.totalUnits ?? ""} className="input" /></Field>
          <Field label="Buildings / towers"><input name="buildings" type="number" min={0} defaultValue={project?.buildings ?? ""} className="input" /></Field>
          <Field label="Floors"><input name="floors" type="number" min={0} defaultValue={project?.floors ?? ""} className="input" /></Field>
          <Field label="Land area"><input name="landArea" defaultValue={project?.landArea ?? ""} placeholder="e.g. 12 acres" className="input" /></Field>
        </div>
      </Section>

      <Section n={4} title="Amenities & location">
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink/85">Amenities</legend>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {COMMON_AMENITIES.map((a) => (
              <label key={a} className="flex items-center gap-2 text-sm"><input type="checkbox" name="amenity" value={a} defaultChecked={amen.includes(a)} className="accent-navy-900" />{a}</label>
            ))}
          </div>
        </fieldset>
        <Field label="More amenities" hint="One per line."><textarea name="moreAmenities" rows={3} defaultValue={extraAmen.join("\n")} className="input" /></Field>
        <Field label="Nearby places" hint="One per line, e.g. Sea View — 5 minutes."><textarea name="nearby" rows={4} defaultValue={project?.nearby ?? ""} className="input" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Google Maps link"><input name="mapUrl" defaultValue={project?.mapUrl ?? ""} placeholder="https://maps.app.goo.gl/…" className="input" /></Field>
          <Field label="Video link (YouTube…)"><input name="videoUrl" defaultValue={project?.videoUrl ?? ""} placeholder="https://youtu.be/…" className="input" /></Field>
        </div>
      </Section>

      <Section n={5} title="About the project">
        <Field label="Description" hint="What makes it special. Line breaks are kept."><textarea name="description" rows={6} defaultValue={project?.description ?? ""} className="input" /></Field>
      </Section>

      {!project && (
        <Section n={6} title="Photos & documents" hint="You can add more later on the project page.">
          <Field label="Photos" hint="Up to 12 (JPG, PNG, WebP). The first one is the cover on project cards.">
            <input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp" className={fileCls} />
          </Field>
          <Field label="Brochure (PDF)"><input name="brochure" type="file" accept="application/pdf" className={fileCls} /></Field>
          <Field label="Other documents" hint="Price list, floor plans, master plan, NOC… (PDF or pictures)">
            <input name="otherFiles" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className={fileCls} />
          </Field>
        </Section>
      )}

      <div className="sticky bottom-0 z-10 -mx-1 flex gap-2 border-t border-line bg-canvas/90 px-1 py-3 backdrop-blur">
        <SubmitButton pendingText={project ? "Saving…" : "Creating…"}>{project ? "Save changes" : "Create project"}</SubmitButton>
        <LinkButton href={cancelHref} variant="ghost" scroll={false}>Cancel</LinkButton>
      </div>
    </ActionForm>
  );
}

export function BlockForm({ projectId, block }: { projectId: string; block?: { id: string; name: string; sortOrder: number } }) {
  return (
    <ActionForm action={saveBlock} className="flex flex-wrap items-end gap-2" successMessage={block ? undefined : "Block added."}>
      <input type="hidden" name="projectId" value={projectId} />
      {block && <input type="hidden" name="id" value={block.id} />}
      <Field label={block ? "Block" : "New block / tower / phase"} className="min-w-40 flex-1">
        <input name="name" required defaultValue={block?.name} className="input" />
      </Field>
      <Field label="Order" className="w-20">
        <input name="sortOrder" type="number" defaultValue={block?.sortOrder ?? 0} className="input" />
      </Field>
      <SubmitButton variant={block ? "secondary" : "primary"}>{block ? "Save" : "Add"}</SubmitButton>
    </ActionForm>
  );
}

export function BulkUnitsForm({ projectId, blocks }: { projectId: string; blocks: Opt[] }) {
  return (
    <ActionForm action={bulkCreateUnits} className="space-y-4">
      <input type="hidden" name="projectId" value={projectId} />
      <p className="text-sm text-muted">Creates a numbered run of units, e.g. prefix <b className="text-ink">A-</b> from <b className="text-ink">101</b> to <b className="text-ink">110</b> → A-101 … A-110. Existing numbers are skipped.</p>
      <Field label="Block">
        <select name="blockId" required className="input">
          {blocks.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Prefix">
          <input name="prefix" className="input" placeholder="A-" />
        </Field>
        <Field label="From">
          <input name="from" type="number" required className="input" />
        </Field>
        <Field label="To">
          <input name="to" type="number" required className="input" />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Type">
          <select name="type" className="input">
            {UNIT_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Size">
          <input name="size" inputMode="decimal" className="input" />
        </Field>
        <Field label="Unit">
          <select name="sizeUnit" className="input">
            {SIZE_UNITS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Beds">
          <input name="bedrooms" type="number" className="input" />
        </Field>
        <Field label="Floor">
          <input name="floor" className="input" />
        </Field>
        <Field label="Price each">
          <input name="price" className="input" placeholder="e.g. 3.2 cr" />
        </Field>
      </div>
      <SubmitButton pendingText="Creating…">Create units</SubmitButton>
    </ActionForm>
  );
}

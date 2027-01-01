import { ActionForm, SubmitButton } from "@/components/action-form";
import { ShrinkPhotos } from "@/components/shrink-photos";
import { Field } from "@/components/ui";
import { FormBody, FormSection, LiveSummary, SaveBar } from "@/components/form-kit";
import { AMENITY_GROUPS, COMMON_AMENITIES, FREQUENCIES, KNOWN_AREAS, LISTING_TYPES, PROJECT_PROPERTY_TYPES, SIZE_UNITS, UNIT_TYPES, csv, lines } from "@/lib/inventory-shared";
import { dealTypes } from "@/lib/deal-types";
import { withCurrent } from "@/lib/deal-types-shared";
import { bulkCreateUnits, saveBlock, saveProject, saveUnit } from "./actions";
import { AmenityIcon } from "@/components/inventory/amenity-icon";
import { DocAutofill } from "@/components/inventory/doc-autofill";
import { BigFileInput } from "@/components/upload/big-file-input";
import { BrandPagesFields } from "@/components/inventory/brand-pages-fields";

const fileCls = "block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white";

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
  const isListing = unit ? unit.listingType !== "project" : types.some((t) => t.value !== "project");
  const ownerPick = owners.length > 1;
  let n = 1;
  return (
    <ActionForm action={saveUnit}>
      {unit && <input type="hidden" name="id" value={unit.id} />}
      <FormBody summary={
        <LiveSummary heading={unit ? "Listing" : "New listing"} main={{ name: "price", money: true }} mainEmpty="Price not set" sub={["type", "unitNo"]}
          rows={[
            { name: "listingType", label: "Listing" }, { name: "purpose", label: "Purpose" }, { name: "blockId", label: "Project / block", empty: "None" },
            { name: "size", label: "Size" }, { name: "bedrooms", label: "Beds" },
            ...(isListing ? [{ name: "area", label: "Area" }, { name: "propertyOwner", label: "Owner", empty: "Not added", warn: true }] : []),
            ...(!unit ? [{ name: "photos", label: "Photos", empty: "None yet", warn: true }] : []),
          ]}
          note="Listings with a price, size and photos get matched to leads first." />
      }>
        <FormSection n={n++} title="Listing" hint="What kind of listing and which project it belongs to.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Listing type">
              <select name="listingType" defaultValue={unit?.listingType ?? types[0]?.value} disabled={!!unit} className="input">
                {types.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </Field>
            <Field label="Purpose">
              <select name="purpose" defaultValue={unit?.purpose ?? "sale"} className="input">
                <option value="sale">For sale</option>
                <option value="rent">For rent</option>
              </select>
            </Field>
            <Field label="Type" hint="Empty = from the listing type">
              <select name="dealType" defaultValue={unit?.dealType ?? ""} className="input">
                <option value="">Automatic</option>
                {withCurrent(kinds, unit?.dealType).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Project / block" hint="Required for project stock; optional for listings.">
            <select name="blockId" defaultValue={unit?.blockId ?? defaults?.blockId ?? ""} className="input">
              <option value="">— None —</option>
              {projects.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {p.blocks.map((b) => <option key={b.id} value={b.id}>{p.name} · {b.name}</option>)}
                </optgroup>
              ))}
            </select>
          </Field>
        </FormSection>

        <FormSection n={n++} title="Property & price" hint="Prices like 2.5 cr or 85 lac work; monthly rent for rentals.">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Unit / plot no."><input name="unitNo" required defaultValue={unit?.unitNo} className="input" placeholder="e.g. A-1203, Plot 45" autoFocus /></Field>
            <Field label="Property type">
              <select name="type" defaultValue={unit?.type ?? "Apartment"} className="input">{UNIT_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Size"><input name="size" inputMode="decimal" defaultValue={unit?.size ?? ""} className="input" /></Field>
            <Field label="Size unit">
              <select name="sizeUnit" defaultValue={unit?.sizeUnit ?? "sqft"} className="input">{SIZE_UNITS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select>
            </Field>
            <Field label="Price (PKR)" className="col-span-2"><input name="price" defaultValue={unit?.price ?? ""} className="input" placeholder="e.g. 2.5 cr" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Beds"><input name="bedrooms" type="number" min={0} defaultValue={unit?.bedrooms ?? ""} className="input" /></Field>
            <Field label="Baths"><input name="bathrooms" type="number" min={0} defaultValue={unit?.bathrooms ?? ""} className="input" /></Field>
            <Field label="Floor"><input name="floor" defaultValue={unit?.floor ?? ""} className="input" /></Field>
            <Field label="Facing"><input name="facing" defaultValue={unit?.facing ?? ""} className="input" placeholder="Park, Sea…" /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            {([["corner", "Corner"], ["parkFacing", "Park facing"], ["mainRoad", "Main road"]] as const).map(([k, l]) => (
              <label key={k} className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900 has-[:checked]:text-white">
                <input type="checkbox" name={k} defaultChecked={unit?.[k]} className="sr-only" />{l}
              </label>
            ))}
          </div>
        </FormSection>

        {isListing && (
          <FormSection n={n++} title="Location & owner" hint="For resale and rental listings.">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_14rem]">
              <Field label="Address"><input name="address" defaultValue={unit?.address ?? ""} className="input" /></Field>
              <Field label="Area / society" hint="Used for area targeting and matching">
                <input name="area" list="known-areas" defaultValue={unit?.area ?? ""} placeholder="e.g. DHA Phase 6" className="input" />
              </Field>
            </div>
            <datalist id="known-areas">{KNOWN_AREAS.map((a) => <option key={a} value={a} />)}</datalist>
            <div className={`grid grid-cols-1 gap-3 ${ownerPick ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              <Field label="Property owner"><input name="propertyOwner" defaultValue={unit?.propertyOwner ?? ""} className="input" /></Field>
              <Field label="Owner phone"><input name="propertyOwnerPhone" inputMode="tel" defaultValue={unit?.propertyOwnerPhone ?? ""} className="input" /></Field>
              {ownerPick && (
                <Field label="Listing agent">
                  <select name="ownerId" defaultValue={unit?.ownerId ?? currentUserId} className="input">{owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
                </Field>
              )}
            </div>
          </FormSection>
        )}

        <FormSection n={n++} title={unit ? "Map & notes" : "Photos, map & notes"} optional>
          {!unit && (
            <Field label="Photos" hint="Up to 12. The first one is the cover; add more later from the unit page.">
              <ShrinkPhotos><input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className={fileCls} /></ShrinkPhotos>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Latitude"><input name="lat" inputMode="decimal" defaultValue={unit?.lat ?? ""} className="input" placeholder="24.8" /></Field>
            <Field label="Longitude"><input name="lng" inputMode="decimal" defaultValue={unit?.lng ?? ""} className="input" placeholder="67.06" /></Field>
          </div>
          <Field label="Notes"><textarea name="notes" rows={3} defaultValue={unit?.notes ?? ""} className="input" /></Field>
        </FormSection>
      </FormBody>
      <SaveBar submitLabel={unit ? "Save changes" : "Add listing"} pendingText={unit ? "Saving…" : "Adding…"} cancelHref={cancelHref} />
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


/** New / edit project: one page in numbered sections, with photos, brochure and payment plan uploads. */
export function ProjectForm({ project, cancelHref, developers = [], savedDesigns = { first: false, last: false } }: { project?: ProjectValues | null; cancelHref: string; developers?: string[]; savedDesigns?: { first: boolean; last: boolean } }) {
  // A new project starts with its documents (read to fill the form), so its sections are numbered one on.
  const o = project ? 0 : 1;
  const types = csv(project?.propertyTypes);
  const amen = lines(project?.amenities);
  const extraAmen = amen.filter((a) => !(COMMON_AMENITIES as readonly string[]).includes(a));
  return (
    <ActionForm action={saveProject}>
      {project && <input type="hidden" name="id" value={project.id} />}
      <FormBody summary={
        <LiveSummary heading={project ? "Project" : "New project"} main={{ name: "launchPrice", money: true }} mainEmpty="Launch price not set" sub={["name", "location"]}
          rows={[{ name: "developer", label: "Developer" }, { name: "status", label: "Stage" }, { name: "propertyTypes", label: "Types" },
            { name: "planDownPct", label: "Down payment %" }, { name: "possession", label: "Delivery" },
            ...(!project ? [{ name: "photos", label: "Photos", empty: "None yet", warn: true }, { name: "brochure", label: "Brochure", empty: "Not added", warn: true }] : [])]}
          note="The project card and page use these details. The summary is read from the brochure and payment plan." />
      }>
      {!project && (
        <FormSection n={1} title="Start with the documents" hint="Optional. Pick the brochure and payment plan, and the details below are read from them.">
          <DocAutofill>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Brochure (PDF)"><BigFileInput name="brochure" accept="application/pdf" className={fileCls} /></Field>
              <Field label="Payment plan (PDF or pictures)"><BigFileInput name="planFiles" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className={fileCls} /></Field>
            </div>
            <Field label="Other documents" hint="Price list, floor plans, master plan, NOC… (PDF or pictures)">
              <BigFileInput name="otherFiles" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className={fileCls} />
            </Field>
            <BrandPagesFields fileInput="brochure" saved={savedDesigns} />
          </DocAutofill>
        </FormSection>
      )}

      <FormSection n={1 + o} title="Basics" hint="Name, developer and where it is.">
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
      </FormSection>

      <FormSection n={2 + o} title="Price & payment plan" hint="Shown on the project card and page. Prices like 2.5 cr or 85 lac work.">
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
        {project && (
          <Field label="Payment plan files (optional)" hint="PDF or pictures. The project summary is made from these and the brochure.">
            <BigFileInput name="planFiles" multiple accept="application/pdf,image/jpeg,image/png,image/webp" className={fileCls} />
          </Field>
        )}
      </FormSection>

      <FormSection n={3 + o} title="Timeline & building" hint="Dates can be written any way, e.g. Q3 2028 or June 2027.">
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
      </FormSection>

      <FormSection n={4 + o} title="Amenities & location">
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink/85">Amenities</legend>
          <div className="space-y-4">
            {AMENITY_GROUPS.map((g) => (
              <div key={g.group}>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{g.group}</p>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-1.5">
                  {g.items.map((a) => (
                    <label key={a} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-sm transition has-[:checked]:border-navy-900 has-[:checked]:bg-navy-900/[0.06]">
                      <input type="checkbox" name="amenity" value={a} defaultChecked={amen.includes(a)} className="shrink-0 accent-navy-900" />
                      <AmenityIcon name={a} className="shrink-0 text-navy-900/70" /><span className="min-w-0 leading-tight">{a}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </fieldset>
        <Field label="More amenities" hint="One per line."><textarea name="moreAmenities" rows={3} defaultValue={extraAmen.join("\n")} className="input" /></Field>
        <Field label="Nearby places" hint="One per line, e.g. Sea View — 5 minutes."><textarea name="nearby" rows={4} defaultValue={project?.nearby ?? ""} className="input" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Google Maps link"><input name="mapUrl" defaultValue={project?.mapUrl ?? ""} placeholder="https://maps.app.goo.gl/…" className="input" /></Field>
          <Field label="Video link (YouTube…)"><input name="videoUrl" defaultValue={project?.videoUrl ?? ""} placeholder="https://youtu.be/…" className="input" /></Field>
        </div>
      </FormSection>

      <FormSection n={5 + o} title="About the project">
        <Field label="Description" hint="What makes it special. Line breaks are kept."><textarea name="description" rows={6} defaultValue={project?.description ?? ""} className="input" /></Field>
      </FormSection>

      {!project && (
        <FormSection n={7} title="Photos" hint="You can add more later on the project page.">
          <Field label="Photos" hint="Up to 12 (JPG, PNG, WebP). The first one is the cover on project cards.">
            <ShrinkPhotos><input name="photos" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif" className={fileCls} /></ShrinkPhotos>
          </Field>
        </FormSection>
      )}

      </FormBody>
      <SaveBar submitLabel={project ? "Save changes" : "Create project"} pendingText={project ? "Saving…" : "Creating…"} cancelHref={cancelHref} />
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

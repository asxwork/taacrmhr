import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field } from "@/components/ui";
import { AREA_KINDS, KNOWN_AREAS } from "@/lib/inventory-shared";
import { saveArea, saveDeveloper } from "./catalog-actions";

type Dev = { id: string; name: string; contactName: string | null; phone: string | null; email: string | null; website: string | null; notes: string | null; logo?: string | null; city?: string | null; since?: string | null };
type Area = { id: string; name: string; city: string; notes: string | null; parent?: string | null; mapUrl?: string | null; landmarks?: string | null; tags?: string | null; kind?: string | null };

export function DeveloperForm({ d }: { d?: Dev | null }) {
  return (
    <ActionForm action={saveDeveloper} className="space-y-4">
      {d && <input type="hidden" name="id" value={d.id} />}
      <Field label="Developer name"><input name="name" required defaultValue={d?.name} placeholder="e.g. ABS Developers" className="input" autoFocus /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Contact person"><input name="contactName" defaultValue={d?.contactName ?? ""} className="input" /></Field>
        <Field label="Phone"><input name="phone" defaultValue={d?.phone ?? ""} inputMode="tel" className="input" /></Field>
        <Field label="Email"><input name="email" type="email" defaultValue={d?.email ?? ""} className="input" /></Field>
        <Field label="Website"><input name="website" defaultValue={d?.website ?? ""} placeholder="example.com" className="input" /></Field>
        <Field label="City"><input name="city" defaultValue={d?.city ?? ""} placeholder="Karachi" className="input" /></Field>
        <Field label="Established"><input name="since" defaultValue={d?.since ?? ""} placeholder="e.g. 1998" className="input" /></Field>
      </div>
      <Field label="Logo" hint={d?.logo ? "Leave empty to keep the current logo. PNG with a clear background looks best." : "PNG with a clear background looks best. Shown on this developer's project pictures."}>
        <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white" />
      </Field>
      <Field label="Notes" hint="Commission terms, payment plans, who to call for bookings…"><textarea name="notes" rows={4} defaultValue={d?.notes ?? ""} className="input" /></Field>
      <SubmitButton>{d ? "Save developer" : "Add developer"}</SubmitButton>
    </ActionForm>
  );
}

export function AreaForm({ a, areas = [] }: { a?: Area | null; areas?: string[] }) {
  return (
    <ActionForm action={saveArea} className="space-y-4">
      {a && <input type="hidden" name="id" value={a.id} />}
      <Field label="Area / society"><input name="name" required list="area-suggest" defaultValue={a?.name} placeholder="e.g. DHA Phase 8" className="input" autoFocus /></Field>
      <datalist id="area-suggest">{KNOWN_AREAS.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="City"><input name="city" defaultValue={a?.city ?? "Karachi"} className="input" /></Field>
        <Field label="Type of area">
          <select name="kind" defaultValue={a?.kind ?? ""} className="input"><option value="">— Choose —</option>{AREA_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        </Field>
        <Field label="Part of (optional)" hint="e.g. DHA for DHA Phase 8">
          <select name="parent" defaultValue={a?.parent ?? ""} className="input"><option value="">— None —</option>{areas.filter((n) => n !== a?.name).map((n) => <option key={n}>{n}</option>)}</select>
        </Field>
      </div>
      <Field label="Google Maps link"><input name="mapUrl" defaultValue={a?.mapUrl ?? ""} placeholder="https://maps.app.goo.gl/…" className="input" /></Field>
      <Field label="Good for" hint="Comma-separated, e.g. Family, Investment, Rental yield"><input name="tags" defaultValue={a?.tags ?? ""} className="input" /></Field>
      <Field label="Nearby places" hint="One per line: schools, hospitals, malls, main roads"><textarea name="landmarks" rows={4} defaultValue={a?.landmarks ?? ""} className="input" /></Field>
      <Field label="Notes" hint="What sells here, typical sizes and prices, tips for agents…"><textarea name="notes" rows={4} defaultValue={a?.notes ?? ""} className="input" /></Field>
      <Field label="Cover photo (optional)"><input name="photo" type="file" accept="image/jpeg,image/png,image/webp" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-white" /></Field>
      <SubmitButton>{a ? "Save area" : "Add area"}</SubmitButton>
    </ActionForm>
  );
}

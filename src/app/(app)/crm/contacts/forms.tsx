import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { FormBody, FormSection, LiveSummary, SaveBar } from "@/components/form-kit";
import { saveCompany, saveContact } from "./actions";

type Opt = { id: string; name: string };

type ContactValues = {
  id: string; name: string; phone: string | null; phone2: string | null; email: string | null; cnic: string | null;
  address: string | null; companyId: string | null; sourceId: string | null; notes: string | null; ownerId: string | null;
};

export function ContactForm({ contact, companies, sources, owners, currentUserId, cancelHref }: {
  contact?: ContactValues | null; companies: Opt[]; sources: Opt[]; owners: Opt[]; currentUserId: string; cancelHref: string;
}) {
  const ownerPick = owners.length > 1;
  return (
    <ActionForm action={saveContact}>
      {contact && <input type="hidden" name="id" value={contact.id} />}
      <FormBody summary={
        <LiveSummary heading={contact ? "Contact" : "New contact"} main={{ name: "name" }} mainEmpty="Name not entered" sub={["phone"]}
          rows={[{ name: "email", label: "Email" }, { name: "companyId", label: "Company" }, { name: "newCompany", label: "New company" }, { name: "sourceId", label: "Source" },
            ...(ownerPick ? [{ name: "ownerId", label: "Responsible" }] : [])]}
          note="A phone number already on another contact or lead is flagged after saving." />
      }>
        <FormSection n={1} title="Who" hint="Name and how to reach them.">
          <Field label="Full name"><input name="name" required defaultValue={contact?.name} className="input" autoFocus /></Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Phone"><input name="phone" type="tel" defaultValue={contact?.phone ?? ""} className="input" /></Field>
            <Field label="Email"><input name="email" type="email" defaultValue={contact?.email ?? ""} className="input" /></Field>
          </div>
        </FormSection>

        <FormSection n={2} title="Company & source">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Company">
              <select name="companyId" defaultValue={contact?.companyId ?? ""} className="input">
                <option value="">—</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="…or new company"><input name="newCompany" className="input" placeholder="Company name" /></Field>
            <Field label="Source">
              <select name="sourceId" defaultValue={contact?.sourceId ?? ""} className="input">
                <option value="">—</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            {ownerPick && (
              <Field label="Responsible">
                <select name="ownerId" defaultValue={contact?.ownerId ?? currentUserId} className="input">
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
          </div>
        </FormSection>

        <FormSection n={3} title="More details" optional>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Second phone"><input name="phone2" defaultValue={contact?.phone2 ?? ""} className="input" /></Field>
            <Field label="CNIC"><input name="cnic" defaultValue={contact?.cnic ?? ""} className="input" placeholder="42101-1234567-1" /></Field>
          </div>
          <Field label="Address"><input name="address" defaultValue={contact?.address ?? ""} className="input" /></Field>
          <Field label="Notes"><textarea name="notes" rows={3} defaultValue={contact?.notes ?? ""} className="input" /></Field>
        </FormSection>
      </FormBody>
      <SaveBar submitLabel={contact ? "Save changes" : "Create contact"} cancelHref={cancelHref} />
    </ActionForm>
  );
}

type CompanyValues = { id: string; name: string; phone: string | null; email: string | null; industry: string | null; address: string | null; notes: string | null; ownerId: string | null };

export function CompanyForm({ company, owners, currentUserId, cancelHref }: { company?: CompanyValues | null; owners: Opt[]; currentUserId: string; cancelHref: string }) {
  const ownerPick = owners.length > 1;
  return (
    <ActionForm action={saveCompany}>
      {company && <input type="hidden" name="id" value={company.id} />}
      <FormBody summary={
        <LiveSummary heading={company ? "Company" : "New company"} main={{ name: "name" }} mainEmpty="Name not entered" sub={["industry"]}
          rows={[{ name: "phone", label: "Phone" }, { name: "email", label: "Email" }, { name: "address", label: "Address" }, ...(ownerPick ? [{ name: "ownerId", label: "Responsible" }] : [])]} />
      }>
        <FormSection n={1} title="Company">
          <Field label="Company name"><input name="name" required defaultValue={company?.name} className="input" autoFocus /></Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Industry"><input name="industry" defaultValue={company?.industry ?? ""} className="input" /></Field>
            {ownerPick && (
              <Field label="Responsible">
                <select name="ownerId" defaultValue={company?.ownerId ?? currentUserId} className="input">
                  {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </Field>
            )}
          </div>
        </FormSection>
        <FormSection n={2} title="Contact details">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Phone"><input name="phone" defaultValue={company?.phone ?? ""} className="input" /></Field>
            <Field label="Email"><input name="email" type="email" defaultValue={company?.email ?? ""} className="input" /></Field>
          </div>
          <Field label="Address"><input name="address" defaultValue={company?.address ?? ""} className="input" /></Field>
        </FormSection>
        <FormSection n={3} title="Notes" optional>
          <textarea name="notes" rows={3} defaultValue={company?.notes ?? ""} className="input" aria-label="Notes" />
        </FormSection>
      </FormBody>
      <SaveBar submitLabel={company ? "Save changes" : "Create company"} cancelHref={cancelHref} />
    </ActionForm>
  );
}

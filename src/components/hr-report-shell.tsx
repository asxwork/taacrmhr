// Reports → HR: the layout every HR report shares — the sheet on the left, a filters sidebar on the right
// (a "Filters" drawer on phones), with Save to keep the report and its filters in the library.
import { SlidersHorizontal } from "lucide-react";
import { AutoFilterForm } from "@/components/auto-filter-form";
import Link from "@/components/link";
import { EMP_STATUSES, EMPLOYMENT_TYPES } from "@/lib/hr-shared";
import type { FilterOptions, ReportFilters } from "@/lib/hr-report-filters";
import { activeFilterCount } from "@/lib/hr-report-filters";
import { SaveReportForm } from "./hr-report-save";

type Props = {
  filters: ReportFilters;
  options: FilterOptions;
  dated: boolean;
  /** Extra params the form must keep (e.g. the builder's chosen columns). */
  keep?: [string, string][];
  /** Where Reset goes (the report with no filters). */
  resetHref: string;
  save: { base: string; columns?: string; id?: string; name?: string; shared?: boolean; query: string };
  children: React.ReactNode;
  /** Extra sidebar content above the filters (the builder's column picker). */
  top?: React.ReactNode;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-muted">{label}</span>{children}</label>;
}

export function HrReportShell({ filters: f, options: o, dated, keep = [], resetHref, save, children, top }: Props) {
  const n = activeFilterCount(f);
  const sel = (name: keyof ReportFilters, all: string, list: { id: string; name: string }[] | readonly { value: string; label: string }[]) => (
    <select name={name} defaultValue={f[name] ?? ""} className="input h-9 w-full">
      <option value="">{all}</option>
      {list.map((x) => "id" in x ? <option key={x.id} value={x.id}>{x.name}</option> : <option key={x.value} value={x.value}>{x.label}</option>)}
    </select>
  );
  const sidebar = (
    <div className="space-y-4">
      {top}
      <AutoFilterForm className="space-y-3">
        {keep.map(([k, v], i) => <input key={`${k}${i}`} type="hidden" name={k} value={v} />)}
        {dated && (
          <div className="grid grid-cols-2 gap-2">
            <Field label="From"><input type="date" name="from" defaultValue={f.from} className="input h-9 w-full" /></Field>
            <Field label="To"><input type="date" name="to" defaultValue={f.to} className="input h-9 w-full" /></Field>
          </div>
        )}
        <Field label="Name or code"><input type="search" name="q" defaultValue={f.q} placeholder="Search people…" className="input h-9 w-full" /></Field>
        {o.branches.length > 1 && <Field label="Branch">{sel("branch", "All branches", o.branches)}</Field>}
        {o.departments.length > 0 && <Field label="Department">{sel("department", "All departments", o.departments)}</Field>}
        {o.designations.length > 0 && <Field label="Designation">{sel("designation", "All designations", o.designations)}</Field>}
        <Field label="Status">
          <select name="status" defaultValue={f.status ?? ""} className="input h-9 w-full">
            <option value="">Any status</option>
            <option value="current">Current staff (not left)</option>
            <option value="any">Everyone, including people who left</option>
            {EMP_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Employment type">{sel("etype", "Any type", EMPLOYMENT_TYPES)}</Field>
        <Field label="Gender">{sel("gender", "Any", [{ value: "male", label: "Male" }, { value: "female", label: "Female" }])}</Field>
      </AutoFilterForm>
      <div className="flex items-center justify-between border-t border-line pt-3">
        <Link href={resetHref} className="text-sm text-muted hover:text-ink">Reset filters</Link>
        <span className="text-xs text-muted">{n ? `${n} filter${n > 1 ? "s" : ""} on` : "No filters"}</span>
      </div>
      <SaveReportForm {...save} />
    </div>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
      <details className="group rounded-xl border border-line bg-surface lg:hidden">
        <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium">
          <SlidersHorizontal className="size-4" /> Filters{n ? <span className="rounded-full bg-gold-400 px-1.5 text-xs text-ink">{n}</span> : null}
          <span className="ml-auto text-muted group-open:rotate-180">▾</span>
        </summary>
        <div className="border-t border-line p-4">{sidebar}</div>
      </details>
      <div className="min-w-0">{children}</div>
      <aside className="hidden lg:block">
        <div className="sticky top-4 rounded-xl border border-line bg-surface p-4">
          <p className="mb-3 flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="size-4" /> Filters</p>
          {sidebar}
        </div>
      </aside>
    </div>
  );
}

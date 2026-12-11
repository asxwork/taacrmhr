"use client";

import { useState } from "react";
import { PdfPreviewButton } from "./pdf-preview-button";

const fileCls = "block w-full text-xs file:mr-2 file:rounded-md file:border-0 file:bg-navy-900 file:px-2.5 file:py-1 file:text-white";

/**
 * While uploading a PDF: replace its first and / or last page with our company cover / back page (the saved designs,
 * or new ones picked here), with a Preview of the result before saving. Field names start with `prefix`.
 */
export function BrandPagesFields({ prefix = "brand", fileInput, saved }: { prefix?: string; fileInput: string; saved: { first: boolean; last: boolean } }) {
  const [on, setOn] = useState({ first: false, last: false });
  const [own, setOwn] = useState(false);
  const any = on.first || on.last;
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-line bg-canvas/40 p-3">
      <p className="text-[13px] font-medium text-ink/85">Our pages on the PDF</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        {(["first", "last"] as const).map((w) => (
          <label key={w} className="flex items-center gap-2">
            <input type="checkbox" name={`${prefix}${w}`} checked={on[w]} onChange={(e) => setOn((x) => ({ ...x, [w]: e.target.checked }))} className="accent-navy-900" />
            {w === "first" ? "Replace the first page with our cover" : "Replace the last page with our back page"}
          </label>
        ))}
      </div>
      {any && (
        <>
          {(!saved.first && on.first) || (!saved.last && on.last) || own ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(["first", "last"] as const).filter((w) => on[w]).map((w) => (
                <label key={w} className="space-y-1 text-xs text-muted">
                  <span>{w === "first" ? "Cover design" : "Back page design"} (PDF, PNG or JPG){saved[w] ? " — empty = saved one" : ""}</span>
                  <input type="file" name={`${prefix}${w}Design`} accept="application/pdf,image/png,image/jpeg" className={fileCls} />
                  <span className="flex items-center gap-1.5"><input type="checkbox" name={`${prefix}${w}Save`} defaultChecked={!saved[w]} className="accent-navy-900" /> Save it for next time</span>
                </label>
              ))}
            </div>
          ) : (
            <button type="button" onClick={() => setOwn(true)} className="text-xs text-navy-900 underline">Use a different design this time</button>
          )}
          <div className="flex flex-wrap items-start gap-2">
            <PdfPreviewButton fileInput={fileInput} prefix={prefix} label="Preview the PDF" />
            <p className="pt-2 text-xs text-muted">See every page as it will be saved, before you save.</p>
          </div>
        </>
      )}
    </div>
  );
}

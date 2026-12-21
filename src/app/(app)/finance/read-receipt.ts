"use client";
export type ReadResult = { amount: number | null; date: string | null; payee: string | null; description: string | null; categoryId: string | null; billNo?: string | null; vendorNtn?: string | null; vendorPhone?: string | null; taxAmount?: number | null; billDetails?: string | null };

/** Sends the bill to /api/finance/receipt. Returns null when receipt reading is off. */
export async function readReceipt(file: File): Promise<ReadResult | { error: string } | null> {
  const fd = new FormData(); fd.append("file", file);
  const r = await fetch("/api/finance/receipt", { method: "POST", body: fd }).catch(() => null);
  if (!r) return { error: "No connection." };
  if (r.status === 404) return null;
  const j = await r.json().catch(() => ({ error: "Couldn't read the bill." }));
  return r.ok ? (j as ReadResult) : { error: j.error ?? "Couldn't read the bill." };
}

/** Fills empty fields of the form the input sits in (never overwrites what was typed). */
export function fillForm(form: HTMLFormElement | null, d: ReadResult) {
  if (!form) return;
  const set = (name: string, v: string | number | null) => {
    const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
    if (!el || v == null || v === "" || (el.value && name !== "date")) return;
    el.value = String(v);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  set("amount", d.amount); set("party", d.payee); set("description", d.description); set("categoryId", d.categoryId); set("date", d.date);
  set("billNo", d.billNo ?? null); set("vendorNtn", d.vendorNtn ?? null); set("vendorPhone", d.vendorPhone ?? null); set("taxAmount", d.taxAmount ?? null); set("billDetails", d.billDetails ?? null);
  // Bill details were filled: open their section so they can be checked.
  if (d.billNo || d.vendorNtn || d.taxAmount) form.querySelector<HTMLDetailsElement>("details[data-bill]")?.setAttribute("open", "");
}

/** AI reading when it's set up; otherwise the free reading on this device (printed bills, images only). */
export async function readBill(file: File, onProgress?: (p: number) => void): Promise<ReadResult | { error: string } | null> {
  const ai = await readReceipt(file);
  // AI read it: done. AI off, or it failed: read it here instead (free).
  if (ai && !("error" in ai)) return ai;
  const { readBillOnDevice } = await import("@/lib/bill-ocr");
  const r = await readBillOnDevice(file, onProgress).catch((e) => { console.error("Bill reading on this device failed:", e); return null; });
  if (!r) return ai && "error" in ai ? ai : null;
  return { ...r, description: null, categoryId: null };
}

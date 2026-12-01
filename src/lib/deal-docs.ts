// Deal papers: what each deal should have by the time it closes. Client-safe.
export const DEAL_DOC_KINDS = [
  ["booking", "Booking form"], ["cnic", "Client CNIC"], ["token", "Token receipt"], ["agreement", "Agreement / sale deed"],
  ["payment", "Payment receipt"], ["allotment", "Allotment / transfer letter"], ["other", "Other"],
] as const;
export const docKindName = (k: string) => DEAL_DOC_KINDS.find(([x]) => x === k)?.[1] ?? k;

/** Papers needed before closing (checklist on the deal). Rentals need fewer. */
export function requiredDocs(pipelineName: string): string[] {
  return /rent/i.test(pipelineName) ? ["cnic", "token", "agreement"] : ["booking", "cnic", "token", "agreement", "payment"];
}

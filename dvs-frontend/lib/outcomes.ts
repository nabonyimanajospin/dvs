/** Plain names and colours for verification results, shared by every page that shows them. */
export const OUTCOME_LABELS: Record<string, string> = {
  VERIFIED: "Verified",
  NOT_FOUND: "Not found",
  REVOKED: "Revoked",
  REPLACED: "Replaced",
  DISPUTED: "Disputed",
  EXPIRED: "Expired",
  TAMPERED: "Tampered",
  PRINT_COPY: "Print copy uploaded",
  ISSUER_SUSPENDED: "Issuer suspended",
  ISSUER_ARCHIVED: "Issuer archived",
  KEY_REVOKED: "Signing key revoked",
  STORAGE_UNAVAILABLE: "Storage problem",
};

export const OUTCOME_STYLE: Record<string, string> = {
  VERIFIED: "bg-green-100 text-green-800",
  NOT_FOUND: "bg-slate-100 text-slate-700",
  REVOKED: "bg-red-100 text-red-800",
  REPLACED: "bg-indigo-100 text-indigo-800",
  DISPUTED: "bg-orange-100 text-orange-800",
  EXPIRED: "bg-yellow-100 text-yellow-800",
  TAMPERED: "bg-red-200 text-red-900",
  PRINT_COPY: "bg-indigo-100 text-indigo-800",
  ISSUER_SUSPENDED: "bg-red-100 text-red-800",
  ISSUER_ARCHIVED: "bg-amber-100 text-amber-800",
  KEY_REVOKED: "bg-red-100 text-red-800",
  STORAGE_UNAVAILABLE: "bg-amber-100 text-amber-800",
};

export function outcomeLabel(outcome: string): string {
  return OUTCOME_LABELS[outcome] ?? outcome;
}

/** How a check was made, in words. Checks recorded before this existed have no method. */
export const METHOD_LABELS: Record<string, string> = {
  id: "Typed ID",
  qr: "QR scan (in page)",
  link: "Opened link or printed QR",
  file: "PDF upload",
  api: "Access key",
};

export function methodLabel(method: string | null | undefined): string {
  return method ? (METHOD_LABELS[method] ?? method) : "Not recorded";
}

/** Plain names and colours for verification results, shared by every page that shows them. */
export const OUTCOME_LABELS: Record<string, string> = {
  VERIFIED: "Verified",
  NOT_FOUND: "Not found",
  REVOKED: "Revoked",
  DISPUTED: "Disputed",
  EXPIRED: "Expired",
  TAMPERED: "Tampered",
  ISSUER_SUSPENDED: "Issuer suspended",
  ISSUER_ARCHIVED: "Issuer archived",
  KEY_REVOKED: "Signing key revoked",
  STORAGE_UNAVAILABLE: "Storage problem",
};

export const OUTCOME_STYLE: Record<string, string> = {
  VERIFIED: "bg-green-100 text-green-800",
  NOT_FOUND: "bg-slate-100 text-slate-700",
  REVOKED: "bg-red-100 text-red-800",
  DISPUTED: "bg-orange-100 text-orange-800",
  EXPIRED: "bg-yellow-100 text-yellow-800",
  TAMPERED: "bg-red-200 text-red-900",
  ISSUER_SUSPENDED: "bg-red-100 text-red-800",
  ISSUER_ARCHIVED: "bg-amber-100 text-amber-800",
  KEY_REVOKED: "bg-red-100 text-red-800",
  STORAGE_UNAVAILABLE: "bg-amber-100 text-amber-800",
};

export function outcomeLabel(outcome: string): string {
  return OUTCOME_LABELS[outcome] ?? outcome;
}

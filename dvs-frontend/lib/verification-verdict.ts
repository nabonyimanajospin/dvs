/** Plain verdict for public verify screens — easy to read on mobile. */
export type VerdictTone = "valid" | "invalid" | "caution";

/** One product matrix: VALID / NOT VALID / CHECK STATUS. Used by banner + helpers. */
export function getVerificationVerdict(status: string): {
  headline: string;
  tone: VerdictTone;
  banner: "VALID" | "NOT VALID" | "CHECK STATUS";
} {
  switch (status) {
    case "VERIFIED":
      return { headline: "Valid — document is authentic", tone: "valid", banner: "VALID" };
    case "TAMPERED":
      return { headline: "Invalid — document has been tampered with", tone: "invalid", banner: "NOT VALID" };
    case "REVOKED":
      return { headline: "Invalid — document was revoked", tone: "invalid", banner: "NOT VALID" };
    case "REPLACED":
      return { headline: "Invalid — replaced by a corrected version", tone: "invalid", banner: "NOT VALID" };
    case "NOT_FOUND":
      return { headline: "Invalid — not found on DDVS", tone: "invalid", banner: "NOT VALID" };
    case "ISSUER_SUSPENDED":
      return { headline: "Invalid — issuing institution is suspended", tone: "invalid", banner: "NOT VALID" };
    case "KEY_REVOKED":
      return { headline: "Invalid — the issuer's signing key has been revoked", tone: "invalid", banner: "NOT VALID" };
    case "ISSUER_ARCHIVED":
      return {
        headline:
          "Authentic as issued. The issuer is archived and no longer on the platform, so this credential can't be confirmed as current.",
        tone: "caution",
        banner: "CHECK STATUS",
      };
    case "EXPIRED":
      return { headline: "Check status — validity period has ended", tone: "caution", banner: "CHECK STATUS" };
    case "DISPUTED":
      return { headline: "Check status — under review by the issuer", tone: "caution", banner: "CHECK STATUS" };
    case "RATE_LIMITED":
      return { headline: "Check status — too many requests, try again shortly", tone: "caution", banner: "CHECK STATUS" };
    case "STORAGE_UNAVAILABLE":
      return { headline: "Check status — storage temporarily unavailable", tone: "caution", banner: "CHECK STATUS" };
    default:
      return { headline: "Check status — review the details below", tone: "caution", banner: "CHECK STATUS" };
  }
}

export const VERDICT_STYLES = {
  valid: "bg-emerald-600 text-white",
  invalid: "bg-red-600 text-white",
  caution: "bg-amber-500 text-white",
  warning: "bg-amber-500 text-white",
} as const;

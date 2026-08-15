/** Plain verdict for public verify screens — easy to read on mobile. */
export function getVerificationVerdict(status: string): {
  headline: string;
  tone: "valid" | "invalid" | "warning" | "neutral";
} {
  switch (status) {
    case "VERIFIED":
      return { headline: "Valid — document is authentic", tone: "valid" };
    case "TAMPERED":
      return { headline: "Invalid — document has been tampered with", tone: "invalid" };
    case "REVOKED":
      return { headline: "Invalid — document was revoked", tone: "invalid" };
    case "NOT_FOUND":
      return { headline: "Invalid — not found on DDVS", tone: "invalid" };
    case "EXPIRED":
      return { headline: "Invalid — document has expired", tone: "invalid" };
    case "DISPUTED":
      return { headline: "Under review — contact the issuer", tone: "warning" };
    case "RATE_LIMITED":
      return { headline: "Please wait and try again", tone: "warning" };
    default:
      return { headline: "Verification result", tone: "neutral" };
  }
}

export const VERDICT_STYLES = {
  valid: "bg-emerald-600 text-white",
  invalid: "bg-red-600 text-white",
  warning: "bg-amber-500 text-white",
  neutral: "bg-slate-600 text-white",
} as const;

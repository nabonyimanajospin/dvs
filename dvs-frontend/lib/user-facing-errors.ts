/** Plain-language messages for end users (no URLs, README, or dev jargon). */

export const NETWORK_UNAVAILABLE_MESSAGE =
  "We could not connect to DDVS right now. Please check your internet connection and try again.";

export const BACKEND_UNAVAILABLE_MESSAGE =
  "DDVS could not reach its server. If you are running DDVS on this computer, make sure the backend window is still open, then refresh and try again.";

export const VERIFY_UNAVAILABLE_MESSAGE =
  "We could not load this verification right now. Please check your connection and try again.";

export const REQUEST_TIMEOUT_MESSAGE =
  "The request took too long. Make sure the DDVS backend is running, then try again.";

export const UPLOAD_TIMEOUT_MESSAGE =
  "This took too long and was stopped. Before you try again, open the document register: some documents may already be there.";

const TECHNICAL_PATTERN =
  /localhost|127\.0\.0\.1|192\.168\.|10\.\d+\.|172\.(1[6-9]|2\d|3[01])\.|api\/v\d|README|Unable to reach|Start the backend|http:\/\//i;

export function isTechnicalErrorMessage(message: string): boolean {
  return TECHNICAL_PATTERN.test(message);
}

export function httpStatusUserMessage(status: number): string {
  if (status === 429) return "Too many attempts. Please wait a moment and try again.";
  if (status >= 500) return "DDVS is temporarily unavailable. Please try again in a few minutes.";
  if (status === 404) return "The requested information could not be found.";
  return "Something went wrong. Please try again.";
}

/** Turn any error string into something safe to show on public pages. */
export function toUserFacingError(message: string, context: "verify" | "general" = "general"): string {
  const trimmed = message.trim();
  if (!trimmed || isTechnicalErrorMessage(trimmed)) {
    return context === "verify" ? VERIFY_UNAVAILABLE_MESSAGE : NETWORK_UNAVAILABLE_MESSAGE;
  }
  return trimmed;
}

export function errorToUserMessage(err: unknown, context: "verify" | "general" = "general"): string {
  if (err instanceof Error) {
    return toUserFacingError(err.message, context);
  }
  return context === "verify" ? VERIFY_UNAVAILABLE_MESSAGE : NETWORK_UNAVAILABLE_MESSAGE;
}

/**
 * Validate post-login redirect targets to prevent open redirects.
 * Only in-app dashboard paths are allowed.
 */
export function safeDashboardNextPath(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/dashboard") || next.startsWith("//")) {
    return null;
  }
  return next;
}

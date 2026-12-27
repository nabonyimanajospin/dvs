const EXACT = new Set([
  "/", "/verify", "/trust", "/institutions", "/privacy", "/terms",
  "/register", "/login", "/forgot-password", "/reset-password",
]);

/**
 * Pages whose words exist in every language. On every other page the switcher is hidden and the shared parts stay in
 * English, so a page is never half in one language and half in another.
 */
export function isTranslatedPage(pathname: string): boolean {
  return EXACT.has(pathname) || pathname.startsWith("/verify/") || pathname.startsWith("/student/");
}

const RECENT_KEY = "dvs_recent_verifications";
const MAX_RECENT = 3;

export function getRecentVerifications(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function rememberVerification(documentId: string): string[] {
  const normalized = documentId.trim();
  if (!normalized || typeof window === "undefined") return [];

  const next = [
    normalized,
    ...getRecentVerifications().filter((item) => item.toLowerCase() !== normalized.toLowerCase()),
  ].slice(0, MAX_RECENT);

  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Browsers can block storage; verification should still work.
  }

  return next;
}

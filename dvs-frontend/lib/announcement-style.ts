import type { AnnouncementAudience, AnnouncementSeverity } from "@/lib/services/admin-operations";

export const SEVERITY_LABEL: Record<AnnouncementSeverity, string> = {
  info: "Information",
  warning: "Warning",
  critical: "Critical",
};

/** Colours for a notice: calm for information, amber for a warning, red for something that needs action. */
export const SEVERITY_STYLE: Record<AnnouncementSeverity, { box: string; title: string; text: string; role: "status" | "alert" }> = {
  info: { box: "border-brand-200 bg-brand-50", title: "text-brand-900", text: "text-slate-700", role: "status" },
  warning: { box: "border-amber-300 bg-amber-50", title: "text-amber-900", text: "text-amber-900", role: "status" },
  critical: { box: "border-red-300 bg-red-50", title: "text-red-900", text: "text-red-900", role: "alert" },
};

export const AUDIENCE_LABEL: Record<AnnouncementAudience, string> = {
  institutions: "Institution dashboards",
  public: "The public website",
  all: "Institution dashboards and the public website",
};

/** One sentence that says exactly who will see a notice and until when, so there is no surprise. */
export function reachSentence(audience: AnnouncementAudience, expiresAt: string | null): string {
  const until = expiresAt ? `until ${new Date(expiresAt).toLocaleString()}` : "until you withdraw it";
  return `Will appear on ${AUDIENCE_LABEL[audience].toLowerCase()} from now ${until}.`;
}

const DISMISS_KEY = "ddvs.dismissedNotices";

/** Notices a person closed on this device. A convenience only: a critical notice is never hidden for good. */
export function readDismissed(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DISMISS_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function rememberDismissed(id: string): string[] {
  const next = [...new Set([...readDismissed(), id])].slice(-50);
  try {
    window.localStorage.setItem(DISMISS_KEY, JSON.stringify(next));
  } catch {
    /* private mode: it just comes back next visit */
  }
  return next;
}

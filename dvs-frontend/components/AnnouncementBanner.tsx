"use client";

import { SEVERITY_LABEL, SEVERITY_STYLE } from "@/lib/announcement-style";
import type { AnnouncementSeverity } from "@/lib/services/admin-operations";

type AnnouncementBannerProps = {
  title: string;
  body: string;
  severity: AnnouncementSeverity;
  onDismiss?: () => void;
  compact?: boolean;
};

/** One platform notice. Critical ones are announced to screen readers at once. */
export default function AnnouncementBanner({ title, body, severity, onDismiss, compact = false }: AnnouncementBannerProps) {
  const style = SEVERITY_STYLE[severity];
  return (
    <div role={style.role} className={`flex items-start gap-3 rounded-lg border ${style.box} ${compact ? "px-3 py-2" : "px-4 py-3"}`}>
      <div className="min-w-0 flex-1">
        <p className={`break-words text-sm font-bold ${style.title}`}>
          <span className="mr-2 rounded bg-white/70 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide">{SEVERITY_LABEL[severity]}</span>
          {title}
        </p>
        <p className={`mt-1 whitespace-pre-wrap break-words text-sm ${style.text}`}>{body}</p>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={`Dismiss: ${title}`} className="-mr-1 shrink-0 rounded p-1 text-lg leading-none text-slate-500 hover:bg-white/70 hover:text-slate-900">
          ×
        </button>
      )}
    </div>
  );
}

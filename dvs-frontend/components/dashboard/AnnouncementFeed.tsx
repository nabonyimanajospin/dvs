"use client";

import { useCallback, useEffect, useState } from "react";
import AnnouncementBanner from "@/components/AnnouncementBanner";
import { readDismissed, rememberDismissed } from "@/lib/announcement-style";
import { listAnnouncements, type AnnouncementPage } from "@/lib/services/admin-operations";

export default function AnnouncementFeed() {
  const [page, setPage] = useState<AnnouncementPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  useEffect(() => { setDismissed(readDismissed()); }, []);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try { const result = await listAnnouncements(false, offset, signal); if (!signal?.aborted) { setPage(result); setError(false); } }
    catch { if (!signal?.aborted) setError(true); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [offset]);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const refresh = () => { if (!document.hidden) void load(controller.signal); };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);

  const live = page?.items.filter((item) => !item.expires_at || new Date(item.expires_at).getTime() > Date.now()) ?? [];
  // A critical notice stays until it is withdrawn or expires; the others can be closed on this device.
  const visible = live.filter((item) => item.severity === "critical" || !dismissed.includes(item.id));
  if (!error && visible.length === 0) return null;
  return (
    <aside aria-label="Platform announcements" className="mx-4 mt-4 space-y-2 sm:mx-6">
      {error ? (
        <p className="rounded-lg border border-brand-200 bg-brand-50 p-4 text-sm text-slate-700">
          Platform announcements could not be refreshed. <button className="underline" disabled={loading} onClick={() => void load()}>Retry</button>
        </p>
      ) : (
        <>
          {visible.map((item) => (
            <AnnouncementBanner
              key={item.id}
              title={item.title}
              body={item.body}
              severity={item.severity}
              onDismiss={item.severity === "critical" ? undefined : () => setDismissed(rememberDismissed(item.id))}
            />
          ))}
          {page && page.total > page.limit && (
            <div className="flex items-center justify-between gap-3 text-xs">
              <button disabled={!offset || loading} onClick={() => setOffset(Math.max(0, offset - page.limit))}>Newer notices</button>
              <span>{offset + 1}–{Math.min(offset + page.limit, page.total)} of {page.total}</span>
              <button disabled={offset + page.limit >= page.total || loading} onClick={() => setOffset(offset + page.limit)}>Older notices</button>
            </div>
          )}
        </>
      )}
    </aside>
  );
}

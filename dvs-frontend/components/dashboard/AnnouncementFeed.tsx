"use client";

import { useCallback, useEffect, useState } from "react";
import { listAnnouncements, type AnnouncementPage } from "@/lib/services/admin-operations";

export default function AnnouncementFeed() {
  const [page, setPage] = useState<AnnouncementPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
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
  if (!error && (!page || !page.total)) return null;
  return <aside aria-label="Platform announcements" className="mx-4 mt-4 rounded-xl border border-brand-200 bg-brand-50 p-4 sm:mx-6">
    {error ? <p className="text-sm text-slate-700">Platform announcements could not be refreshed. <button className="underline" disabled={loading} onClick={() => void load()}>Retry</button></p> : <>
      <h2 className="text-sm font-bold text-brand-900">Platform announcements</h2>
      <div className="mt-2 space-y-2">{page?.items.filter(item => !item.expires_at || new Date(item.expires_at).getTime() > Date.now()).map(item => <details key={item.id} className="rounded-lg bg-white/80 p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900 break-words">{item.title}</summary>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{item.body}</p>
        <p className="mt-2 text-xs text-slate-500">{new Date(item.created_at).toLocaleString()}</p>
      </details>)}</div>
      {page && page.total > page.limit && <div className="mt-2 flex items-center justify-between gap-3 text-xs"><button disabled={!offset || loading} onClick={() => setOffset(Math.max(0, offset - page.limit))}>Newer notices</button><span>{offset + 1}–{Math.min(offset + page.limit, page.total)} of {page.total}</span><button disabled={offset + page.limit >= page.total || loading} onClick={() => setOffset(offset + page.limit)}>Older notices</button></div>}
    </>}
  </aside>;
}

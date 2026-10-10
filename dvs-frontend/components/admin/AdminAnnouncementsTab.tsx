"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { TableSkeleton } from "@/components/Skeleton";
import { listAnnouncements, publishAnnouncement, withdrawAnnouncement, type AnnouncementPage, type Announcement } from "@/lib/services/admin-operations";
import { showToast } from "@/lib/toast";

export default function AdminAnnouncementsTab() {
  const [page, setPage] = useState<AnnouncementPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [expires, setExpires] = useState("");
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [withdraw, setWithdraw] = useState<Announcement | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setPage(await listAnnouncements(true, offset)); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not load announcements."); }
    finally { setLoading(false); }
  }, [offset]);
  useEffect(() => { void load(); }, [load]);

  function preparePublish(event: FormEvent) {
    event.preventDefault();
    if (expires && new Date(expires).getTime() <= Date.now()) { setError("Choose an expiry time in the future."); return; }
    setConfirmPublish(true);
  }
  async function publish() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      await publishAnnouncement({ title: title.trim(), body: body.trim(), expires_at: expires ? new Date(expires).toISOString() : null });
      setTitle(""); setBody(""); setExpires(""); setConfirmPublish(false);
      showToast("Announcement published to institution dashboards.", "success");
      if (offset) setOffset(0); else await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not publish announcement."); setConfirmPublish(false); }
    finally { setBusy(false); }
  }
  async function archive() {
    if (!withdraw || busy) return;
    setBusy(true); setError("");
    try { await withdrawAnnouncement(withdraw.id); setWithdraw(null); await load(); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not withdraw announcement."); setWithdraw(null); }
    finally { setBusy(false); }
  }
  return <div className="space-y-5">
    <div className="card">
      <h2 className="text-xl font-bold text-slate-900">Announcements</h2>
      <p className="mt-1 text-sm text-slate-600">Publish maintenance notices and updates to every institution dashboard.</p>
      <form onSubmit={preparePublish} className="mt-5 space-y-4">
        <div><label className="label" htmlFor="announcement-title">Title</label><input id="announcement-title" className="input" value={title} onChange={e => setTitle(e.target.value)} required minLength={3} maxLength={160} disabled={busy} /></div>
        <div><label className="label" htmlFor="announcement-body">Message</label><textarea id="announcement-body" className="input min-h-28" value={body} onChange={e => setBody(e.target.value)} required minLength={10} maxLength={5000} disabled={busy} /></div>
        <div><label className="label" htmlFor="announcement-expiry">Expires at (optional, your local time)</label><input id="announcement-expiry" type="datetime-local" className="input max-w-sm" value={expires} onChange={e => setExpires(e.target.value)} disabled={busy} /></div>
        <button className="btn btn-primary" disabled={busy || title.trim().length < 3 || body.trim().length < 10}>Review announcement</button>
      </form>
    </div>
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error} <button className="underline" onClick={() => void load()} disabled={loading}>Retry loading</button></div>}
    <div className="card space-y-4" aria-busy={loading}>
      <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">Published notices</h3><button className="btn btn-outline text-xs" disabled={loading || busy} onClick={() => void load()}>Refresh</button></div>
      {loading && <div role="status" aria-label="Loading announcements"><TableSkeleton rows={3} /></div>}
      {!loading && page?.total === 0 && <p className="text-sm text-slate-500">No announcements published yet.</p>}
      {page?.items.map(item => {
        const state = item.withdrawn_at ? "Withdrawn" : item.expires_at && new Date(item.expires_at).getTime() <= Date.now() ? "Expired" : "Published";
        return <article key={item.id} className="rounded-lg border border-slate-200 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3"><h4 className="font-semibold break-words">{item.title}</h4><span className="badge badge-slate">{state}</span></div>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{item.body}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><span>{new Date(item.created_at).toLocaleString()}{item.expires_at ? ` · Expires ${new Date(item.expires_at).toLocaleString()}` : " · No expiry"}</span>{state === "Published" && <button className="btn btn-outline text-xs" disabled={busy} onClick={() => setWithdraw(item)}>Withdraw</button>}</div>
        </article>;
      })}
      {page && page.total > page.limit && <div className="flex items-center justify-between"><button className="btn btn-outline" disabled={!offset || loading || busy} onClick={() => setOffset(Math.max(0, offset - page.limit))}>Previous</button><span className="text-sm">{offset + 1}–{Math.min(offset + page.limit, page.total)} of {page.total}</span><button className="btn btn-outline" disabled={offset + page.limit >= page.total || loading || busy} onClick={() => setOffset(offset + page.limit)}>Next</button></div>}
    </div>
    <ConfirmDialog open={confirmPublish} title="Publish to all institutions?" message={`“${title.trim()}” will appear on institution dashboards until it expires or you withdraw it.`} confirmLabel="Publish announcement" busy={busy} onConfirm={() => void publish()} onCancel={() => setConfirmPublish(false)} />
    <ConfirmDialog open={!!withdraw} title="Withdraw announcement?" message="The notice will leave institution dashboards. Its history will remain in this console." confirmLabel="Withdraw" busy={busy} onConfirm={() => void archive()} onCancel={() => setWithdraw(null)} />
  </div>;
}

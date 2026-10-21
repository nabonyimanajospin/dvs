"use client";

import { FormEvent, useState } from "react";
import { openSupportView, type SupportView } from "@/lib/services/admin-operations";

const label = (value: string) => value.replaceAll("_", " ");
const date = (value: string | null) => value ? new Date(value).toLocaleString() : "Not set";

export default function InstitutionSupportView({ institutionId }: { institutionId: string }) {
  const [view, setView] = useState<SupportView | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function open(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try { setView(await openSupportView(institutionId, reason.trim())); }
    catch (err) { setError(err instanceof Error ? err.message : "Could not open support view."); }
    finally { setBusy(false); }
  }
  return <section className="card space-y-4">
    <div><h2 className="text-lg font-bold text-slate-900">Institution support view</h2><p className="mt-1 text-sm text-slate-600">Inspect access, billing, settings and recent documents. Your administrator identity is retained and each inspection is recorded.</p></div>
    <form onSubmit={open} className="space-y-2"><label className="label" htmlFor="support-view-reason">Support reason</label><input id="support-view-reason" className="input" minLength={10} maxLength={500} required value={reason} disabled={busy} onChange={e => setReason(e.target.value)} placeholder="Describe the issue or support ticket" /><div className="flex gap-2"><button className="btn btn-primary" disabled={busy || reason.trim().length < 10}>{busy ? "Loading…" : view ? "Refresh support view" : "Open support view"}</button>{view && <button type="button" className="btn btn-outline" onClick={() => setView(null)} disabled={busy}>Close view</button>}</div></form>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {view && <div className="space-y-4">
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Read-only support view</strong><p>Snapshot captured {date(view.captured_at)}. Actions remain available in the administrator console.</p></div>
      <div><h3 className="font-semibold">Access checks</h3>{view.blockers.length ? <ul className="mt-2 list-disc pl-5 text-sm text-red-800">{view.blockers.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p className="mt-1 text-sm text-slate-600">No institution or trial blockers found. Individual user permissions and plan usage limits still apply.</p>}</div>
      <dl className="grid grid-cols-1 gap-4 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {[["Billing state", label(view.billing.status)], ["Payment state", label(view.billing.payment_status)], ["Assigned plan", view.billing.plan || "Not assigned"], ["Subscription ends", date(view.billing.period_end)], ["Complimentary access", view.billing.is_comped ? `Yes · ${view.billing.comp_end ? date(view.billing.comp_end) : "No expiry"}` : "No"], ["Trial ends", date(view.billing.trial_end)], ["Trial paused", view.billing.trial_paused ? "Yes" : "No"], ["Documents issued", `${view.billing.documents_issued} · Trial quota ${view.billing.trial_quota}`], ["Holder label", view.settings.holder_label]].map(([key, value]) => <div key={key}><dt className="text-xs text-slate-500">{key}</dt><dd className="mt-1 font-medium break-words">{value}</dd></div>)}
      </dl>
      <div><h3 className="font-semibold">Enabled sections</h3><p className="mt-1 text-sm text-slate-600">{[view.settings.has_students && "Participants", view.settings.has_courses && "Courses", view.settings.has_grades && "Grades", view.settings.allow_public_pdf && "Public PDF access"].filter(Boolean).join(" · ") || "No optional sections enabled"}</p></div>
      <div><h3 className="font-semibold">Document status</h3><div className="mt-2 flex flex-wrap gap-2">{Object.entries(view.document_counts).map(([status, count]) => <span key={status} className="badge badge-slate">{label(status)}: {count}</span>)}</div></div>
      <div><h3 className="font-semibold">Latest documents</h3>{!view.recent_documents.length ? <p className="mt-1 text-sm text-slate-500">No documents issued.</p> : <ul className="mt-2 divide-y divide-slate-100">{view.recent_documents.map(doc => <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><p className="font-medium break-all">{doc.id}</p><p className="text-slate-500">{doc.holder_name}</p></div><span className="badge badge-slate">{label(doc.status)}</span></li>)}</ul>}</div>
    </div>}
  </section>;
}

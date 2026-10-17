"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";
import {
  attachDocumentPdf,
  approveDocument,
  documentPageHref,
  listDocumentPage,
  revokeDocument,
  type DocumentListItem,
} from "@/lib/services/documents";
import { resolveApiBase } from "@/lib/api";
import { showToast } from "@/lib/toast";

const PAGE_SIZE = 50;

const STATUS_FILTERS: { value: "" | DocumentListItem["status"]; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "pending_approval", label: "Pending approval" },
  { value: "revoked", label: "Revoked" },
  { value: "disputed", label: "Disputed" },
  { value: "expired", label: "Expired" },
];

export default function DocumentsPage() {
  const { user: currentUser } = useDashboardAuth();
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  // Revoking is two steps on purpose: the reason, then a plain final warning. A stray click cannot revoke anything.
  const [revokeSure, setRevokeSure] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | DocumentListItem["status"]>("");
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [approving, setApproving] = useState<string | null>(null);
  const [attaching, setAttaching] = useState<string | null>(null);

  const loadDocuments = useCallback(async (q?: string, newOffset = 0, status?: "" | DocumentListItem["status"]) => {
    setLoading(true);
    setError(null);
    try {
      const page = await listDocumentPage({
        search: q,
        status: status || undefined,
        limit: PAGE_SIZE,
        offset: newOffset,
      });
      setDocuments(page.items);
      setTotal(page.total);
      setOffset(page.offset);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load documents.";
      setError(message);
      showToast(message, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  useEffect(() => {
    const timeout = setTimeout(() => { void loadDocuments(search, 0, statusFilter); }, 300);
    return () => clearTimeout(timeout);
  }, [search, statusFilter, loadDocuments]);

  async function handleApprove(publicDocumentId: string) {
    setApproving(publicDocumentId);
    try {
      await approveDocument(publicDocumentId);
      showToast("Document approved. The holder will receive access via their registered email.", "success");
      await loadDocuments(search, offset, statusFilter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    } finally {
      setApproving(null);
    }
  }

  async function handleAttachPdf(publicDocumentId: string, file: File | null) {
    if (!file) return;
    const looksLikePdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!looksLikePdf) {
      showToast("Please attach a PDF file.", "error");
      return;
    }
    setAttaching(publicDocumentId);
    try {
      await attachDocumentPdf(publicDocumentId, file);
      showToast("PDF attached. An institution admin can now approve and stamp it.", "success");
      await loadDocuments(search, offset, statusFilter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to attach PDF.", "error");
    } finally {
      setAttaching(null);
    }
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    if (!revokeReason.trim()) {
      showToast("Please enter a reason for revocation.", "error");
      return;
    }
    setRevoking(true);
    try {
      await revokeDocument(revokeTarget, revokeReason);
      showToast("Document revoked successfully.", "success");
      setRevokeTarget(null);
      setRevokeReason("");
      setRevokeSure(false);
      await loadDocuments(search, offset, statusFilter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to revoke.", "error");
    } finally {
      setRevoking(false);
    }
  }

  const effectiveRole = getEffectiveRole(currentUser);
  const canRevoke = effectiveRole === "institution_admin" || effectiveRole === "registrar";
  const canApprove = effectiveRole === "institution_admin";
  const canAttachPdf = effectiveRole === "institution_admin" || effectiveRole === "registrar";
  const statusFor = (status: DocumentListItem["status"]) =>
    status === "active" ? "VERIFIED" :
    status === "revoked" ? "REVOKED" :
    status === "disputed" ? "DISPUTED" :
    status === "pending_approval" ? "PENDING_APPROVAL" : "EXPIRED";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-6xl">
        <PageHeader
          title="Secured Documents"
          subtitle="Upload, stamp, approve, download, and manage every document your institution protects with DDVS."
          action={
            <div className="flex items-center gap-2">
              <Link href="/dashboard" className="btn btn-outline text-sm">← Dashboard</Link>
              <Link href="/dashboard/documents/new" className="btn btn-primary text-sm">Register One by One</Link>
              <Link href="/dashboard/documents/bulk" className="btn btn-outline text-sm border-brand-300 text-brand-700 hover:bg-brand-50">Bulk Register</Link>
            </div>
          }
        />

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            className="input sm:max-w-sm"
            placeholder="Search by name, department, type or document ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void loadDocuments(search, 0, statusFilter); }}
          />
          <select
            className="input sm:max-w-[200px]"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | DocumentListItem["status"])}
          >
            {STATUS_FILTERS.map((opt) => (
              <option key={opt.value || "all"} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          <button className="btn btn-primary" type="button" onClick={() => void loadDocuments(search, 0, statusFilter)}>
            Search
          </button>
          {(search || statusFilter) && (
            <button className="btn btn-outline" type="button" onClick={() => { setSearch(""); setStatusFilter(""); void loadDocuments("", 0, ""); }}>
              Clear
            </button>
          )}
        </div>

        {loading && <div className="mt-6"><TableSkeleton rows={6} /></div>}

        {!loading && !error && documents.length === 0 && (
          <EmptyState
            title="No documents registered yet"
            message="Upload the first certificate or official PDF so DDVS can add its secure stamp, QR code, and verification record."
            actionLabel="Upload Document"
            actionHref="/dashboard/documents/new"
          />
        )}

        {/* ── Mobile cards ── */}
        {!loading && !error && documents.length > 0 && (
          <div className="mt-6 space-y-3 sm:hidden">
            {documents.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={documentPageHref(item.public_document_id)} className="break-all font-mono text-xs font-semibold text-brand-700 underline decoration-dotted underline-offset-2 hover:text-brand-900">{item.public_document_id}</Link>
                    <p className="mt-2 text-sm font-semibold text-slate-900">{item.holder_name}</p>
                    <p className="mt-1 text-xs text-slate-500">{item.document_type} | {item.issue_year}</p>
                  </div>
                  <StatusBadge status={statusFor(item.status)} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {item.stamped_pdf_key && (
                    <a href={`${resolveApiBase()}/documents/${encodeURIComponent(item.public_document_id)}/download`} target="_blank" rel="noreferrer" className="btn btn-outline text-xs" download>PDF</a>
                  )}
                  {canAttachPdf && item.status === "pending_approval" && !item.has_source_file && (
                    <label className={`btn btn-outline text-xs ${attaching === item.public_document_id ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
                      {attaching === item.public_document_id ? "Attaching..." : "Attach PDF"}
                      <input
                        type="file"
                        accept="application/pdf"
                        className="hidden"
                        disabled={attaching === item.public_document_id}
                        onChange={(e) => void handleAttachPdf(item.public_document_id, e.target.files?.[0] || null)}
                      />
                    </label>
                  )}
                  {canApprove && item.status === "pending_approval" && item.has_source_file !== false && (
                    <button className="btn btn-primary text-xs" type="button" disabled={approving === item.public_document_id} onClick={() => void handleApprove(item.public_document_id)}>
                      {approving === item.public_document_id ? "Approving..." : "Approve"}
                    </button>
                  )}
                  {canRevoke && item.status === "active" && (
                    <button className="btn btn-outline border-red-300 text-xs text-red-600 hover:bg-red-50" type="button" onClick={() => { setRevokeSure(false); setRevokeTarget(item.public_document_id); }}>
                      Revoke
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── Desktop table ── */}
        {!loading && !error && documents.length > 0 && (
          <div className="mt-6 hidden overflow-x-auto sm:block">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="py-3 pr-4 font-medium text-slate-500">Document ID</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">Holder</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">Type</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">Year</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">Grade</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">Status</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">Registered</th>
                  <th className="py-3 pr-4 font-medium text-slate-500">PDF</th>
                  {(canRevoke || canApprove) && <th className="py-3 pr-4 font-medium text-slate-500">Action</th>}
                </tr>
              </thead>
              <tbody>
                {documents.map((item) => (
                  <Fragment key={item.id}>
                    <tr className="border-b border-slate-100 last:border-b-0">
                      <td className="py-3 pr-4 font-mono text-xs"><Link href={documentPageHref(item.public_document_id)} className="text-brand-700 underline decoration-dotted underline-offset-2 hover:text-brand-900">{item.public_document_id}</Link></td>
                      <td className="py-3 pr-4 text-slate-800">
                        {item.student_id ? (
                          <Link
                            href={`/dashboard/students/${item.student_id}`}
                            className="font-medium text-brand-700 hover:underline flex items-center gap-1"
                            title="View Student Profile"
                          >
                            <span>👤</span> {item.holder_name}
                          </Link>
                        ) : (
                          <span>{item.holder_name}</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-slate-800">{item.document_type}</td>
                      <td className="py-3 pr-4 text-slate-800">{item.issue_year}</td>
                      <td className="py-3 pr-4 text-slate-600">{item.grade_class || <span className="text-slate-400">—</span>}</td>
                      <td className="py-3 pr-4"><StatusBadge status={statusFor(item.status)} /></td>
                      <td className="py-3 pr-4 text-slate-500">{new Date(item.created_at).toLocaleDateString()}</td>
                      <td className="py-3 pr-4">
                        {item.stamped_pdf_key && (
                          <a href={`${resolveApiBase()}/documents/${encodeURIComponent(item.public_document_id)}/download`} target="_blank" rel="noreferrer" className="text-xs text-brand-700 underline" download>PDF</a>
                        )}
                        {item.status === "pending_approval" && !item.has_source_file && (
                          <span className="text-xs font-medium text-amber-700">Missing PDF</span>
                        )}
                      </td>
                      {(canRevoke || canApprove) && (
                        <td className="py-3 pr-4">
                          {item.status === "active" && canRevoke && (
                            <button className="btn btn-danger text-xs" type="button" onClick={() => { setRevokeSure(false); setRevokeTarget(item.public_document_id); }}>
                              Revoke
                            </button>
                          )}
                          {item.status === "pending_approval" && canAttachPdf && !item.has_source_file && (
                            <label className={`btn btn-outline text-xs ${attaching === item.public_document_id ? "pointer-events-none opacity-60" : "cursor-pointer"}`}>
                              {attaching === item.public_document_id ? "Attaching..." : "Attach PDF"}
                              <input
                                type="file"
                                accept="application/pdf"
                                className="hidden"
                                disabled={attaching === item.public_document_id}
                                onChange={(e) => void handleAttachPdf(item.public_document_id, e.target.files?.[0] || null)}
                              />
                            </label>
                          )}
                          {item.status === "pending_approval" && canApprove && item.has_source_file !== false && (
                            <button className="btn btn-primary text-xs" type="button" disabled={approving === item.public_document_id} onClick={() => void handleApprove(item.public_document_id)}>
                              {approving === item.public_document_id ? "Approving..." : "Approve"}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && total > 0 && (
          <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Showing {offset + 1}-{Math.min(offset + documents.length, total)} of {total} documents
            </span>
            <div className="flex gap-2">
              <button
                className="btn btn-outline text-xs"
                type="button"
                disabled={offset === 0}
                onClick={() => void loadDocuments(search, Math.max(0, offset - PAGE_SIZE), statusFilter)}
              >
                Previous
              </button>
              <button
                className="btn btn-outline text-xs"
                type="button"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => void loadDocuments(search, offset + PAGE_SIZE, statusFilter)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Revoke modal ── */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm" onClick={() => { setRevokeTarget(null); setRevokeReason(""); setRevokeSure(false); }}>
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-slate-200" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100">
                <svg className="h-5 w-5 text-red-600" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd"/></svg>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Revoke Document</h3>
                <p className="text-xs text-slate-500">This action is permanent</p>
              </div>
            </div>
            {!revokeSure ? (
              <>
                <p className="text-sm text-slate-700">
                  Revoking <span className="font-mono font-semibold text-slate-900">{revokeTarget}</span>. The reason will be permanently stored and shown publicly.
                </p>
                <textarea
                  className="input text-sm"
                  rows={3}
                  placeholder="Mandatory reason for revocation..."
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  autoFocus
                />
                <div className="flex justify-end gap-3">
                  <button className="btn btn-outline" type="button" onClick={() => { setRevokeTarget(null); setRevokeReason(""); setRevokeSure(false); }}>
                    Cancel
                  </button>
                  <button className="btn btn-danger" type="button" disabled={!revokeReason.trim()} onClick={() => setRevokeSure(true)}>
                    Continue
                  </button>
                </div>
              </>
            ) : (
              <>
                <div role="alert" className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                  <p className="font-bold">Are you sure? This cannot be undone.</p>
                  <ul className="list-disc space-y-1 pl-5">
                    <li>From this moment anyone who checks <span className="font-mono font-semibold">{revokeTarget}</span> will see <strong>Revoked</strong>, with your reason.</li>
                    <li>The holder loses the use of this document. To give them a correct one, you must issue a new document.</li>
                    <li>The action is recorded in the audit log with your name.</li>
                  </ul>
                  <p className="rounded bg-white/70 px-2 py-1 text-xs text-slate-700">Your reason: {revokeReason.trim()}</p>
                </div>
                <div className="flex justify-end gap-3">
                  <button className="btn btn-outline" type="button" disabled={revoking} onClick={() => setRevokeSure(false)}>
                    Go back
                  </button>
                  <button className="btn btn-danger" type="button" disabled={revoking} onClick={() => void handleRevoke()}>
                    {revoking ? "Revoking..." : "Yes, revoke this document"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
}

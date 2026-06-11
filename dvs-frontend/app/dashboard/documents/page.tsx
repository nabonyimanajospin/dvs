"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import ConfirmDialog from "@/components/ConfirmDialog";
import { resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { listDocumentPage, type DocumentListItem } from "@/lib/services/documents";
import { apiFetchWithAuth, API_BASE } from "@/lib/api";
import { showToast } from "@/lib/toast";

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };
const PAGE_SIZE = 50;

export default function DocumentsPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [approving, setApproving] = useState<string | null>(null);

  // PIN modal state
  const [pinModal, setPinModal] = useState<{ open: boolean; pin: string; docId: string }>({
    open: false, pin: "", docId: "",
  });

  async function loadDocuments(q?: string, newOffset = 0) {
    setLoading(true);
    setError(null);
    const user = await resolveCurrentUser();
    if (!user) {
      showToast("Please login.", "error");
      setLoading(false);
      return;
    }
    setCurrentUser(user);
    try {
      const page = await listDocumentPage({ search: q, limit: PAGE_SIZE, offset: newOffset });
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
  }

  useEffect(() => { void loadDocuments(); }, []);

  useEffect(() => {
    const timeout = setTimeout(() => { void loadDocuments(search, 0); }, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  async function handleApprove(publicDocumentId: string) {
    setApproving(publicDocumentId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; verification_pin?: string | null }>>(
        `/documents/${encodeURIComponent(publicDocumentId)}/approve`,
        { method: "POST" }
      );
      if (!res.success) throw new Error(res.error?.message || "Approval failed");
      const pin = res.data.verification_pin;
      if (pin) {
        setPinModal({ open: true, pin, docId: publicDocumentId });
      } else {
        showToast("Document approved successfully.", "success");
      }
      await loadDocuments(search, offset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    } finally {
      setApproving(null);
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
      const form = new FormData();
      form.append("reason", revokeReason.trim());
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/documents/${encodeURIComponent(revokeTarget)}/revoke`,
        { method: "POST", body: form }
      );
      if (!res.success) throw new Error(res.error?.message || "Revoke failed");
      showToast("Document revoked successfully.", "success");
      setRevokeTarget(null);
      setRevokeReason("");
      await loadDocuments(search, offset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to revoke.", "error");
    } finally {
      setRevoking(false);
    }
  }

  const canRevoke = currentUser?.role === "institution_admin" || currentUser?.role === "registrar";
  const canApprove = currentUser?.role === "institution_admin";
  const statusFor = (status: DocumentListItem["status"]) =>
    status === "active" ? "VERIFIED" :
    status === "revoked" ? "REVOKED" :
    status === "disputed" ? "DISPUTED" :
    status === "pending_approval" ? "PENDING_APPROVAL" : "EXPIRED";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-6xl">
        <PageHeader
          title="Registered Documents"
          subtitle="All documents your institution has registered in DDVS."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          <Link href="/dashboard/documents/new" className="btn btn-primary">Register Another</Link>
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            className="input sm:max-w-sm"
            placeholder="Search by name, department, type or document ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void loadDocuments(search); }}
          />
          <button className="btn btn-primary" type="button" onClick={() => void loadDocuments(search, 0)}>
            Search
          </button>
          {search && (
            <button className="btn btn-outline" type="button" onClick={() => { setSearch(""); void loadDocuments("", 0); }}>
              Clear
            </button>
          )}
        </div>

        {loading && <div className="mt-6"><TableSkeleton rows={6} /></div>}

        {!loading && !error && documents.length === 0 && (
          <EmptyState
            icon="📄"
            title="No documents registered yet"
            message="Register a document to generate its secure Document ID, QR code, and verification record."
            actionLabel="Register Document"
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
                    <p className="break-all font-mono text-xs font-semibold text-slate-700">{item.public_document_id}</p>
                    <p className="mt-2 text-sm font-semibold text-slate-900">{item.holder_name}</p>
                    <p className="mt-1 text-xs text-slate-500">{item.document_type} | {item.issue_year}</p>
                  </div>
                  <StatusBadge status={statusFor(item.status)} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {item.stamped_pdf_key && (
                    <a href={`${API_BASE}/documents/${encodeURIComponent(item.public_document_id)}/download`} target="_blank" rel="noreferrer" className="btn btn-outline text-xs" download>PDF</a>
                  )}
                  {canApprove && item.status === "pending_approval" && (
                    <button className="btn btn-primary text-xs" type="button" disabled={approving === item.public_document_id} onClick={() => void handleApprove(item.public_document_id)}>
                      {approving === item.public_document_id ? "Approving..." : "Approve"}
                    </button>
                  )}
                  {canRevoke && item.status === "active" && (
                    <button className="btn btn-outline border-red-300 text-xs text-red-600 hover:bg-red-50" type="button" onClick={() => setRevokeTarget(item.public_document_id)}>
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
                      <td className="py-3 pr-4 font-mono text-xs text-slate-700">{item.public_document_id}</td>
                      <td className="py-3 pr-4 text-slate-800">{item.holder_name}</td>
                      <td className="py-3 pr-4 text-slate-800">{item.document_type}</td>
                      <td className="py-3 pr-4 text-slate-800">{item.issue_year}</td>
                      <td className="py-3 pr-4 text-slate-600">{item.grade_class || <span className="text-slate-400">—</span>}</td>
                      <td className="py-3 pr-4"><StatusBadge status={statusFor(item.status)} /></td>
                      <td className="py-3 pr-4 text-slate-500">{new Date(item.created_at).toLocaleDateString()}</td>
                      <td className="py-3 pr-4">
                        {item.stamped_pdf_key && (
                          <a href={`${API_BASE}/documents/${encodeURIComponent(item.public_document_id)}/download`} target="_blank" rel="noreferrer" className="text-xs text-brand-700 underline" download>PDF</a>
                        )}
                      </td>
                      {(canRevoke || canApprove) && (
                        <td className="py-3 pr-4">
                          {item.status === "active" && canRevoke && (
                            <button className="btn btn-outline border-red-300 text-xs text-red-600 hover:bg-red-50" type="button" onClick={() => setRevokeTarget(item.public_document_id)}>
                              Revoke
                            </button>
                          )}
                          {item.status === "pending_approval" && canApprove && (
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
                onClick={() => void loadDocuments(search, Math.max(0, offset - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                className="btn btn-outline text-xs"
                type="button"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => void loadDocuments(search, offset + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Revoke modal ── */}
      {revokeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" onClick={() => { setRevokeTarget(null); setRevokeReason(""); }}>
          <div className="card w-full max-w-md space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-red-800">Revoke Document</h3>
            <p className="text-sm text-slate-700">
              You are about to revoke <span className="font-mono font-semibold">{revokeTarget}</span>.
            </p>
            <p className="text-xs text-slate-500">
              The reason will be permanently stored and shown publicly to anyone who verifies this document.
            </p>
            <textarea
              className="input text-sm"
              rows={3}
              placeholder="Enter mandatory reason for revocation..."
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              autoFocus
            />
            <div className="flex justify-end gap-3">
              <button className="btn btn-outline" type="button" onClick={() => { setRevokeTarget(null); setRevokeReason(""); }}>
                Cancel
              </button>
              <button className="btn bg-red-600 text-white hover:bg-red-700 border-red-600" type="button" disabled={revoking || !revokeReason.trim()} onClick={() => void handleRevoke()}>
                {revoking ? "Revoking..." : "Confirm Revoke"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── PIN modal (shown after approve) ── */}
      {pinModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card w-full max-w-sm space-y-4 shadow-2xl text-center">
            <div className="text-3xl">✅</div>
            <h3 className="text-lg font-bold text-green-800">Document Approved</h3>
            <p className="text-sm text-slate-600">
              Document <span className="font-mono font-semibold">{pinModal.docId}</span> is now active.
            </p>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700 mb-2">Verification PIN</p>
              <p className="font-mono text-3xl font-bold tracking-widest text-amber-900">{pinModal.pin}</p>
              <p className="mt-2 text-xs text-amber-700">
                Write this down immediately. It unlocks the detailed transcript on the public verification page.
                It will <strong>not</strong> be shown again.
              </p>
            </div>
            <button className="btn btn-primary w-full" type="button" onClick={() => setPinModal({ open: false, pin: "", docId: "" })}>
              I have noted the PIN
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

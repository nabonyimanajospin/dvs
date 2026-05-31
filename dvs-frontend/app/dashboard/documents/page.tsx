"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import { resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { listDocuments, type DocumentListItem } from "@/lib/services/documents";
import { apiFetchWithAuth, BACKEND_ORIGIN } from "@/lib/api";
import { showToast } from "@/lib/toast";

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export default function DocumentsPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  async function loadDocuments(q?: string) {
    setLoading(true);
    setError(null);
    const user = await resolveCurrentUser();
    if (!user) {
      const message = "Please login.";
      setError(message);
      showToast(message, "error");
      setLoading(false);
      return;
    }
    setCurrentUser(user);
    try {
      setDocuments(await listDocuments(q));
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
    const timeout = setTimeout(() => {
      void loadDocuments(search);
    }, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  async function handleRevoke(publicDocumentId: string) {
    if (!revokeReason.trim()) {
      showToast("Please enter a reason for revocation.", "error");
      return;
    }
    setRevoking(publicDocumentId);
    try {
      const form = new FormData();
      form.append("reason", revokeReason.trim());
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/documents/${encodeURIComponent(publicDocumentId)}/revoke`,
        { method: "POST", body: form }
      );
      if (!res.success) throw new Error(res.error?.message || "Revoke failed");
      showToast("Document revoked successfully.", "success");
      setRevokeTarget(null);
      setRevokeReason("");
      await loadDocuments();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to revoke.", "error");
    } finally {
      setRevoking(null);
    }
  }

  const canRevoke = currentUser?.role === "institution_admin" || currentUser?.role === "registrar";
  const statusFor = (status: DocumentListItem["status"]) =>
    status === "active" ? "VERIFIED" :
    status === "revoked" ? "REVOKED" :
    status === "disputed" ? "DISPUTED" : "EXPIRED";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-6xl">
        <PageHeader
          title="Registered Documents"
          subtitle="All documents your institution has registered in DVS."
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
          <button
            className="btn btn-primary"
            type="button"
            onClick={() => void loadDocuments(search)}
          >
            Search
          </button>
          {search && (
            <button
              className="btn btn-outline"
              type="button"
              onClick={() => { setSearch(""); void loadDocuments(""); }}
            >
              Clear
            </button>
          )}
        </div>

        {loading && (
          <div className="mt-6">
            <TableSkeleton rows={6} />
          </div>
        )}

        {!loading && !error && documents.length === 0 && (
          <EmptyState
            icon="📄"
            title="No documents registered yet"
            message="Register a document to generate its secure Document ID, QR code, and verification record."
            actionLabel="Register Document"
            actionHref="/dashboard/documents/new"
          />
        )}

        {!loading && !error && documents.length > 0 && (
          <div className="mt-6 space-y-3 sm:hidden">
            {documents.map((item) => (
              <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-all font-mono text-xs font-semibold text-slate-700">{item.public_document_id}</p>
                    <p className="mt-2 text-sm font-semibold text-slate-900">{item.holder_name}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {item.document_type} | {item.issue_year}
                    </p>
                  </div>
                  <StatusBadge status={statusFor(item.status)} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {item.stamped_pdf_key && (
                    <a
                      href={`${BACKEND_ORIGIN}/assets/stamped/${item.stamped_pdf_key}`}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-outline text-xs"
                      download
                    >
                      PDF
                    </a>
                  )}
                  {canRevoke && item.status === "active" && (
                    <button
                      className="btn btn-outline border-red-300 text-xs text-red-600 hover:bg-red-50"
                      type="button"
                      onClick={() => setRevokeTarget(item.public_document_id)}
                    >
                      Revoke
                    </button>
                  )}
                </div>
                {revokeTarget === item.public_document_id && (
                  <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3">
                    <p className="text-sm font-medium text-red-800">
                      You are about to revoke this document.
                    </p>
                    <p className="mt-1 text-xs text-red-700">
                      The reason will be permanently stored and shown publicly.
                    </p>
                    <textarea
                      className="input mt-3 text-sm"
                      rows={3}
                      placeholder="Enter mandatory reason for revocation..."
                      value={revokeReason}
                      onChange={(e) => setRevokeReason(e.target.value)}
                    />
                    <div className="mt-3 flex gap-2">
                      <button
                        className="btn btn-primary bg-red-600 text-sm hover:bg-red-700"
                        type="button"
                        disabled={revoking === item.public_document_id}
                        onClick={() => void handleRevoke(item.public_document_id)}
                      >
                        {revoking === item.public_document_id ? "Revoking..." : "Confirm"}
                      </button>
                      <button
                        className="btn btn-outline text-sm"
                        type="button"
                        onClick={() => { setRevokeTarget(null); setRevokeReason(""); }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {!loading && !error && documents.length > 0 && (
          <div className="mt-6 hidden overflow-x-auto sm:block">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr>
                  <th>Document ID</th>
                  <th>Holder</th>
                  <th>Type</th>
                  <th>Year</th>
                  <th>Grade</th>
                  <th>Status</th>
                  <th>Registered</th>
                  <th>PDF</th>
                  {canRevoke && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {documents.map((item) => (
                  <Fragment key={item.id}>
                    <tr>
                      <td className="font-mono text-xs">{item.public_document_id}</td>
                      <td>{item.holder_name}</td>
                      <td>{item.document_type}</td>
                      <td>{item.issue_year}</td>
                      <td>{item.grade_class || <span className="text-slate-400">-</span>}</td>
                      <td><StatusBadge status={statusFor(item.status)} /></td>
                      <td className="text-slate-500">{new Date(item.created_at).toLocaleDateString()}</td>
                      <td>
                        {item.stamped_pdf_key && (
                          <a
                            href={`${BACKEND_ORIGIN}/assets/stamped/${item.stamped_pdf_key}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-brand-700 underline"
                            download
                          >
                            PDF
                          </a>
                        )}
                      </td>
                      {canRevoke && (
                        <td>
                          {item.status === "active" && (
                            <button
                              className="btn btn-outline border-red-300 text-xs text-red-600 hover:bg-red-50"
                              type="button"
                              onClick={() => setRevokeTarget(item.public_document_id)}
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                    {revokeTarget === item.public_document_id && (
                      <tr key={`${item.id}-revoke`}>
                        <td colSpan={canRevoke ? 9 : 8} className="bg-red-50 px-4 py-3">
                          <p className="mb-2 text-sm font-medium text-red-800">
                            You are about to revoke: <span className="font-mono">{item.public_document_id}</span>
                          </p>
                          <p className="mb-2 text-xs text-red-700">
                            The reason will be permanently stored and shown publicly to anyone who verifies this document.
                          </p>
                          <textarea
                            className="input mb-2 text-sm"
                            rows={2}
                            placeholder="Enter mandatory reason for revocation..."
                            value={revokeReason}
                            onChange={(e) => setRevokeReason(e.target.value)}
                          />
                          <div className="flex gap-2">
                            <button
                              className="btn btn-primary bg-red-600 text-sm hover:bg-red-700"
                              type="button"
                              disabled={revoking === item.public_document_id}
                              onClick={() => void handleRevoke(item.public_document_id)}
                            >
                              {revoking === item.public_document_id ? "Revoking..." : "Confirm Revoke"}
                            </button>
                            <button
                              className="btn btn-outline text-sm"
                              type="button"
                              onClick={() => { setRevokeTarget(null); setRevokeReason(""); }}
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

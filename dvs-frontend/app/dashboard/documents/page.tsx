"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import { resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { listDocuments, type DocumentListItem } from "@/lib/services/documents";
import { apiFetchWithAuth, BACKEND_ORIGIN } from "@/lib/api";

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export default function DocumentsPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  async function loadDocuments(q?: string) {
    setLoading(true);
    setError(null);
    const user = await resolveCurrentUser();
    if (!user) { setError("Please login."); setLoading(false); return; }
    setCurrentUser(user);
    try {
      setDocuments(await listDocuments(q));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load documents.");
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
    if (!revokeReason.trim()) { setMessage("Please enter a reason for revocation."); return; }
    setRevoking(publicDocumentId);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("reason", revokeReason.trim());
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/documents/${encodeURIComponent(publicDocumentId)}/revoke`,
        { method: "POST", body: form }
      );
      if (!res.success) throw new Error(res.error?.message || "Revoke failed");
      setMessage("Document revoked successfully.");
      setRevokeTarget(null);
      setRevokeReason("");
      await loadDocuments();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to revoke.");
    } finally {
      setRevoking(null);
    }
  }

  const canRevoke = currentUser?.role === "institution_admin" || currentUser?.role === "registrar";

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

        {/* Search */}
        <div className="mt-4 flex gap-2">
          <input
            className="input max-w-sm"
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

        {message && (
          <div className={`mt-4 rounded-xl border p-3 text-sm ${message.includes("success") ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-800"}`}>
            {message}
          </div>
        )}

        {loading && <p className="mt-4 text-sm text-slate-500">Loading...</p>}
        {error && <p className="mt-4 text-sm text-red-700">{error}</p>}

        {!loading && !error && documents.length === 0 && (
          <p className="mt-4 text-sm text-slate-500">No documents registered yet.</p>
        )}

        {!loading && !error && documents.length > 0 && (
          <div className="mt-6 overflow-x-auto">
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
                      <td>{item.grade_class || <span className="text-slate-400">—</span>}</td>
                      <td>
                        <StatusBadge status={
                          item.status === "active" ? "VERIFIED" :
                          item.status === "revoked" ? "REVOKED" :
                          item.status === "disputed" ? "DISPUTED" : "EXPIRED"
                        } />
                      </td>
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
                            ⬇ PDF
                          </a>
                        )}
                      </td>
                      {canRevoke && (
                        <td>
                          {item.status === "active" && (
                            <button
                              className="btn btn-outline text-xs text-red-600 border-red-300 hover:bg-red-50"
                              type="button"
                              onClick={() => { setRevokeTarget(item.public_document_id); setMessage(null); }}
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
                              className="btn btn-primary bg-red-600 hover:bg-red-700 text-sm"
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

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { apiFetchWithAuth } from "@/lib/api";
import { listDocumentPage, type DocumentListItem } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export default function PendingDocumentsPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const [docs, setDocs] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  async function loadPending() {
    setLoading(true);
    if (currentUser.role !== "institution_admin" && currentUser.role !== "registrar" && currentUser.role !== "auditor") {
      router.replace("/dashboard");
      return;
    }
    try {
      const page = await listDocumentPage({ status: "pending_approval", limit: 100, offset: 0 });
      const sorted = [...page.items].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setDocs(sorted);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load pending documents.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void loadPending(); }, []);

  async function handleApprove(publicDocumentId: string) {
    setApprovingId(publicDocumentId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(
        `/documents/${encodeURIComponent(publicDocumentId)}/approve`,
        { method: "POST" }
      );
      if (!res.success) throw new Error(res.error?.message || "Approval failed");
      showToast("Document approved. The holder will receive access via their registered email.", "success");
      await loadPending();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    } finally {
      setApprovingId(null);
    }
  }

  const canApprove = currentUser?.role === "institution_admin";
  const pendingCount = docs.length;
  const newestDoc = docs[0];

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Pending Approvals"
          subtitle={
            canApprove
              ? "Documents submitted by registrars waiting for your approval."
              : "Documents you have submitted that are waiting for Institution Admin approval."
          }
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          <Link href="/dashboard/documents" className="btn btn-outline">All Documents</Link>
        </div>

        {canApprove && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
            When you approve a document, it gets cryptographically signed and a QR code is generated. The holder will be notified via their registered email and can unlock full details using a one-time code.
          </div>
        )}

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Queue</p>
            <p className="mt-2 text-lg font-semibold text-slate-900">{pendingCount}</p>
            <p className="text-xs text-slate-500">documents waiting to be reviewed</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Newest</p>
            <p className="mt-2 text-sm font-semibold text-slate-900">{newestDoc ? newestDoc.public_document_id : "—"}</p>
            <p className="text-xs text-slate-500">most recent submission in the queue</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Review flow</p>
            <p className="mt-2 text-sm font-semibold text-slate-900">Approve once</p>
            <p className="text-xs text-slate-500">the document becomes active and public verification works</p>
          </div>
        </div>

        {!canApprove && (
          <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-700">
            These documents are waiting for your Institution Admin to review and approve them. You will be notified once approved.
          </div>
        )}

        {loading && <div className="mt-6"><TableSkeleton rows={4} /></div>}

        {!loading && docs.length === 0 && (
          <EmptyState
            icon="✅"
            title="No pending documents"
            message={
              canApprove
                ? "All submitted documents have been reviewed. Nothing is waiting for your approval."
                : "You have no documents currently waiting for approval."
            }
          />
        )}

        {!loading && docs.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">Document ID</th>
                  <th className="py-3 pr-4 font-medium">Holder</th>
                  <th className="py-3 pr-4 font-medium">Type</th>
                  <th className="py-3 pr-4 font-medium">Department</th>
                  <th className="py-3 pr-4 font-medium">Year</th>
                  <th className="py-3 pr-4 font-medium">Grade</th>
                  <th className="py-3 pr-4 font-medium">Submitted</th>
                  {canApprove && <th className="py-3 pr-4 font-medium">Action</th>}
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => (
                  <tr key={doc.id} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-700">{doc.public_document_id}</td>
                    <td className="py-3 pr-4 font-medium text-slate-800">{doc.holder_name}</td>
                    <td className="py-3 pr-4 text-slate-600">{doc.document_type}</td>
                    <td className="py-3 pr-4 text-slate-600">{doc.department}</td>
                    <td className="py-3 pr-4 text-slate-600">{doc.issue_year}</td>
                    <td className="py-3 pr-4 text-slate-500">{doc.grade_class ?? <span className="text-slate-400">—</span>}</td>
                    <td className="py-3 pr-4 text-slate-500">{new Date(doc.created_at).toLocaleDateString()}</td>
                    {canApprove && (
                      <td className="py-3 pr-4">
                        <button
                          type="button"
                          className="btn btn-primary text-xs"
                          disabled={approvingId === doc.public_document_id}
                          onClick={() => void handleApprove(doc.public_document_id)}
                        >
                          {approvingId === doc.public_document_id ? "Approving..." : "Approve"}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import { resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

type PendingDoc = {
  id: string;
  public_document_id: string;
  holder_name: string;
  document_type: string;
  department: string;
  issue_year: number;
  grade_class: string | null;
  created_at: string;
  status: string;
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

export default function PendingDocumentsPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [docs, setDocs] = useState<PendingDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [pinModal, setPinModal] = useState<{ open: boolean; pin: string; docId: string }>({ open: false, pin: "", docId: "" });

  async function loadPending() {
    setLoading(true);
    const user = await resolveCurrentUser();
    if (!user || (user.role !== "institution_admin" && user.role !== "registrar" && user.role !== "auditor")) {
      router.replace("/dashboard");
      return;
    }
    setCurrentUser(user);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<PendingDoc[]>>("/documents");
      if (res.success) {
        setDocs(res.data.filter((d) => d.status === "pending_approval"));
      }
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
      await loadPending();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    } finally {
      setApprovingId(null);
    }
  }

  const canApprove = currentUser?.role === "institution_admin";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Pending Approvals"
          subtitle={
            canApprove
              ? "Documents submitted by registrars waiting for your approval."
              : "Documents you have submitted that are waiting for institution admin approval."
          }
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          <Link href="/dashboard/documents" className="btn btn-outline">All Documents</Link>
        </div>

        {canApprove && (
          <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs text-blue-700">
            When you approve a document, it gets cryptographically signed and a QR code is generated. A verification PIN is shown only once — save it immediately.
          </div>
        )}

        {!canApprove && (
          <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-700">
            These documents are waiting for your institution admin to review and approve them. You will be notified once approved.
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

      {pinModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="card w-full max-w-sm space-y-4 shadow-2xl text-center">
            <div className="text-3xl">✅</div>
            <h3 className="text-lg font-bold text-green-800">Document Approved</h3>
            <p className="text-sm text-slate-600">
              Document <span className="font-mono font-semibold">{pinModal.docId}</span> is now active and signed.
            </p>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-700 mb-2">Verification PIN</p>
              <p className="font-mono text-3xl font-bold tracking-widest text-amber-900">{pinModal.pin}</p>
              <p className="mt-2 text-xs text-amber-700">
                Write this down immediately. It unlocks the detailed transcript on the public verification page.
                <strong> It will not be shown again.</strong>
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

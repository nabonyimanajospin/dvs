"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import { canRegisterDocuments, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { listDocuments, type DocumentListItem } from "@/lib/services/documents";

export default function DashboardPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      setError(null);

      const user = await resolveCurrentUser();
      if (!user) {
        setError("Please login to view your dashboard.");
        setLoading(false);
        return;
      }

      setCurrentUser(user);

      try {
        const rows = await listDocuments();
        setDocuments(rows);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load dashboard data.");
      } finally {
        setLoading(false);
      }
    }

    void loadDashboard();
  }, []);

  const activeCount = documents.filter((item) => item.status === "active").length;
  const revokedCount = documents.filter((item) => item.status === "revoked").length;
  const disputedCount = documents.filter((item) => item.status === "disputed").length;
  const recentDocuments = documents.slice(0, 5);
  const isAuditor = currentUser?.role === "auditor";

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="card">
          <PageHeader
            title="Institution Dashboard"
            subtitle="A simple pilot dashboard for monitoring registered documents and quick next actions."
          />
          {loading && <p className="mt-4 text-sm text-slate-600">Loading dashboard data...</p>}
          {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
          {!loading && currentUser && (
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Role</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{currentUser.role.replace("_", " ")}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Active Documents</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{activeCount}</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Revoked Documents</p>
                <p className="mt-2 text-lg font-semibold text-slate-900">{revokedCount}</p>
              </div>
              {isAuditor && (
                <div className="rounded-lg border border-orange-200 bg-orange-50 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-orange-500">Disputed Documents</p>
                  <p className="mt-2 text-lg font-semibold text-orange-900">{disputedCount}</p>
                </div>
              )}
            </div>
          )}
          {!loading && currentUser && (
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/dashboard/documents" className="btn btn-outline">
                View Registered Documents
              </Link>
              {canRegisterDocuments(currentUser.role) && (
                <Link href="/dashboard/documents/new" className="btn btn-primary">
                  Register New Document
                </Link>
              )}
              {canRegisterDocuments(currentUser.role) && (
                <Link href="/dashboard/documents/bulk" className="btn btn-outline">
                  Bulk Register
                </Link>
              )}
              {isAuditor && (
                <div className="mt-2 w-full rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-700">
                  You have read-only access. You can view all documents but cannot register or revoke.
                </div>
              )}
            </div>
          )}
        </div>

        {!loading && currentUser && (
          <div className="card">
            <PageHeader title="Recent Documents" subtitle="Latest records registered by your institution." />
            {recentDocuments.length === 0 ? (
              <p className="mt-4 text-sm text-slate-600">
                No documents have been registered yet. Start with your first trusted document record.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 pr-4 font-medium">Document ID</th>
                      <th className="py-3 pr-4 font-medium">Holder</th>
                      <th className="py-3 pr-4 font-medium">Type</th>
                      <th className="py-3 pr-4 font-medium">Grade</th>
                      <th className="py-3 pr-4 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentDocuments.map((item) => (
                      <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-3 pr-4 font-mono text-xs text-slate-700">{item.public_document_id}</td>
                        <td className="py-3 pr-4 text-slate-800">{item.holder_name}</td>
                        <td className="py-3 pr-4 text-slate-800">{item.document_type}</td>
                        <td className="py-3 pr-4 text-slate-800">{item.grade_class ?? <span className="text-slate-400">—</span>}</td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={item.status === "active" ? "VALID" : "REVOKED"} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

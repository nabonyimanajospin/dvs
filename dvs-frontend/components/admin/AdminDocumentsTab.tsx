"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import StatusBadge from "@/components/StatusBadge";
import { TableSkeleton } from "@/components/Skeleton";
import { listAdminGlobalDocuments, type AdminGlobalDocumentItem } from "@/lib/services/admin";
import { showToast } from "@/lib/toast";

const PAGE_SIZE = 50;

const DOCUMENT_TYPES = [
  { value: "", label: "All Document Types" },
  { value: "DEG", label: "Degree (DEG)" },
  { value: "TRN", label: "Training (TRN)" },
  { value: "CRS", label: "Course (CRS)" },
  { value: "LIC", label: "License (LIC)" },
  { value: "CRT", label: "Certificate (CRT)" },
];

const STATUSES = [
  { value: "", label: "All Statuses" },
  { value: "active", label: "Active" },
  { value: "pending_approval", label: "Pending Approval" },
  { value: "revoked", label: "Revoked" },
  { value: "disputed", label: "Disputed" },
  { value: "expired", label: "Expired" },
];

export default function AdminDocumentsTab() {
  const [documents, setDocuments] = useState<AdminGlobalDocumentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  async function loadData(newOffset = offset) {
    setLoading(true);
    try {
      const page = await listAdminGlobalDocuments({
        search,
        status: statusFilter,
        document_type: typeFilter,
        limit: PAGE_SIZE,
        offset: newOffset,
      });
      setDocuments(page.items);
      setTotal(page.total);
      setOffset(page.offset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load global documents.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData(0);
  }, [search, statusFilter, typeFilter]);

  const statusFor = (statusStr: string) =>
    statusStr === "active" ? "VERIFIED" :
    statusStr === "revoked" ? "REVOKED" :
    statusStr === "disputed" ? "DISPUTED" :
    statusStr === "pending_approval" ? "PENDING_APPROVAL" : "EXPIRED";

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Global Cross-Institution Document Explorer</h2>
          <p className="text-xs text-slate-500">Search and inspect all registered credentials across every institution on DDVS.</p>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200">
          <span>Total Platform Documents:</span>
          <span className="font-bold text-brand-700">{total}</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid gap-3 sm:grid-cols-4">
        <input
          type="text"
          className="input sm:col-span-2"
          placeholder="Search by Document ID, holder name, department, or institution..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          {STATUSES.map((s) => (
            <option key={s.value || "all"} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select
          className="input"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          {DOCUMENT_TYPES.map((t) => (
            <option key={t.value || "all"} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <TableSkeleton rows={6} />
      ) : documents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
          No documents found matching your filter criteria.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
              <tr>
                <th className="py-3 px-3">Document ID</th>
                <th className="py-3 px-3">Institution</th>
                <th className="py-3 px-3">Holder Name</th>
                <th className="py-3 px-3">Type & Dept</th>
                <th className="py-3 px-3">Year</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Registered</th>
                <th className="py-3 px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {documents.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{doc.public_document_id}</td>
                  <td className="py-2.5 px-3">
                    <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-xs font-semibold text-brand-800 border border-brand-200">
                      {doc.institution_name}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-medium text-slate-800">{doc.holder_name}</td>
                  <td className="py-2.5 px-3 text-slate-600">
                    {doc.document_type} <span className="text-slate-400">({doc.department})</span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{doc.issue_year}</td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={statusFor(doc.status)} />
                  </td>
                  <td className="py-2.5 px-3 text-slate-500">{new Date(doc.created_at).toLocaleDateString()}</td>
                  <td className="py-2.5 px-3">
                    <Link
                      href={`/verify/${encodeURIComponent(doc.public_document_id)}`}
                      target="_blank"
                      className="font-semibold text-brand-700 underline hover:text-brand-900"
                    >
                      Verify Link ↗
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {!loading && total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500">
          <span>
            Showing {offset + 1}-{Math.min(offset + documents.length, total)} of {total} documents
          </span>
          <div className="flex gap-2">
            <button
              className="btn btn-outline text-xs"
              disabled={offset === 0}
              onClick={() => void loadData(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <button
              className="btn btn-outline text-xs"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => void loadData(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

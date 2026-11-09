"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import AdminActionDialog from "@/components/admin/AdminActionDialog";
import StatusBadge from "@/components/StatusBadge";
import { TableSkeleton } from "@/components/Skeleton";
import { adminForceApproveDocument, adminRevokeDocument, listAdminGlobalDocuments, type AdminGlobalDocumentItem } from "@/lib/services/admin";
import { showToast } from "@/lib/toast";

const PAGE_SIZE = 50;

const DOCUMENT_TYPES = [
  { value: "", label: "All Document Types" },
  { value: "DEG", label: "Degree (DEG)" },
  { value: "TRN", label: "Training (TRN)" },
  { value: "CRS", label: "Course (CRS)" },
  { value: "LIC", label: "License (LIC)" },
  { value: "CRT", label: "Certificate (CRT)" },
  { value: "DIP", label: "Diploma (DIP)" },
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
  const searchParams = useSearchParams();
  const linkedSearch = searchParams.get("q") ?? "";
  const [search, setSearch] = useState(linkedSearch);
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");

  const [debouncedSearch, setDebouncedSearch] = useState(linkedSearch);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [action, setAction] = useState<{ type: "revoke" | "approve"; document: AdminGlobalDocumentItem } | null>(null);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    const timeout = setTimeout(() => { setDebouncedSearch(search); setOffset(0); }, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  // A new search from the console search box, while this list is already open.
  useEffect(() => {
    if (linkedSearch) setSearch(linkedSearch);
  }, [linkedSearch]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError("");
    listAdminGlobalDocuments({ search: debouncedSearch, status: statusFilter, document_type: typeFilter, limit: PAGE_SIZE, offset })
      .then((page) => {
        if (!current) return;
        if (offset > 0 && page.items.length === 0) {
          setOffset(Math.max(0, Math.ceil(page.total / PAGE_SIZE) * PAGE_SIZE - PAGE_SIZE));
          return;
        }
        setDocuments(page.items);
        setTotal(page.total);
      })
      .catch((error) => {
        if (current) setLoadError(error instanceof Error ? error.message : "Failed to load documents. Please try again.");
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [debouncedSearch, statusFilter, typeFilter, offset, refreshKey]);

  function openAction(type: "revoke" | "approve", document: AdminGlobalDocumentItem) {
    setReason("");
    setActionError("");
    setAction({ type, document });
  }

  async function submitAction() {
    if (!action || submitting) return;
    if (reason.trim().length < 3) {
      setActionError("Enter a reason of at least 3 characters for the audit log.");
      return;
    }
    setSubmitting(true);
    setActionError("");
    try {
      if (action.type === "revoke") await adminRevokeDocument(action.document.public_document_id, reason.trim());
      else await adminForceApproveDocument(action.document.public_document_id, reason.trim());
      showToast(`Document ${action.document.public_document_id} ${action.type === "revoke" ? "revoked" : "approved"}.`, "success");
      setAction(null);
      setRefreshKey((value) => value + 1);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The document could not be updated. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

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
          <h2 className="text-lg font-bold text-slate-900">Documents across institutions</h2>
          <p className="text-xs text-slate-500">Search and inspect all registered credentials across every institution on DDVS.</p>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200">
          <span>Matching documents:</span>
          <span className="font-bold text-brand-700">{total}</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <input
          type="search"
          aria-label="Search documents"
          className="input sm:col-span-2"
          placeholder="Search by Document ID, holder name, department, or institution..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input"
          aria-label="Filter by document status"
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value); setOffset(0); }}
        >
          {STATUSES.map((s) => (
            <option key={s.value || "all"} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select
          className="input"
          aria-label="Filter by document type"
          value={typeFilter}
          onChange={(e) => { setTypeFilter(e.target.value); setOffset(0); }}
        >
          {DOCUMENT_TYPES.map((t) => (
            <option key={t.value || "all"} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      {loadError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{loadError}</p>
          <button type="button" className="btn btn-outline mt-3" onClick={() => setRefreshKey((value) => value + 1)}>Try again</button>
        </div>
      ) : loading ? (
        <TableSkeleton rows={6} />
      ) : documents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
          No documents found matching your filter criteria.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="table-stack min-w-full text-left text-xs">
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
                  <td data-label="Document ID" className="py-2.5 px-3 font-mono font-bold text-slate-900">{doc.public_document_id}</td>
                  <td data-label="Institution" className="py-2.5 px-3">
                    <Link href={`/admin/institutions/${doc.institution_id}`} className="tap font-semibold text-brand-700 hover:underline">
                      {doc.institution_name}
                    </Link>
                  </td>
                  <td data-label="Holder" className="py-2.5 px-3 font-medium text-slate-800">{doc.holder_name}</td>
                  <td data-label="Type and department" className="py-2.5 px-3 text-slate-600">
                    {doc.document_type} <span className="text-slate-400">({doc.department})</span>
                  </td>
                  <td data-label="Year" className="py-2.5 px-3 text-slate-600">{doc.issue_year}</td>
                  <td data-label="Status" className="py-2.5 px-3">
                    <StatusBadge status={statusFor(doc.status)} />
                    {doc.revoke_reason && <p className="mt-1 max-w-48 text-xs text-slate-500" title={doc.revoke_reason}>{doc.revoke_reason}</p>}
                  </td>
                  <td data-label="Registered" className="py-2.5 px-3 text-slate-500">{new Date(doc.created_at).toLocaleDateString()}</td>
                  <td data-label="" className="py-2.5 px-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/verify/${encodeURIComponent(doc.public_document_id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-outline px-3 py-1.5 text-xs"
                        title="Open the public check page for this document in a new tab"
                      >
                        View public page
                      </Link>
                      {doc.status === "pending_approval" && (
                        <button type="button" className="btn btn-outline px-3 py-1.5 text-xs"
                          disabled={!doc.has_source_file || doc.institution_status !== "approved"}
                          title={!doc.has_source_file ? "The institution must attach the original PDF first." : doc.institution_status !== "approved" ? "The institution must be approved first." : "Approve with an audited administrative override"}
                          onClick={() => openAction("approve", doc)}>Force approve</button>
                      )}
                      {(doc.status === "active" || doc.status === "disputed") && (
                        <button type="button" className="btn-danger-outline px-3 py-1.5 text-xs" title="Withdraw this document. You will be asked for a reason first." onClick={() => openAction("revoke", doc)}>Revoke</button>
                      )}
                    </div>
                    {doc.status === "pending_approval" && !doc.has_source_file && <p className="mt-1 text-xs text-amber-800">Source PDF required</p>}
                    {doc.status === "pending_approval" && doc.institution_status !== "approved" && <p className="mt-1 text-xs text-amber-800">Institution must be approved</p>}

                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {!loading && !loadError && total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500">
          <span>
            Showing {offset + 1}-{Math.min(offset + documents.length, total)} of {total} documents
          </span>
          <div className="flex gap-2">
            <button
              className="btn btn-outline text-xs"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <button
              className="btn btn-outline text-xs"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
        </div>
      )}
      {action && (
        <AdminActionDialog
          title={action.type === "revoke" ? "Revoke document" : "Force approve document"}
          description={`${action.document.public_document_id}, ${action.document.holder_name} at ${action.document.institution_name}. ${action.type === "revoke" ? "Verification will immediately show this credential as revoked. The reason is recorded in the audit log." : "This overrides the institution review step. The original PDF, institution eligibility and issuance allowance must still pass validation."}`}
          busy={submitting}
          error={actionError}
          danger={action.type === "revoke"}
          confirmLabel={action.type === "revoke" ? "Revoke document" : "Approve document"}
          onCancel={() => setAction(null)}
          onSubmit={() => void submitAction()}
        >
          <label className="block text-sm font-medium text-slate-700">
            Reason for this action
            <textarea required minLength={3} maxLength={500} autoFocus rows={3} className="input mt-1 w-full"
              value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain why this administrative action is needed." />
          </label>
        </AdminActionDialog>
      )}
    </div>
  );
}

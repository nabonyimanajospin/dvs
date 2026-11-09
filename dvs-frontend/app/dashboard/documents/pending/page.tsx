"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { ChatList, ChatRow, PhoneListSearch } from "@/components/mobile/ChatList";
import { useListAsRows } from "@/components/mobile/MobileTabBar";
import { chatDate } from "@/lib/chat-date";
import { TableSkeleton } from "@/components/Skeleton";
import EmptyState from "@/components/EmptyState";
import RevokeRequestsPanel from "./RevokeRequestsPanel";
import RejectDocumentDialog from "@/components/dashboard/RejectDocumentDialog";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";
import {
  approveDocument,
  approveDocumentsBulk,
  documentPageHref,
  listDocumentPage,
  type BulkApproveResult,
  type DocumentListItem,
} from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

const BULK_APPROVE_MAX = 50;
// One page is exactly what "approve selected" can handle, so the two always agree.
const PAGE_SIZE = BULK_APPROVE_MAX;

export default function PendingDocumentsPage() {
  const router = useRouter();
  const { user: currentUser } = useDashboardAuth();
  const [docs, setDocs] = useState<DocumentListItem[]>([]);
  const asRows = useListAsRows();
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkWorking, setBulkWorking] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkApproveResult | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [total, setTotal] = useState(0);
  const latestRequest = useRef(0);

  const canApprove = getEffectiveRole(currentUser) === "institution_admin";
  // An admin may reject anything in the queue; a registrar may withdraw only what they submitted themselves.
  const [rejectTarget, setRejectTarget] = useState<{ id: string; mode: "reject" | "withdraw" } | null>(null);
  const showActions = canApprove || docs.some((d) => d.created_by_me);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  async function loadPending() {
    const requestId = ++latestRequest.current;
    setLoading(true);
    if (
      currentUser.role !== "institution_admin" &&
      currentUser.role !== "registrar" &&
      currentUser.role !== "auditor"
    ) {
      router.replace("/dashboard");
      return;
    }
    try {
      const page = await listDocumentPage({
        status: "pending_approval",
        search: debouncedSearch || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      if (requestId !== latestRequest.current) return; // a newer search replaced this one
      if (page.items.length === 0 && offset > 0) {
        setOffset(Math.max(0, offset - PAGE_SIZE)); // the last page was just emptied
        return;
      }
      setDocs(page.items);
      setTotal(page.total);
      setSelected(new Set());
    } catch (err) {
      if (requestId !== latestRequest.current) return;
      showToast(err instanceof Error ? err.message : "Failed to load pending documents.", "error");
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    void loadPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, offset]);

  const approvableDocs = useMemo(() => docs.filter((d) => d.has_source_file !== false), [docs]);
  const allIds = useMemo(() => approvableDocs.map((d) => d.public_document_id), [approvableDocs]);
  const selectedCount = selected.size;
  const allSelected = allIds.length > 0 && selectedCount === allIds.length;

  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(allIds));
  }

  async function handleApprove(publicDocumentId: string) {
    setApprovingId(publicDocumentId);
    try {
      await approveDocument(publicDocumentId);
      showToast(
        "Document approved. QR stamp and signature applied. The holder will receive access via their registered email.",
        "success",
      );
      await loadPending();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to approve.", "error");
    } finally {
      setApprovingId(null);
    }
  }

  async function handleBulkApprove() {
    const ids = Array.from(selected).slice(0, BULK_APPROVE_MAX);
    if (ids.length === 0) {
      showToast("Select at least one document.", "error");
      return;
    }
    setBulkWorking(true);
    setBulkProgress({ done: 0, total: ids.length });
    setBulkResult(null);
    try {
      const res = await approveDocumentsBulk(ids);
      setBulkProgress({ done: ids.length, total: ids.length });
      setBulkResult(res);
      if (res.approved_count > 0) {
        showToast(
          `Approved ${res.approved_count} document(s). Each was stamped and signed.`,
          "success",
        );
      }
      if (res.failed_count > 0) {
        showToast(`${res.failed_count} could not be approved — see details below.`, "error");
      }
      await loadPending();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Bulk approval failed.", "error");
    } finally {
      setBulkWorking(false);
      setBulkProgress(null);
    }
  }

  function rowActions(doc: DocumentListItem) {
    return (
      <>
        {canApprove && (
          <button
            type="button"
            className="btn btn-primary text-xs"
            disabled={
              bulkWorking ||
              doc.has_source_file === false ||
              approvingId === doc.public_document_id ||
              approvingId !== null
            }
            onClick={() => void handleApprove(doc.public_document_id)}
          >
            {doc.has_source_file === false
              ? "Needs PDF"
              : approvingId === doc.public_document_id ? "Approving..." : "Approve"}
          </button>
        )}
        {(canApprove || doc.created_by_me) && (
          <button
            type="button"
            className="btn btn-outline text-xs"
            disabled={bulkWorking}
            onClick={() => setRejectTarget({ id: doc.public_document_id, mode: canApprove ? "reject" : "withdraw" })}
          >
            {canApprove ? "Reject" : "Withdraw"}
          </button>
        )}
      </>
    );
  }

  const pendingCount = total;
  const newestDoc = docs[0];

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Pending Approvals"
          subtitle={
            canApprove
              ? "Documents submitted by registrars waiting for your approval. Approve one or many — each gets a QR stamp and a digital signature."
              : "Documents you have submitted that are waiting for Institution Admin approval."
          }
        />

        <div className="mt-4 hidden flex-wrap gap-3 md:flex">
          <Link href="/dashboard" className="btn btn-outline">
            Back to Dashboard
          </Link>
          <Link href="/dashboard/documents" className="btn btn-outline">
            All Documents
          </Link>
        </div>

        {canApprove && (
          <div className="alert alert-info mt-4 text-xs">
            When you approve, DDVS stamps the official PDF with a QR code and signs it. Records without a PDF must
            have the PDF attached from All Documents before approval.
          </div>
        )}

        <p className="mt-4 text-sm text-slate-600" role="status">
          <strong className="text-slate-900">{pendingCount}</strong>{" "}
          {pendingCount === 1 ? "document" : "documents"} {debouncedSearch ? "match your search" : "waiting to be reviewed"}
          {canApprove ? `. You can approve up to ${BULK_APPROVE_MAX} at a time.` : "."}
          {newestDoc && !debouncedSearch ? <> Most recent: <span className="font-mono text-xs">{newestDoc.public_document_id}</span>.</> : null}
        </p>

        {canApprove && <RevokeRequestsPanel />}

        {!canApprove && (
          <div className="alert alert-warning mt-4 text-xs">
            These documents are waiting for your Institution Admin to review and approve them.
          </div>
        )}

        <div className="mt-2">
          <PhoneListSearch value={search} onChange={setSearch} placeholder="Search name, ID or department" />
        </div>

        <div className="mt-4 hidden md:block">
          <input
            type="search"
            className="input"
            placeholder="Search by holder name, document ID or department…"
            aria-label="Search pending documents"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        {canApprove && docs.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={bulkWorking} />
              Select all approvable on this page
            </label>
            <span className="text-xs text-slate-500">{selectedCount} selected</span>
            <button
              type="button"
              className="btn btn-primary text-sm ml-auto"
              disabled={bulkWorking || selectedCount === 0 || approvingId !== null}
              onClick={() => void handleBulkApprove()}
            >
              {bulkWorking
                ? `Approving… ${bulkProgress ? `${bulkProgress.done}/${bulkProgress.total}` : ""}`
                : `Approve selected${selectedCount ? ` (${Math.min(selectedCount, BULK_APPROVE_MAX)})` : ""}`}
            </button>
          </div>
        )}

        {bulkWorking && bulkProgress && (
          <div className="mt-3 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">
            Stamping and signing documents… {bulkProgress.done}/{bulkProgress.total}
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white">
              <div
                className="h-full rounded-full bg-brand-600 transition-all"
                style={{
                  width: `${Math.round((bulkProgress.done / Math.max(1, bulkProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {bulkResult && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
            Last bulk run: approved {bulkResult.approved_count}, failed {bulkResult.failed_count}
            {bulkResult.failed.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-red-700">
                {bulkResult.failed.map((f) => (
                  <li key={f.public_document_id}>
                    <span className="font-mono">{f.public_document_id}</span> — {f.error}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {loading && (
          <div className="mt-6">
            <TableSkeleton rows={4} />
          </div>
        )}

        {!loading && docs.length === 0 && (
          <EmptyState
            title={debouncedSearch ? "No pending documents match your search" : "No pending documents"}
            message={
              debouncedSearch
                ? "Try a different name or document ID, or clear the search box."
                : canApprove
                ? "All submitted documents have been reviewed. Nothing is waiting for your approval."
                : "You have no documents currently waiting for approval."
            }
          />
        )}

        {!loading && docs.length > 0 && asRows && (
          <div className="mt-2">
            <ChatList label="Waiting for approval">
              {docs.map((doc) => (
                <ChatRow
                  key={doc.id}
                  href={documentPageHref(doc.public_document_id)}
                  name={doc.holder_name}
                  leading={
                    canApprove ? (
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        aria-label={`Select ${doc.public_document_id}`}
                        checked={selected.has(doc.public_document_id)}
                        disabled={bulkWorking || doc.has_source_file === false}
                        onChange={() => toggleOne(doc.public_document_id)}
                      />
                    ) : undefined
                  }
                  subtitle={
                    <>
                      <span className="font-mono text-[12px]">{doc.public_document_id}</span>
                      {` · ${doc.document_type}`}
                      {doc.department ? ` · ${doc.department}` : ""}
                    </>
                  }
                  meta={chatDate(doc.created_at)}
                  actions={showActions ? rowActions(doc) : undefined}
                />
              ))}
            </ChatList>
          </div>
        )}

        {!loading && docs.length > 0 && !asRows && (
          <div className="mt-6">
            <table className="table-stack min-w-full text-left text-sm">
              <thead>
                <tr>
                  {canApprove && (
                    <th scope="col" className="w-8">
                      <span className="sr-only">Select</span>
                    </th>
                  )}
                  <th scope="col">Document ID</th>
                  <th scope="col">Holder</th>
                  <th scope="col">Type</th>
                  <th scope="col">Department</th>
                  <th scope="col">Year</th>
                  <th scope="col">Grade</th>
                  <th scope="col">Submitted</th>
                  {showActions && <th scope="col">Action</th>}
                </tr>
              </thead>
              <tbody>
                {docs.map((doc) => (
                  <tr key={doc.id}>
                    {canApprove && (
                      <td data-label="Select">
                        <input
                          type="checkbox"
                          aria-label={`Select ${doc.public_document_id}`}
                          checked={selected.has(doc.public_document_id)}
                          disabled={bulkWorking || doc.has_source_file === false}
                          onChange={() => toggleOne(doc.public_document_id)}
                        />
                      </td>
                    )}
                    <td data-label="Document ID" className="break-all font-mono text-xs text-slate-700">{doc.public_document_id}</td>
                    <td data-label="Holder" className="font-medium text-slate-800">{doc.holder_name}</td>
                    <td data-label="Type" className="text-slate-600">{doc.document_type}</td>
                    <td data-label="Department" className="text-slate-600">{doc.department}</td>
                    <td data-label="Year" className="text-slate-600">{doc.issue_year}</td>
                    <td data-label="Grade" className="text-slate-500">
                      {doc.grade_class ?? <span className="text-slate-400">—</span>}
                    </td>
                    <td data-label="Submitted" className="text-slate-500">
                      {new Date(doc.created_at).toLocaleDateString()}
                    </td>
                    {showActions && (
                      <td data-label="">
                        <div className="flex flex-wrap gap-2">
                          {rowActions(doc)}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && total > PAGE_SIZE && (
          <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
            <span>
              Showing {offset + 1}–{Math.min(offset + docs.length, total)} of {total}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-outline"
                disabled={offset === 0 || bulkWorking}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={offset + PAGE_SIZE >= total || bulkWorking}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <RejectDocumentDialog
        publicDocumentId={rejectTarget?.id ?? null}
        mode={rejectTarget?.mode ?? "reject"}
        onClose={() => setRejectTarget(null)}
        onDone={() => void loadPending()}
      />
    </div>
  );
}

"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, UserRound } from "lucide-react";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import Modal from "@/components/ui/Modal";
import { useListAsRows } from "@/components/mobile/MobileTabBar";
import { ChatChip, ChatList, ChatRow, PhoneListSearch, type ChipTone } from "@/components/mobile/ChatList";
import { chatDate } from "@/lib/chat-date";
import RejectDocumentDialog from "@/components/dashboard/RejectDocumentDialog";
import DisputeDecisionDialog from "@/components/dashboard/DisputeDecisionDialog";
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

/** Every status, and one filter that is not a status: documents nobody can open yet. */
type ListFilter = "" | "needs_access" | DocumentListItem["status"];

const STATUS_FILTERS: { value: ListFilter; label: string }[] = [
  { value: "", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "pending_approval", label: "Pending approval" },
  { value: "revoked", label: "Revoked" },
  { value: "disputed", label: "Disputed" },
  { value: "expired", label: "Expired" },
  { value: "needs_access", label: "No email or PIN" },
];

/** One short, small status per row on a phone; the full badge stays on the desktop table and the detail page. */
const PHONE_STATUS: Record<DocumentListItem["status"], { label: string; tone: ChipTone }> = {
  active: { label: "Active", tone: "green" },
  pending_approval: { label: "Pending", tone: "amber" },
  revoked: { label: "Revoked", tone: "red" },
  disputed: { label: "Disputed", tone: "orange" },
  expired: { label: "Expired", tone: "slate" },
};

/** The same filters as chips on a phone, with shorter names. */
const STATUS_CHIPS = STATUS_FILTERS.map((opt) => ({
  value: opt.value,
  label: opt.value === "" ? "All" : opt.value === "pending_approval" ? "Pending" : opt.label,
}));

function DocumentsList() {
  const startWithNeedsAccess = useSearchParams().get("show") === "needs-access";
  const { user: currentUser } = useDashboardAuth();
  const router = useRouter();
  const asRows = useListAsRows();
  const [documents, setDocuments] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  // An admin's revoke is two steps on purpose: the reason, then a plain final warning. A stray click cannot revoke anything.
  const [revokeSure, setRevokeSure] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ListFilter>(startWithNeedsAccess ? "needs_access" : "");
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [approving, setApproving] = useState<string | null>(null);
  const [attaching, setAttaching] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<{ id: string; mode: "reject" | "withdraw" } | null>(null);
  const [disputeTarget, setDisputeTarget] = useState<string | null>(null);

  const loadDocuments = useCallback(async (q?: string, newOffset = 0, status?: ListFilter) => {
    setLoading(true);
    setError(null);
    try {
      const page = await listDocumentPage({
        search: q,
        status: status && status !== "needs_access" ? status : undefined,
        needs_holder_access: status === "needs_access",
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

  // The first load is immediate; later typing and filter changes wait a moment. Loading only once on open also keeps the
  // list (and any menu opened on it) from being swapped out a fraction of a second after it appears.
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      void loadDocuments(search, 0, statusFilter);
      return;
    }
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

  function closeRevoke() {
    if (revoking) return;
    setRevokeTarget(null);
    setRevokeReason("");
    setRevokeSure(false);
  }

  function openRevoke(publicDocumentId: string) {
    setRevokeSure(false);
    setRevokeTarget(publicDocumentId);
  }

  async function handleRevoke() {
    if (!revokeTarget) return;
    if (!revokeReason.trim()) {
      showToast("Please enter a reason.", "error");
      return;
    }
    setRevoking(true);
    try {
      const result = await revokeDocument(revokeTarget, revokeReason);
      showToast(
        result.status === "revoke_requested"
          ? "Request sent. The document stays valid until an institution admin decides."
          : "Document revoked.",
        "success",
      );
      setRevokeTarget(null);
      setRevokeReason("");
      setRevokeSure(false);
      await loadDocuments(search, offset, statusFilter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not complete this action.", "error");
    } finally {
      setRevoking(false);
    }
  }

  const effectiveRole = getEffectiveRole(currentUser);
  const isAdmin = effectiveRole === "institution_admin";
  const canRevoke = isAdmin || effectiveRole === "registrar";
  const canApprove = isAdmin;
  const canAttachPdf = isAdmin || effectiveRole === "registrar";
  const hasActionColumn = canRevoke || canApprove;
  const canRemovePending = (item: DocumentListItem) => item.status === "pending_approval" && (isAdmin || item.created_by_me === true);
  const showRevoke = (item: DocumentListItem) => item.status === "active" && canRevoke && !item.revoke_requested;

  /** The buttons for anything waiting on a decision; the same on desktop and on a phone. */
  function decisionActions(item: DocumentListItem) {
    return (
      <>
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
        {item.status === "disputed" && isAdmin && (
          <button className="btn btn-primary text-xs" type="button" onClick={() => setDisputeTarget(item.public_document_id)}>
            Decide dispute
          </button>
        )}
        {canRemovePending(item) && (
          <button
            className="btn btn-outline text-xs"
            type="button"
            onClick={() => setRejectTarget({ id: item.public_document_id, mode: isAdmin ? "reject" : "withdraw" })}
          >
            {isAdmin ? "Reject" : "Withdraw"}
          </button>
        )}
        {item.status === "pending_approval" && canApprove && item.has_source_file !== false && (
          <button className="btn btn-primary text-xs" type="button" disabled={approving === item.public_document_id} onClick={() => void handleApprove(item.public_document_id)}>
            {approving === item.public_document_id ? "Approving..." : "Approve"}
          </button>
        )}
      </>
    );
  }
  const needsDecision = (item: DocumentListItem) =>
    (item.status === "pending_approval" && ((canAttachPdf && !item.has_source_file) || canApprove || canRemovePending(item))) ||
    (item.status === "disputed" && isAdmin);
  const downloadHref = (item: DocumentListItem) =>
    `${resolveApiBase()}/documents/${encodeURIComponent(item.public_document_id)}/download`;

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
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/dashboard/documents/new" className="btn btn-primary text-sm">
                <Plus className="h-4 w-4 md:hidden" aria-hidden="true" />
                <span className="md:hidden">Register</span>
                <span className="hidden md:inline">Register One by One</span>
              </Link>
              <Link href="/dashboard/documents/bulk" className="btn btn-outline text-sm">
                <span className="md:hidden">Bulk</span>
                <span className="hidden md:inline">Bulk Register</span>
              </Link>
            </div>
          }
        />

        <PhoneListSearch
          value={search}
          onChange={setSearch}
          placeholder="Search name or ID"
          chips={STATUS_CHIPS}
          chip={statusFilter}
          onChip={setStatusFilter}
        />

        <div className="mt-4 hidden gap-2 md:flex md:flex-row md:items-center">
          <input
            className="input sm:max-w-sm"
            placeholder="Search documents"
            aria-label="Search documents"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void loadDocuments(search, 0, statusFilter); }}
          />
          <select
            className="input sm:max-w-[200px]"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as ListFilter)}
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

        {loading && documents.length === 0 && <div className="mt-6"><TableSkeleton rows={6} /></div>}

        {!loading && !error && documents.length === 0 && (
          statusFilter === "needs_access" ? (
            <EmptyState title="Nothing to do here" message="Every document has an email or a PIN, so its holder can open it." />
          ) : (
          <EmptyState
            title="No documents registered yet"
            message="Upload the first certificate or official PDF so DDVS can add its secure stamp, QR code, and verification record."
            actionLabel="Upload Document"
            actionHref="/dashboard/documents/new"
          />
          )
        )}

        {!error && documents.length > 0 && (
          asRows ? (
          <div className={`mt-1 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            <ChatList label="Documents">
              {documents.map((item) => (
                <ChatRow
                  key={item.id}
                  href={documentPageHref(item.public_document_id)}
                  name={item.holder_name}
                  subtitle={
                    <>
                      <span className="font-mono text-[12px]">{item.public_document_id}</span>
                      {item.status === "pending_approval" && !item.has_source_file ? " · Missing PDF" : ` · ${item.document_type}`}
                    </>
                  }
                  meta={chatDate(item.created_at)}
                  chip={
                    item.revoke_requested
                      ? <ChatChip tone="amber">Revocation requested</ChatChip>
                      : item.needs_holder_access
                        ? <ChatChip tone="amber">Needs email or PIN</ChatChip>
                        : <ChatChip tone={PHONE_STATUS[item.status].tone}>{PHONE_STATUS[item.status].label}</ChatChip>
                  }
                  actions={needsDecision(item) ? decisionActions(item) : undefined}
                  menu={[
                    ...(item.stamped_pdf_key
                      ? [{ label: "Download PDF", onSelect: () => window.open(downloadHref(item), "_blank", "noopener") }]
                      : []),
                    ...(item.student_id
                      ? [{ label: "Open holder profile", onSelect: () => router.push(`/dashboard/students/${item.student_id}`) }]
                      : []),
                    ...(showRevoke(item)
                      ? [{ label: isAdmin ? "Revoke" : "Request revocation", onSelect: () => openRevoke(item.public_document_id), danger: true }]
                      : []),
                  ]}
                />
              ))}
            </ChatList>
          </div>
          ) : (
          <div className={`mt-6 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            <table className="table-stack min-w-full text-left text-sm">
              <thead>
                <tr>
                  <th scope="col">Document ID</th>
                  <th scope="col">Holder</th>
                  <th scope="col">Type</th>
                  <th scope="col">Year</th>
                  <th scope="col">Grade</th>
                  <th scope="col">Status</th>
                  <th scope="col">Registered</th>
                  <th scope="col">PDF</th>
                  {hasActionColumn && <th scope="col">Action</th>}
                </tr>
              </thead>
              <tbody>
                {documents.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Document ID" className="font-mono text-xs">
                      <Link href={documentPageHref(item.public_document_id)} className="tap break-all text-brand-700 underline decoration-dotted underline-offset-2 hover:text-brand-900">
                        {item.public_document_id}
                      </Link>
                    </td>
                    <td data-label="Holder" className="text-slate-800">
                      {item.student_id ? (
                        <Link
                          href={`/dashboard/students/${item.student_id}`}
                          className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                          title="View profile"
                        >
                          <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          {item.holder_name}
                        </Link>
                      ) : (
                        <span>{item.holder_name}</span>
                      )}
                    </td>
                    <td data-label="Type" className="text-slate-800">{item.document_type}</td>
                    <td data-label="Year" className="text-slate-800">{item.issue_year}</td>
                    <td data-label="Grade" className="text-slate-600">{item.grade_class || <span className="text-slate-400">—</span>}</td>
                    <td data-label="Status">
                      <div className="flex flex-wrap items-center gap-1.5 max-md:justify-end">
                        <StatusBadge status={statusFor(item.status)} />
                        {item.revoke_requested && (
                          <span className="badge badge-amber" title="A registrar asked for this document to be revoked. It stays valid until an admin decides.">
                            Revocation requested
                          </span>
                        )}
                        {item.needs_holder_access && (
                          <Link href={documentPageHref(item.public_document_id)} className="tap badge badge-amber" title="The holder cannot open the full details yet. Add an email or a PIN.">
                            Needs email or PIN
                          </Link>
                        )}
                      </div>
                    </td>
                    <td data-label="Registered" className="text-slate-500">{new Date(item.created_at).toLocaleDateString()}</td>
                    <td data-label="PDF">
                      {item.stamped_pdf_key && (
                        <a href={downloadHref(item)} target="_blank" rel="noreferrer" className="tap text-xs font-medium text-brand-700 underline" download>PDF</a>
                      )}
                      {item.status === "pending_approval" && !item.has_source_file && (
                        <span className="text-xs font-medium text-amber-700">Missing PDF</span>
                      )}
                    </td>
                    {hasActionColumn && (
                      <td data-label="">
                        <div className="flex flex-wrap gap-2 lg:flex-nowrap">
                          {showRevoke(item) && (
                            <button className="btn btn-danger text-xs" type="button" onClick={() => openRevoke(item.public_document_id)}>
                              {isAdmin ? "Revoke" : "Request revocation"}
                            </button>
                          )}
                          {decisionActions(item)}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )
        )}

        {!error && documents.length > 0 && total > 0 && (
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

      <DisputeDecisionDialog
        publicDocumentId={disputeTarget}
        onClose={() => setDisputeTarget(null)}
        onDone={() => void loadDocuments(search, offset, statusFilter)}
      />

      <RejectDocumentDialog
        publicDocumentId={rejectTarget?.id ?? null}
        mode={rejectTarget?.mode ?? "reject"}
        onClose={() => setRejectTarget(null)}
        onDone={() => void loadDocuments(search, offset, statusFilter)}
      />

      {/* An admin revokes in two steps; a registrar sends a request in one. */}
      <Modal
        open={revokeTarget !== null}
        onClose={closeRevoke}
        busy={revoking}
        title={isAdmin ? "Revoke document" : "Request revocation"}
        description={
          isAdmin ? undefined : "An institution admin will decide. The document stays valid and verifiable until they do."
        }
        footer={
          isAdmin && revokeSure ? (
            <>
              <button className="btn btn-outline" type="button" disabled={revoking} onClick={() => setRevokeSure(false)}>
                Go back
              </button>
              <button className="btn btn-danger" type="button" disabled={revoking} onClick={() => void handleRevoke()}>
                {revoking ? "Revoking..." : "Yes, revoke this document"}
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-outline" type="button" disabled={revoking} onClick={closeRevoke}>
                Cancel
              </button>
              {isAdmin ? (
                <button className="btn btn-danger" type="button" disabled={!revokeReason.trim()} onClick={() => setRevokeSure(true)}>
                  Continue
                </button>
              ) : (
                <button className="btn btn-primary" type="button" disabled={revoking || !revokeReason.trim()} onClick={() => void handleRevoke()}>
                  {revoking ? "Sending..." : "Send request"}
                </button>
              )}
            </>
          )
        }
      >
        {isAdmin && revokeSure ? (
          <div role="alert" className="space-y-2 rounded-md border border-red-200 bg-red-50 p-4 text-red-900">
            <p className="font-semibold">Are you sure? This cannot be undone.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>From this moment anyone who checks <span className="font-mono font-semibold">{revokeTarget}</span> will see <strong>Revoked</strong>, with your reason.</li>
              <li>The holder loses the use of this document. To give them a correct one, you must issue a new document.</li>
              <li>The action is recorded in the audit log with your name.</li>
            </ul>
            <p className="rounded bg-white/70 px-2 py-1 text-xs text-slate-700">Your reason: {revokeReason.trim()}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p>
              {isAdmin ? "Revoking" : "Document"} <span className="font-mono font-semibold text-slate-900">{revokeTarget}</span>.{" "}
              {isAdmin
                ? "The reason will be permanently stored and shown publicly."
                : "Your reason is shown to the admin and kept in the audit log."}
            </p>
            <textarea
              className="input text-sm"
              rows={3}
              aria-label="Reason"
              placeholder={isAdmin ? "Mandatory reason for revocation..." : "Why should this be revoked?"}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              autoFocus
            />
          </div>
        )}
      </Modal>
    </div>
  );
}

export default function DocumentsPage() {
  return (
    <Suspense fallback={<div className="container-page"><TableSkeleton rows={6} /></div>}>
      <DocumentsList />
    </Suspense>
  );
}

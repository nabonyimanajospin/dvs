"use client";

import { useState } from "react";
import Link from "next/link";

import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";

export type DisputeItem = {
  public_document_id: string;
  holder_name: string;
  document_type: string;
  institution_name: string;
  institution_id: string;
  revoke_reason: string | null;
  created_at: string;
  last_modified_at: string | null;
};

type AdminDisputesTabProps = {
  disputes: DisputeItem[];
  disputesTotal: number;
  disputesOffset: number;
  disputesLimit: number;
  loading: boolean;
  resolvingId: string | null;
  onResolve: (publicDocumentId: string, outcome: "reinstate" | "uphold") => void;
  onPageChange: (offset: number) => void;
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(iso).toLocaleDateString();
}

// Local inline confirmation so the user must explicitly confirm per-row resolve
function ResolveButton({
  resolving,
  onConfirm,
  label,
  question,
  tone = "primary",
}: {
  resolving: boolean;
  onConfirm: () => void;
  label: string;
  question: string;
  tone?: "primary" | "danger";
}) {
  const [confirming, setConfirming] = useState(false);

  if (resolving) {
    return (
      <button className="btn btn-primary text-xs py-1.5 px-3 opacity-70 cursor-not-allowed" disabled>
        <svg className="h-3 w-3 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
        </svg>
        Resolving…
      </button>
    );
  }

  if (confirming) {
    return (
      <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
        <span className="text-xs font-medium text-amber-800">{question}</span>
        <button
          type="button"
          className="rounded bg-amber-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-amber-700"
          onClick={() => { setConfirming(false); onConfirm(); }}
        >
          Yes
        </button>
        <button
          type="button"
          className="text-[11px] text-amber-700 underline hover:text-amber-900"
          onClick={() => setConfirming(false)}
        >
          No
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`btn ${tone === "danger" ? "btn-outline" : "btn-primary"} text-xs py-1.5 px-3`}
      onClick={() => setConfirming(true)}
    >
      {label}
    </button>
  );
}

function ExpandableReason({ reason }: { reason: string | null }) {
  const [expanded, setExpanded] = useState(false);
  if (!reason) return <span className="text-slate-300">—</span>;
  const isLong = reason.length > 60;

  return (
    <div className="max-w-[200px]">
      <p className={`text-xs text-slate-600 ${!expanded && isLong ? "line-clamp-2" : ""}`}>
        {reason}
      </p>
      {isLong && (
        <button
          type="button"
          className="mt-0.5 text-[11px] text-brand-600 underline hover:text-brand-800"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

export default function AdminDisputesTab({
  disputes,
  disputesTotal,
  disputesOffset,
  disputesLimit,
  loading,
  resolvingId,
  onResolve,
  onPageChange,
}: AdminDisputesTabProps) {
  const currentPage = Math.floor(disputesOffset / disputesLimit) + 1;
  const totalPages = Math.max(1, Math.ceil(disputesTotal / disputesLimit));

  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader as="h2"
          title="Disputed Documents"
          subtitle="Documents flagged as disputed by holders or verifiers. Reinstate the document, or uphold the revocation, for each case."
        />
        {disputesTotal > 0 && (
          <span className="badge badge-orange shrink-0">{disputesTotal} open</span>
        )}
      </div>

      {loading && (
        <div className="mt-4">
          <TableSkeleton rows={3} />
        </div>
      )}

      {/* ✅ Celebratory empty state — no disputes is a good thing */}
      {!loading && disputes.length === 0 && (
        <div className="flex flex-col items-center py-14 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-500" aria-hidden>
            <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
            </svg>
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-700">No active disputes</p>
          <p className="mt-1 max-w-xs text-xs text-slate-400">
            All documents are in good standing. Disputes raised by holders or verifiers will appear here for resolution.
          </p>
        </div>
      )}

      {!loading && disputes.length > 0 && (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="table-stack min-w-full text-left text-sm">
              <thead>
                <tr>
                  <th>Document ID</th>
                  <th>Holder</th>
                  <th>Type</th>
                  <th>Institution</th>
                  <th>Dispute reason</th>
                  <th>Flagged</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {disputes.map((d) => (
                  <tr key={d.public_document_id} className="align-top">
                    <td data-label="Document ID" className="font-mono text-xs text-slate-700 whitespace-nowrap">{d.public_document_id}</td>
                    <td data-label="Holder" className="font-medium text-slate-800">{d.holder_name}</td>
                    <td data-label="Type" className="text-slate-600 text-xs whitespace-nowrap">{d.document_type}</td>
                    <td data-label="Institution">
                      <Link
                        href={`/admin/institutions/${d.institution_id}`}
                        className="text-xs text-brand-700 underline hover:text-brand-900"
                      >
                        {d.institution_name}
                      </Link>
                    </td>
                    <td data-label="Reason">
                      <ExpandableReason reason={d.revoke_reason} />
                    </td>
                    <td data-label="Flagged" className="text-slate-500 text-xs whitespace-nowrap" title={d.created_at ? new Date(d.created_at).toLocaleString() : undefined}>
                      {d.created_at ? relativeTime(d.created_at) : "—"}
                    </td>
                    <td data-label="">
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={`/verify/${encodeURIComponent(d.public_document_id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-outline text-xs py-1.5 px-3"
                        >
                          Inspect ↗
                        </Link>
                        <ResolveButton
                          resolving={resolvingId === d.public_document_id}
                          onConfirm={() => onResolve(d.public_document_id, "reinstate")}
                          label="Reinstate"
                          question="Make it valid again?"
                        />
                        <ResolveButton
                          resolving={resolvingId === d.public_document_id}
                          onConfirm={() => onResolve(d.public_document_id, "uphold")}
                          label="Uphold revocation"
                          question="Keep it revoked?"
                          tone="danger"
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-sm text-slate-500">
            <span>
              Page {currentPage} of {totalPages} ·{" "}
              <span className="font-medium text-slate-700">{disputesTotal} disputes</span>
            </span>
            <div className="flex gap-2">
              <button
                className="btn btn-outline text-xs py-1.5 px-3"
                disabled={disputesOffset === 0}
                onClick={() => onPageChange(Math.max(0, disputesOffset - disputesLimit))}
              >
                ← Prev
              </button>
              <button
                className="btn btn-outline text-xs py-1.5 px-3"
                disabled={disputesOffset + disputesLimit >= disputesTotal}
                onClick={() => onPageChange(disputesOffset + disputesLimit)}
              >
                Next →
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

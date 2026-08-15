"use client";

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
  onResolve: (publicDocumentId: string) => void;
  onPageChange: (offset: number) => void;
};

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
  return (
    <div className="card">
      <PageHeader
        title="Disputed Documents"
        subtitle="Documents flagged as disputed by holders or verifiers on DDVS."
      />
      {loading && (
        <div className="mt-4">
          <TableSkeleton rows={3} />
        </div>
      )}
      {!loading && disputes.length === 0 && (
        <p className="mt-4 text-sm text-slate-500">No disputed documents on the platform.</p>
      )}
      {!loading && disputes.length > 0 && (
        <>
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">Document ID</th>
                  <th className="py-3 pr-4 font-medium">Holder</th>
                  <th className="py-3 pr-4 font-medium">Type</th>
                  <th className="py-3 pr-4 font-medium">Institution</th>
                  <th className="py-3 pr-4 font-medium">Dispute Reason</th>
                  <th className="py-3 pr-4 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {disputes.map((d) => (
                  <tr key={d.public_document_id} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-700">{d.public_document_id}</td>
                    <td className="py-3 pr-4 text-slate-800">{d.holder_name}</td>
                    <td className="py-3 pr-4 text-slate-600">{d.document_type}</td>
                    <td className="py-3 pr-4">
                      <Link
                        href={`/admin/institutions/${d.institution_id}`}
                        className="text-brand-700 underline text-xs"
                      >
                        {d.institution_name}
                      </Link>
                    </td>
                    <td className="py-3 pr-4 text-slate-500 text-xs max-w-xs truncate">
                      {d.revoke_reason ?? <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="flex gap-2">
                        <Link
                          href={`/verify/${encodeURIComponent(d.public_document_id)}`}
                          target="_blank"
                          className="btn btn-outline text-xs"
                        >
                          Inspect
                        </Link>
                        <button
                          type="button"
                          className="btn btn-primary text-xs"
                          disabled={resolvingId === d.public_document_id}
                          onClick={() => onResolve(d.public_document_id)}
                        >
                          {resolvingId === d.public_document_id ? "..." : "Resolve"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
            <span>
              {disputesTotal} total · showing {disputesOffset + 1}–
              {Math.min(disputesOffset + disputesLimit, disputesTotal)}
            </span>
            <div className="flex gap-2">
              <button
                className="btn btn-outline text-xs"
                disabled={disputesOffset === 0}
                onClick={() => onPageChange(Math.max(0, disputesOffset - disputesLimit))}
              >
                ← Previous
              </button>
              <button
                className="btn btn-outline text-xs"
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

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import EmptyState from "@/components/EmptyState";
import { TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import { DOCUMENT_TYPE_LABELS } from "@/components/verify/EvidenceSections";
import { outcomeLabel, OUTCOME_STYLE } from "@/lib/outcomes";
import {
  listDocumentPage,
  listInstitutionAuditLogs,
  type DocumentListItem,
  type InstitutionAuditLogRecord,
} from "@/lib/services/documents";
import { listChecksInPeriod, type CheckRow } from "@/lib/services/reports";
import { showToast } from "@/lib/toast";

const PAGE = 25;

type Period = { from: string; to: string };

const when = (value: string) => new Date(value).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Loads one page at a time for a period, ignoring answers that arrive late for an older choice. */
function usePagedRows<T>(period: Period, load: (offset: number) => Promise<{ items: T[]; total: number }>, failure: string) {
  const [rows, setRows] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => setOffset(0), [period.from, period.to]);
  useEffect(() => {
    const request = ++latest.current;
    setLoading(true);
    loader.current(offset)
      .then((page) => { if (request === latest.current) { setRows(page.items); setTotal(page.total); } })
      .catch((error) => { if (request === latest.current) showToast(error instanceof Error ? error.message : failure, "error"); })
      .finally(() => { if (request === latest.current) setLoading(false); });
  }, [period.from, period.to, offset, failure]);

  return { rows, total, offset, setOffset, loading };
}

function Pager({ offset, total, loading, onChange }: { offset: number; total: number; loading: boolean; onChange: (offset: number) => void }) {
  if (total <= PAGE) return <p className="mt-3 text-xs text-slate-500">{total} row{total === 1 ? "" : "s"}.</p>;
  return (
    <div className="mt-3 flex items-center justify-between gap-3 text-sm print:hidden">
      <button type="button" className="btn btn-outline text-xs" disabled={offset === 0 || loading} onClick={() => onChange(Math.max(0, offset - PAGE))}>Previous</button>
      <span className="text-slate-600">{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
      <button type="button" className="btn btn-outline text-xs" disabled={offset + PAGE >= total || loading} onClick={() => onChange(offset + PAGE)}>Next</button>
    </div>
  );
}

export function IssuanceTable({ period }: { period: Period }) {
  const { rows, total, offset, setOffset, loading } = usePagedRows<DocumentListItem>(
    period,
    (start) => listDocumentPage({ date_from: period.from, date_to: period.to, limit: PAGE, offset: start }),
    "Could not load the issuance report.",
  );
  if (loading && rows.length === 0) return <TableSkeleton rows={5} />;
  if (rows.length === 0) return <EmptyState title="No documents in this period" message="Nothing was registered between these dates. Try a longer period." />;
  return (
    <div className={loading ? "opacity-50" : ""} aria-busy={loading}>
      <div className="overflow-x-auto">
        <table className="table-stack min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-2 pr-4 font-medium">Document ID</th>
              <th className="py-2 pr-4 font-medium">Holder</th>
              <th className="py-2 pr-4 font-medium">Type</th>
              <th className="py-2 pr-4 font-medium">Department</th>
              <th className="py-2 pr-4 font-medium">Registered</th>
              <th className="py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-100 last:border-b-0">
                <td data-label="Document ID" className="py-2 pr-4 font-mono text-xs"><Link className="underline" href={`/dashboard/documents/view?id=${encodeURIComponent(row.public_document_id)}`}>{row.public_document_id}</Link></td>
                <td data-label="Holder" className="py-2 pr-4 text-slate-800">{row.holder_name}</td>
                <td data-label="Type" className="py-2 pr-4 text-slate-600">{DOCUMENT_TYPE_LABELS[row.document_type.toUpperCase()] ?? row.document_type}</td>
                <td data-label="Department" className="py-2 pr-4 text-slate-600">{row.department}</td>
                <td data-label="Registered" className="py-2 pr-4 whitespace-nowrap text-xs text-slate-500">{when(row.created_at)}</td>
                <td data-label="Status" className="py-2"><StatusBadge status={row.status.toUpperCase() as "ACTIVE" | "REVOKED" | "PENDING_APPROVAL" | "DISPUTED" | "EXPIRED"} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager offset={offset} total={total} loading={loading} onChange={setOffset} />
    </div>
  );
}

export function ChecksTable({ period }: { period: Period }) {
  const { rows, total, offset, setOffset, loading } = usePagedRows<CheckRow>(
    period,
    (start) => listChecksInPeriod(period.from, period.to, start, PAGE),
    "Could not load the verification report.",
  );
  if (loading && rows.length === 0) return <TableSkeleton rows={5} />;
  if (rows.length === 0) return <EmptyState title="No checks in this period" message="Nobody checked your documents between these dates." />;
  return (
    <div className={loading ? "opacity-50" : ""} aria-busy={loading}>
      <div className="overflow-x-auto">
        <table className="table-stack min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-2 pr-4 font-medium">When</th>
              <th className="py-2 pr-4 font-medium">Document</th>
              <th className="py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.document_id}-${row.checked_at}-${index}`} className="border-b border-slate-100 last:border-b-0">
                <td data-label="When" className="py-2 pr-4 whitespace-nowrap text-xs text-slate-500">{when(row.checked_at)}</td>
                <td data-label="Document" className="py-2 pr-4 font-mono text-xs"><Link className="underline" href={`/dashboard/documents/view?id=${encodeURIComponent(row.document_id)}`}>{row.document_id}</Link></td>
                <td data-label="Result" className="py-2">
                  <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${OUTCOME_STYLE[row.outcome] ?? "bg-slate-100 text-slate-700"}`}>{outcomeLabel(row.outcome)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager offset={offset} total={total} loading={loading} onChange={setOffset} />
    </div>
  );
}

export function AuditTable({ period }: { period: Period }) {
  const { rows, total, offset, setOffset, loading } = usePagedRows<InstitutionAuditLogRecord>(
    period,
    (start) => listInstitutionAuditLogs(PAGE, start, { search: "", outcome: "", dateFrom: period.from, dateTo: period.to }).then((page) => ({ items: page.items, total: page.total })),
    "Could not load the audit report.",
  );
  if (loading && rows.length === 0) return <TableSkeleton rows={5} />;
  if (rows.length === 0) return <EmptyState title="No recorded actions in this period" message="Nothing was recorded between these dates." />;
  return (
    <div className={loading ? "opacity-50" : ""} aria-busy={loading}>
      <div className="overflow-x-auto">
        <table className="table-stack min-w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-2 pr-4 font-medium">When</th>
              <th className="py-2 pr-4 font-medium">Who</th>
              <th className="py-2 pr-4 font-medium">What happened</th>
              <th className="py-2 font-medium">About</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-slate-100 last:border-b-0">
                <td data-label="When" className="py-2 pr-4 whitespace-nowrap text-xs text-slate-500">{when(row.created_at)}</td>
                <td data-label="Who" className="py-2 pr-4 capitalize text-slate-700">{(row.actor_role ?? "system").replaceAll("_", " ")}</td>
                <td data-label="What happened" className="py-2 pr-4 text-slate-800">{row.action.replaceAll(".", " · ").replaceAll("_", " ")}</td>
                <td data-label="About" className="py-2 break-all font-mono text-xs text-slate-600">{row.target_id ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager offset={offset} total={total} loading={loading} onChange={setOffset} />
    </div>
  );
}

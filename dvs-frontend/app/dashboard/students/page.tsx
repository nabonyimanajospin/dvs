"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import { hasPermission } from "@/lib/permissions";
import { canRegisterDocuments } from "@/lib/services/auth";
import { listStudentPage, type StudentListItem } from "@/lib/services/students";
import { showToast } from "@/lib/toast";

const PAGE_SIZE = 50;

export default function StudentsPage() {
  const { user: currentUser } = useDashboardAuth();
  const { holderLabel, holderLabelPlural } = useInstitutionSettings();
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);

  const load = useCallback(async (q?: string, newOffset = 0) => {
    setLoading(true);
    try {
      const page = await listStudentPage({ search: q, limit: PAGE_SIZE, offset: newOffset });
      setStudents(page.items);
      setTotal(page.total);
      setOffset(page.offset);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load students.", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const t = setTimeout(() => void load(search, 0), 300);
    return () => clearTimeout(t);
  }, [search, load]);

  const canWrite = hasPermission(currentUser.role, "manage_students");
  const canIssue = canRegisterDocuments(currentUser.role);

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title={holderLabelPlural}
          subtitle={`Register and manage ${holderLabelPlural.toLowerCase()} linked to your institution's documents.`}
          action={
            canWrite ? (
              <div className="flex items-center gap-2">
                <Link href="/dashboard/students/bulk" className="btn btn-outline text-sm">↑ Bulk Import</Link>
                <Link href="/dashboard/students/new" className="btn btn-primary">+ New {holderLabel}</Link>
              </div>
            ) : undefined
          }
        />

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="input sm:max-w-sm"
            placeholder={`Search by name or ${holderLabel.toLowerCase()} number...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="btn btn-outline" type="button" onClick={() => { setSearch(""); void load("", 0); }}>
              Clear
            </button>
          )}
        </div>

        {loading && <div className="mt-6"><TableSkeleton rows={5} /></div>}

        {!loading && students.length === 0 && (
          <EmptyState
            title={`No ${holderLabelPlural.toLowerCase()} registered yet`}
            message={`Register your first ${holderLabel.toLowerCase()} to link them to documents and add academic records.`}
            actionLabel={canWrite ? `Register ${holderLabel}` : undefined}
            actionHref={canWrite ? "/dashboard/students/new" : undefined}
          />
        )}

        {!loading && students.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">{holderLabel} No.</th>
                  <th className="py-3 pr-4 font-medium">Full Name</th>
                  <th className="py-3 pr-4 font-medium">Program</th>
                  <th className="py-3 pr-4 font-medium">Level</th>
                  <th className="py-3 pr-4 font-medium">Enrolled</th>
                  <th className="py-3 pr-4 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.id} className="border-b border-slate-100 last:border-b-0">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-700">{s.student_number}</td>
                    <td className="py-3 pr-4 font-medium text-slate-900">{s.full_name}</td>
                    <td className="py-3 pr-4 text-slate-600">{s.program ?? <span className="text-slate-400">—</span>}</td>
                    <td className="py-3 pr-4 text-slate-600">{s.level ?? <span className="text-slate-400">—</span>}</td>
                    <td className="py-3 pr-4 text-slate-500">{s.enrollment_year ?? "—"}</td>
                    <td className="py-3 pr-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          href={`/dashboard/students/${s.id}`}
                          className="text-sm font-medium text-brand-700 underline"
                        >
                          View / Edit
                        </Link>
                        {canIssue && (
                          <Link
                            href={`/dashboard/documents/new?studentId=${encodeURIComponent(s.id)}`}
                            className="text-sm font-medium text-emerald-700 underline"
                          >
                            Issue document
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && total > 0 && (
          <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <span>
              Showing {offset + 1}-{Math.min(offset + students.length, total)} of {total} {holderLabelPlural.toLowerCase()}
            </span>
            <div className="flex gap-2">
              <button
                className="btn btn-outline text-xs"
                type="button"
                disabled={offset === 0}
                onClick={() => void load(search, Math.max(0, offset - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                className="btn btn-outline text-xs"
                type="button"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => void load(search, offset + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

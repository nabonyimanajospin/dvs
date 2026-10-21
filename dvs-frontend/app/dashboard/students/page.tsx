"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  const requestSequence = useRef(0);

  const load = useCallback(async (q?: string, newOffset = 0) => {
    const sequence = ++requestSequence.current;
    setLoading(true);
    try {
      const page = await listStudentPage({ search: q, limit: PAGE_SIZE, offset: newOffset });
      if (sequence !== requestSequence.current) return;
      setStudents(page.items);
      setTotal(page.total);
      setOffset(page.offset);
    } catch (err) {
      if (sequence !== requestSequence.current) return;
      showToast(err instanceof Error ? err.message : "Failed to load students.", "error");
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(search, 0), 300);
    return () => { clearTimeout(t); requestSequence.current += 1; };
  }, [search, load]);

  const canWrite = hasPermission(currentUser.role, "manage_students");
  const canIssue = canRegisterDocuments(currentUser.role);

  return (
    <div className="container-page">
      <div className="mx-auto max-w-6xl space-y-5">
        <section className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <PageHeader
            title={`${holderLabelPlural} Registry`}
            subtitle={`Find a ${holderLabel.toLowerCase()}, check their workspace, then issue a credential from the same workflow.`}
            action={
              canWrite ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Link href="/dashboard/students/bulk" className="btn btn-outline text-sm">Bulk import</Link>
                  <Link href="/dashboard/students/new" className="btn btn-primary">New {holderLabel}</Link>
                </div>
              ) : undefined
            }
          />

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-lg border border-brand-100 bg-brand-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-700">Best path</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">Register holder first</p>
              <p className="mt-1 text-sm leading-6 text-slate-600">This keeps documents, transcript rows, and verification history connected to one person.</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">After workspace</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">Issue from the row</p>
              <p className="mt-1 text-sm leading-6 text-slate-600">Use the Issue document button beside the holder to open the wizard already linked.</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">Need records</p>
              <p className="mt-2 text-sm font-semibold text-slate-900">Open the workspace</p>
              <p className="mt-1 text-sm leading-6 text-slate-600">The workspace now groups details, transcript, and issued credentials together.</p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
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
              message={`Register your first ${holderLabel.toLowerCase()} so future documents can be issued and found from one workspace.`}
              actionLabel={canWrite ? `Register ${holderLabel}` : undefined}
              actionHref={canWrite ? "/dashboard/students/new" : undefined}
            />
          )}

          {!loading && students.length > 0 && (
            <>
              {/* ── Mobile cards (< sm) ── */}
              <div className="mt-6 space-y-3 sm:hidden">
                {students.map((s) => (
                  <div key={s.id} className="mobile-card">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{s.full_name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-400">{s.student_number}</p>
                        {s.program && <p className="mt-1 text-xs text-slate-500">{s.program}</p>}
                        {s.department && (
                          <p className="mt-0.5 text-xs text-slate-400">
                            {s.department}{s.level ? ` · ${s.level}` : ""}
                          </p>
                        )}
                        {(s.enrollment_year || s.graduation_year) && (
                          <p className="mt-0.5 text-xs text-slate-400">
                            {s.enrollment_year ?? ""}{s.graduation_year ? ` – ${s.graduation_year}` : ""}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link href={`/dashboard/students/${s.id}`} className="btn btn-outline text-xs py-1.5 px-3">
                        Workspace
                      </Link>
                      {canIssue && (
                        <Link
                          href={`/dashboard/documents/new?studentId=${encodeURIComponent(s.id)}`}
                          className="btn btn-primary text-xs py-1.5 px-3"
                        >
                          Issue document
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* ── Desktop table (sm+) ── */}
              <div className="mt-6 hidden overflow-x-auto sm:block">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-3 pr-4 font-medium">{holderLabel}</th>
                      <th className="py-3 pr-4 font-medium">Program</th>
                      <th className="py-3 pr-4 font-medium">Department / Level</th>
                      <th className="py-3 pr-4 font-medium">Years</th>
                      <th className="py-3 pr-4 font-medium">Next action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((s) => (
                      <tr key={s.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-900">{s.full_name}</p>
                          <p className="mt-1 font-mono text-xs text-slate-500">{s.student_number}</p>
                        </td>
                        <td className="py-3 pr-4 text-slate-600">{s.program ?? <span className="text-slate-400">-</span>}</td>
                        <td className="py-3 pr-4 text-slate-600">
                          <p>{s.department ?? <span className="text-slate-400">No department</span>}</p>
                          {s.level && <p className="mt-1 text-xs text-slate-400">{s.level}</p>}
                        </td>
                        <td className="py-3 pr-4 text-slate-500">
                          {s.enrollment_year ?? "-"}{s.graduation_year ? ` - ${s.graduation_year}` : ""}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href={`/dashboard/students/${s.id}`} className="btn btn-outline text-xs">
                              Workspace
                            </Link>
                            {canIssue && (
                              <Link href={`/dashboard/documents/new?studentId=${encodeURIComponent(s.id)}`} className="btn btn-primary text-xs">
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
            </>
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
        </section>
      </div>
    </div>
  );
}

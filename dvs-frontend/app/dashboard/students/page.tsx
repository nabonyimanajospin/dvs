"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import PageHeader from "@/components/PageHeader";
import { TableSkeleton } from "@/components/Skeleton";
import { resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";
import { listStudents, type StudentListItem } from "@/lib/services/students";
import { showToast } from "@/lib/toast";

export default function StudentsPage() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [students, setStudents] = useState<StudentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  async function load(q?: string) {
    setLoading(true);
    const user = await resolveCurrentUser();
    if (!user) { showToast("Please login.", "error"); setLoading(false); return; }
    setCurrentUser(user);
    try {
      setStudents(await listStudents(q));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load students.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const canWrite = currentUser?.role === "institution_admin" || currentUser?.role === "registrar";

  return (
    <div className="container-page">
      <div className="card mx-auto max-w-5xl">
        <PageHeader
          title="Students"
          subtitle="Register and manage students linked to your institution's documents."
        />

        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-outline">Back to Dashboard</Link>
          {canWrite && (
            <Link href="/dashboard/students/new" className="btn btn-primary">Register New Student</Link>
          )}
          {canWrite && (
            <Link href="/dashboard/students/bulk" className="btn btn-outline">⬆ Bulk Import</Link>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            className="input sm:max-w-sm"
            placeholder="Search by name or student number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="btn btn-outline" type="button" onClick={() => { setSearch(""); void load(""); }}>
              Clear
            </button>
          )}
        </div>

        {loading && <div className="mt-6"><TableSkeleton rows={5} /></div>}

        {!loading && students.length === 0 && (
          <EmptyState
            icon="🎓"
            title="No students registered yet"
            message="Register your first student to link them to documents and add academic records."
            actionLabel={canWrite ? "Register Student" : undefined}
            actionHref={canWrite ? "/dashboard/students/new" : undefined}
          />
        )}

        {!loading && students.length > 0 && (
          <div className="mt-6 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 pr-4 font-medium">Student No.</th>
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
                      <Link
                        href={`/dashboard/students/${s.id}`}
                        className="text-sm font-medium text-brand-700 underline"
                      >
                        View / Edit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

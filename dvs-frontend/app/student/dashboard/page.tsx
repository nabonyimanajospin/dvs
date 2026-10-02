"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import ConfirmDialog from "@/components/ConfirmDialog";
import ErrorBoundary from "@/components/ErrorBoundary";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import {
  getStudentDocuments,
  resolveStudentSession,
  disputeStudentDocument,
  logoutStudent,
  studentDocumentPdfUrl,
  type StudentMeResponse,
  type StudentDocument,
} from "@/lib/services/student_portal";
import { notifyStudentAuthChanged } from "@/lib/student-auth";
import { showToast } from "@/lib/toast";

export default function StudentDashboardPage() {
  const router = useRouter();
  const [session, setSession] = useState<StudentMeResponse | null>(null);
  const [documents, setDocuments] = useState<StudentDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [disputeTarget, setDisputeTarget] = useState<string | null>(null);

  useEffect(() => {
    async function loadData() {
      const student = await resolveStudentSession();
      if (!student) {
        router.replace("/student/login");
        return;
      }
      setSession(student);

      try {
        const docs = await getStudentDocuments();
        setDocuments(docs);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load credentials", "error");
      } finally {
        setLoading(false);
      }
    }
    void loadData();
  }, [router]);

  async function copyVerifyLink(publicDocumentId: string) {
    const url = `${window.location.origin}/verify/${encodeURIComponent(publicDocumentId)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Verify link copied — share it with an employer.", "success");
    } catch {
      showToast("Could not copy link. Open Verify Page and copy the URL from your browser.", "info");
    }
  }

  async function handleLogout() {
    try {
      await logoutStudent();
      showToast("Signed out successfully", "success");
      notifyStudentAuthChanged();
      router.replace("/student/login");
    } catch {
      showToast("Sign out failed", "error");
    }
  }

  async function confirmDispute() {
    if (!disputeTarget) return;
    const publicDocumentId = disputeTarget;
    setDisputeTarget(null);
    setActionLoading(publicDocumentId);
    try {
      const ok = await disputeStudentDocument(publicDocumentId);
      if (ok) {
        showToast("Revocation disputed. The institution has been notified.", "success");
        const docs = await getStudentDocuments();
        setDocuments(docs);
      } else {
        showToast("Failed to dispute revocation.", "error");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Request failed", "error");
    } finally {
      setActionLoading(null);
    }
  }

  function getStatusBadgeClass(status: string) {
    switch (status) {
      case "active":
        return "bg-green-100 text-green-800 border-green-200";
      case "revoked":
        return "bg-red-100 text-red-800 border-red-200";
      case "disputed":
        return "bg-amber-100 text-amber-800 border-amber-200";
      case "expired":
        return "bg-slate-100 text-slate-800 border-slate-200";
      default:
        return "bg-slate-100 text-slate-800 border-slate-200";
    }
  }

  if (loading || !session) {
    return (
      <div className="container-page max-w-6xl mx-auto space-y-6">
        <CardSkeleton />
        <TableSkeleton rows={4} />
      </div>
    );
  }

  return (
    <div className="container-page max-w-6xl mx-auto space-y-8">
      <ConfirmDialog
        open={disputeTarget !== null}
        title="Dispute This Revocation?"
        message="The issuing institution and administrators will be notified. This action cannot be undone."
        confirmLabel="Yes, Dispute"
        danger
        onConfirm={() => void confirmDispute()}
        onCancel={() => setDisputeTarget(null)}
      />
      {/* Dashboard Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <PageHeader
            title="My Credentials"
            subtitle={`Signed in as ${session.email}. View, verify, and share your issued documents.`}
          />
        </div>
        <div className="flex items-center gap-3">
          <Link href="/" className="btn btn-outline text-sm">
            Back Home
          </Link>
          <Link href="/verify" className="btn btn-outline text-sm">
            Verify Document
          </Link>
          <button onClick={handleLogout} className="btn btn-outline btn-danger text-sm">
            Sign Out
          </button>
        </div>
      </div>

      {/* Profiles Info Cards */}
      {session.profiles.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-slate-800">Your Student Profiles</h2>
          {/* UX-11: animate-fade-in stagger-children on profile cards grid */}
          <div className="grid gap-4 md:grid-cols-2 animate-fade-in stagger-children">
            {session.profiles.map((profile) => (
              <div key={profile.id} className="card relative overflow-hidden border border-indigo-50 bg-indigo-50/30 p-5 rounded-2xl">
                <h3 className="text-md font-bold text-indigo-900">{profile.institution_name}</h3>
                <div className="mt-3 grid grid-cols-2 gap-y-2 gap-x-4 text-sm text-slate-600">
                  <div>
                    <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Name</span>
                    <span className="font-medium text-slate-800">{profile.full_name}</span>
                  </div>
                  <div>
                    <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">ID / Student No</span>
                    <span className="font-mono text-slate-800">{profile.student_number}</span>
                  </div>
                  {profile.program && (
                    <div className="col-span-2 mt-1">
                      <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Program</span>
                      <span className="font-medium text-slate-800">{profile.program}</span>
                    </div>
                  )}
                  {profile.department && (
                    <div>
                      <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Department</span>
                      <span className="font-medium text-slate-800">{profile.department}</span>
                    </div>
                  )}
                  {profile.level && (
                    <div>
                      <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Level</span>
                      <span className="font-medium text-slate-800">{profile.level}</span>
                    </div>
                  )}
                  {profile.enrollment_year && (
                    <div className="mt-1">
                      <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Enrollment Year</span>
                      <span className="font-medium text-slate-800">{profile.enrollment_year}</span>
                    </div>
                  )}
                  {profile.graduation_year && (
                    <div className="mt-1">
                      <span className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Graduation Year</span>
                      <span className="font-medium text-slate-800">{profile.graduation_year}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Credentials Listing */}
      {/* UX-09: ErrorBoundary wraps credentials section */}
      <ErrorBoundary sectionName="Credentials" resetKeys={[documents.length]}>
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-slate-800">Your Credentials</h2>

          {documents.length === 0 ? (
            /* UX-11: Empty state with inline document SVG icon */
            <div className="card text-center py-10 bg-slate-50/50 border border-slate-200 border-dashed rounded-2xl">
              <svg
                aria-hidden="true"
                className="mx-auto mb-3 h-10 w-10 text-slate-300"
                fill="currentColor"
                viewBox="0 0 24 24"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zM13 3.5 18.5 9H13V3.5zM6 20V4h5v7h7v9H6z" />
              </svg>
              <h3 className="font-bold text-slate-700 text-md">No credentials found</h3>
              <p className="text-slate-400 text-sm mt-1 max-w-md mx-auto">
                We couldn&apos;t find any credentials associated with your email. Make sure your institution registered your exact email (<strong>{session.email}</strong>) on your certificate.
              </p>
            </div>
          ) : (
            <>
              {/* === DESKTOP TABLE — hidden on mobile === */}
              <div className="hidden md:block card overflow-hidden p-0 border border-slate-200 rounded-2xl shadow-sm bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        <th className="px-6 py-4">Document ID</th>
                        <th className="px-6 py-4">Institution</th>
                        <th className="px-6 py-4">Type / Department</th>
                        <th className="px-6 py-4">Issue Year</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                      {documents.map((d) => (
                        <tr key={d.public_document_id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="px-6 py-4 font-mono font-bold text-slate-900">{d.public_document_id}</td>
                          <td className="px-6 py-4 font-medium text-slate-800">{d.institution_name}</td>
                          <td className="px-6 py-4">
                            <span className="font-semibold">{d.document_type}</span>
                            <span className="block text-xs text-slate-400">{d.department}</span>
                          </td>
                          <td className="px-6 py-4">{d.issue_year}</td>
                          <td className="px-6 py-4">
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getStatusBadgeClass(d.status)}`}>
                              {d.status.toUpperCase()}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => void copyVerifyLink(d.public_document_id)}
                              className="btn btn-outline text-xs inline-block"
                            >
                              Copy link
                            </button>
                            <Link
                              href={`/verify/${encodeURIComponent(d.public_document_id)}`}
                              target="_blank"
                              className="btn btn-outline text-xs inline-block"
                            >
                              Verify
                            </Link>
                            {d.has_pdf && d.status !== "pending_approval" && (
                              <a
                                href={studentDocumentPdfUrl(d.public_document_id)}
                                target="_blank"
                                rel="noreferrer"
                                className="btn btn-primary text-xs inline-block"
                                download
                              >
                                Download PDF
                              </a>
                            )}
                            {d.status === "revoked" && (
                              <button
                                onClick={() => setDisputeTarget(d.public_document_id)}
                                className="btn btn-danger text-xs"
                                disabled={actionLoading === d.public_document_id}
                              >
                                {actionLoading === d.public_document_id ? "Flagging..." : "Dispute Revocation"}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* === MOBILE CARD LIST — visible only on small screens === */}
              {/* UX-08: card-per-credential view for < md breakpoint */}
              <div className="block md:hidden space-y-3 animate-fade-in">
                {documents.map((d) => (
                  <div
                    key={d.public_document_id}
                    className="card p-4 rounded-2xl border border-slate-200 bg-white shadow-sm"
                  >
                    {/* Status badge + Document type header */}
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div>
                        <p className="font-semibold text-slate-800 text-sm">{d.document_type}</p>
                        <p className="text-xs text-slate-400 mt-0.5">{d.department}</p>
                      </div>
                      <span className={`shrink-0 inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getStatusBadgeClass(d.status)}`}>
                        {d.status.toUpperCase()}
                      </span>
                    </div>

                    {/* Metadata rows */}
                    <div className="space-y-1.5 text-sm mb-4">
                      <div className="flex gap-2">
                        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide w-24 shrink-0">Institution</span>
                        <span className="text-slate-700 font-medium">{d.institution_name}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide w-24 shrink-0">Document ID</span>
                        <span className="font-mono text-slate-700 text-xs break-all">{d.public_document_id}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wide w-24 shrink-0">Issue Year</span>
                        <span className="text-slate-700">{d.issue_year}</span>
                      </div>
                    </div>

                    {/* Action buttons — stacked vertically on mobile */}
                    <div className="flex flex-col gap-2">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void copyVerifyLink(d.public_document_id)}
                          className="btn btn-outline text-xs flex-1"
                        >
                          Copy link
                        </button>
                        <Link
                          href={`/verify/${encodeURIComponent(d.public_document_id)}`}
                          target="_blank"
                          className="btn btn-outline text-xs flex-1 text-center"
                        >
                          Verify
                        </Link>
                      </div>
                      {d.has_pdf && d.status !== "pending_approval" && (
                        <a
                          href={studentDocumentPdfUrl(d.public_document_id)}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-primary text-xs w-full text-center"
                          download
                        >
                          Download PDF
                        </a>
                      )}
                      {d.status === "revoked" && (
                        <button
                          onClick={() => setDisputeTarget(d.public_document_id)}
                          className="btn btn-danger text-xs w-full"
                          disabled={actionLoading === d.public_document_id}
                        >
                          {actionLoading === d.public_document_id ? "Flagging..." : "Dispute Revocation"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </ErrorBoundary>
    </div>
  );
}

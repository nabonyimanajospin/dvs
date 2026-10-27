"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { CardSkeleton, TableSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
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

  const badgeFor = (status: string) =>
    status === "active" ? "ACTIVE" :
    status === "revoked" ? "REVOKED" :
    status === "disputed" ? "DISPUTED" :
    status === "pending_approval" ? "PENDING_APPROVAL" : "EXPIRED";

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
        title="Dispute this revocation?"
        message="The issuing institution and administrators will be notified. This action cannot be undone."
        confirmLabel="Yes, dispute"
        danger
        onConfirm={() => void confirmDispute()}
        onCancel={() => setDisputeTarget(null)}
      />

      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <PageHeader
          title="My Credentials"
          subtitle={`Signed in as ${session.email}. View, verify, and share your issued documents.`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="btn btn-outline text-sm">
            Back Home
          </Link>
          <Link href="/verify" className="btn btn-outline text-sm">
            Verify Document
          </Link>
          <button onClick={handleLogout} className="btn btn-outline text-sm" type="button">
            Sign Out
          </button>
        </div>
      </div>

      {session.profiles.length > 0 ? (
        <section className="space-y-3" aria-labelledby="profiles-heading">
          <h2 id="profiles-heading" className="text-lg font-semibold text-slate-900">
            Your Student Profiles
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {session.profiles.map((profile) => (
              <div key={profile.id} className="card p-5">
                <h3 className="text-base font-semibold text-slate-900">{profile.institution_name}</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <ProfileField label="Name">{profile.full_name}</ProfileField>
                  <ProfileField label="Student number" mono>{profile.student_number}</ProfileField>
                  {profile.program && <ProfileField label="Program" wide>{profile.program}</ProfileField>}
                  {profile.department && <ProfileField label="Department">{profile.department}</ProfileField>}
                  {profile.level && <ProfileField label="Level">{profile.level}</ProfileField>}
                  {profile.enrollment_year && <ProfileField label="Enrolled">{profile.enrollment_year}</ProfileField>}
                  {profile.graduation_year && <ProfileField label="Graduated">{profile.graduation_year}</ProfileField>}
                </dl>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="alert alert-info" aria-labelledby="no-profile-heading">
          <h2 id="no-profile-heading" className="font-semibold">
            No student profile is linked to {session.email}
          </h2>
          <p className="mt-1 leading-relaxed">
            Your credentials below were issued directly to this email address, so they work normally: you can view, share
            and download them. A student profile (student number, program and years) only appears when your institution adds
            you to its student records. Ask the institution to link this email if you need that.
          </p>
        </section>
      )}

      {/* UX-09: ErrorBoundary wraps the credentials section */}
      <ErrorBoundary sectionName="Credentials" resetKeys={[documents.length]}>
        <section className="space-y-4" aria-labelledby="credentials-heading">
          <h2 id="credentials-heading" className="text-lg font-semibold text-slate-900">
            Your Credentials
          </h2>

          {documents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
              <h3 className="text-base font-semibold text-slate-800">No credentials found</h3>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                We couldn&apos;t find any credentials associated with your email. Make sure your institution registered your
                exact email (<strong>{session.email}</strong>) on your certificate.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-0 md:p-2">
              <table className="table-stack w-full text-left text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="px-4">Document ID</th>
                    <th scope="col">Institution</th>
                    <th scope="col">Type / Department</th>
                    <th scope="col">Issue year</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((d) => (
                    <tr key={d.public_document_id}>
                      <td data-label="Document ID" className="md:px-4 font-mono text-xs font-semibold text-slate-900 break-all">
                        {d.public_document_id}
                      </td>
                      <td data-label="Institution" className="font-medium text-slate-800">{d.institution_name}</td>
                      <td data-label="Type">
                        <div>
                          <span className="font-semibold">{d.document_type}</span>
                          <span className="block text-xs text-slate-500">{d.department}</span>
                        </div>
                      </td>
                      <td data-label="Issue year">{d.issue_year}</td>
                      <td data-label="Status">
                        <StatusBadge status={badgeFor(d.status)} />
                      </td>
                      <td data-label="" className="md:px-4">
                        <div className="flex flex-wrap gap-2 md:justify-end">
                          <button type="button" onClick={() => void copyVerifyLink(d.public_document_id)} className="btn btn-outline text-xs">
                            Copy link
                          </button>
                          <Link href={`/verify/${encodeURIComponent(d.public_document_id)}`} target="_blank" className="btn btn-outline text-xs">
                            Verify
                          </Link>
                          {d.has_pdf && d.status !== "pending_approval" && (
                            <a href={studentDocumentPdfUrl(d.public_document_id)} target="_blank" rel="noreferrer" className="btn btn-primary text-xs" download>
                              Download PDF
                            </a>
                          )}
                          {d.status === "revoked" && (
                            <button
                              onClick={() => setDisputeTarget(d.public_document_id)}
                              className="btn btn-danger text-xs"
                              type="button"
                              disabled={actionLoading === d.public_document_id}
                            >
                              {actionLoading === d.public_document_id ? "Flagging..." : "Dispute revocation"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </ErrorBoundary>
    </div>
  );
}

function ProfileField({
  label,
  children,
  mono = false,
  wide = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">{label}</dt>
      <dd className={`mt-0.5 text-slate-900 ${mono ? "font-mono" : "font-medium"}`}>{children}</dd>
    </div>
  );
}

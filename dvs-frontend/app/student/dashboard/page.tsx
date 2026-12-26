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
import { useLanguage } from "@/lib/i18n/LanguageProvider";

export default function StudentDashboardPage() {
  const router = useRouter();
  const { t } = useLanguage();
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
        showToast(err instanceof Error ? err.message : t("mine.loadFailed"), "error");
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
      showToast(t("mine.linkCopied"), "success");
    } catch {
      showToast(t("mine.linkNotCopied"), "info");
    }
  }

  async function handleLogout() {
    try {
      await logoutStudent();
      showToast(t("holder.signedOut"), "success");
      notifyStudentAuthChanged();
      router.replace("/student/login");
    } catch {
      showToast(t("holder.signOutFailed"), "error");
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
        showToast(t("mine.disputed"), "success");
        const docs = await getStudentDocuments();
        setDocuments(docs);
      } else {
        showToast(t("mine.disputeFailed"), "error");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("form.requestFailed"), "error");
    } finally {
      setActionLoading(null);
    }
  }

  const badgeFor = (status: string) =>
    status === "active" ? "ACTIVE" :
    status === "revoked" ? "REVOKED" :
    status === "disputed" ? "DISPUTED" :
    status === "pending_approval" ? "PENDING_APPROVAL" : "EXPIRED";

  const statusWords = (status: string) =>
    status === "active" ? "mine.s.active" as const :
    status === "revoked" ? "mine.s.revoked" as const :
    status === "disputed" ? "mine.s.disputed" as const :
    status === "pending_approval" ? "mine.s.pending" as const : "mine.s.expired" as const;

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
        title={t("mine.disputeTitle")}
        message={t("mine.disputeText")}
        confirmLabel={t("mine.disputeYes")}
        cancelLabel={t("mine.cancel")}
        danger
        onConfirm={() => void confirmDispute()}
        onCancel={() => setDisputeTarget(null)}
      />

      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <PageHeader
          title={t("mine.title")}
          subtitle={t("mine.subtitle", { email: session.email })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/" className="btn btn-outline text-sm">
            {t("mine.home")}
          </Link>
          <Link href="/verify" className="btn btn-outline text-sm">
            {t("mine.verifyDocument")}
          </Link>
          <button onClick={handleLogout} className="btn btn-outline text-sm" type="button">
            {t("holder.signOut")}
          </button>
        </div>
      </div>

      {session.profiles.length > 0 ? (
        <section className="space-y-3" aria-labelledby="profiles-heading">
          <h2 id="profiles-heading" className="text-lg font-semibold text-slate-900">
            {t("mine.profiles")}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {session.profiles.map((profile) => (
              <div key={profile.id} className="card p-5">
                <h3 className="text-base font-semibold text-slate-900">{profile.institution_name}</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                  <ProfileField label={t("mine.name")}>{profile.full_name}</ProfileField>
                  <ProfileField label={t("mine.number")} mono>{profile.student_number}</ProfileField>
                  {profile.program && <ProfileField label={t("mine.program")} wide>{profile.program}</ProfileField>}
                  {profile.department && <ProfileField label={t("mine.department")}>{profile.department}</ProfileField>}
                  {profile.level && <ProfileField label={t("mine.level")}>{profile.level}</ProfileField>}
                  {profile.enrollment_year && <ProfileField label={t("mine.enrolled")}>{profile.enrollment_year}</ProfileField>}
                  {profile.graduation_year && <ProfileField label={t("mine.graduated")}>{profile.graduation_year}</ProfileField>}
                </dl>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="alert alert-info" aria-labelledby="no-profile-heading">
          <h2 id="no-profile-heading" className="font-semibold">
            {t("mine.noProfileTitle", { email: session.email })}
          </h2>
          <p className="mt-1 leading-relaxed">
            {t("mine.noProfileText")}
          </p>
        </section>
      )}

      {/* UX-09: ErrorBoundary wraps the credentials section */}
      <ErrorBoundary sectionName="Credentials" resetKeys={[documents.length]}>
        <section className="space-y-4" aria-labelledby="credentials-heading">
          <h2 id="credentials-heading" className="text-lg font-semibold text-slate-900">
            {t("mine.credentials")}
          </h2>

          {documents.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
              <h3 className="text-base font-semibold text-slate-800">{t("mine.noneTitle")}</h3>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">
                {t("mine.noneText", { email: session.email })}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-0 md:p-2">
              <table className="table-stack w-full text-left text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="px-4">{t("mine.documentId")}</th>
                    <th scope="col">{t("mine.institution")}</th>
                    <th scope="col">{t("mine.typeDepartment")}</th>
                    <th scope="col">{t("mine.issueYear")}</th>
                    <th scope="col">{t("mine.status")}</th>
                    <th scope="col" className="px-4 text-right">{t("mine.actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {documents.map((d) => (
                    <tr key={d.public_document_id}>
                      <td data-label={t("mine.documentId")} className="md:px-4 font-mono text-xs font-semibold text-slate-900 break-all">
                        {d.public_document_id}
                      </td>
                      <td data-label={t("mine.institution")} className="font-medium text-slate-800">{d.institution_name}</td>
                      <td data-label={t("mine.type")}>
                        <div>
                          <span className="font-semibold">{d.document_type}</span>
                          <span className="block text-xs text-slate-500">{d.department}</span>
                        </div>
                      </td>
                      <td data-label={t("mine.issueYear")}>{d.issue_year}</td>
                      <td data-label={t("mine.status")}>
                        <StatusBadge status={badgeFor(d.status)} label={t(statusWords(d.status))} />
                      </td>
                      <td data-label="" className="md:px-4">
                        <div className="flex flex-wrap gap-2 md:justify-end">
                          <button type="button" onClick={() => void copyVerifyLink(d.public_document_id)} className="btn btn-outline text-xs">
                            {t("mine.copyLink")}
                          </button>
                          <Link href={`/verify/${encodeURIComponent(d.public_document_id)}`} target="_blank" className="btn btn-outline text-xs">
                            {t("mine.verify")}
                          </Link>
                          {d.has_pdf && d.status !== "pending_approval" && (
                            <a href={studentDocumentPdfUrl(d.public_document_id)} target="_blank" rel="noreferrer" className="btn btn-primary text-xs" download>
                              {t("mine.download")}
                            </a>
                          )}
                          {d.status === "revoked" && (
                            <button
                              onClick={() => setDisputeTarget(d.public_document_id)}
                              className="btn btn-danger text-xs"
                              type="button"
                              disabled={actionLoading === d.public_document_id}
                            >
                              {actionLoading === d.public_document_id ? t("mine.disputing") : t("mine.dispute")}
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

"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Circle, Download, ExternalLink } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import StatusBadge from "@/components/StatusBadge";
import { documentTypeLabel } from "@/components/verify/EvidenceSections";
import { resolveApiBase } from "@/lib/api";
import { outcomeLabel, OUTCOME_STYLE } from "@/lib/outcomes";
import DocumentQrPanel from "@/components/dashboard/DocumentQrPanel";
import HolderAccessPanel from "@/components/dashboard/HolderAccessPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getDocumentHistory, type DocumentHistory } from "@/lib/services/documents";

const BADGE: Record<string, "ACTIVE" | "REVOKED" | "PENDING_APPROVAL" | "DISPUTED" | "EXPIRED"> = {
  active: "ACTIVE",
  revoked: "REVOKED",
  pending_approval: "PENDING_APPROVAL",
  disputed: "DISPUTED",
  expired: "EXPIRED",
};

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 break-words text-sm text-slate-900">{children}</dd>
    </div>
  );
}

function Tick({ yes, label }: { yes: boolean; label: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${yes ? "text-emerald-700" : "text-slate-500"}`}>
      {yes ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Circle className="h-4 w-4" aria-hidden="true" />}
      {label}
    </span>
  );
}

function DocumentView() {
  const id = useSearchParams().get("id") ?? "";
  const { user } = useDashboardAuth();
  const canRegenerate = (user.effective_role ?? user.role) !== "auditor";
  const [history, setHistory] = useState<DocumentHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!id) {
      setError("No document was chosen.");
      return;
    }
    let cancelled = false;
    getDocumentHistory(id)
      .then((data) => !cancelled && setHistory(data))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Could not load this document."));
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  if (error) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-2xl space-y-4 text-center">
          <h1 className="text-lg font-semibold text-slate-900">We could not open this document</h1>
          <p className="text-sm text-slate-600">{error}</p>
          <Link href="/dashboard/documents" className="btn btn-outline mx-auto">
            Back to all credentials
          </Link>
        </div>
      </div>
    );
  }
  if (!history) {
    return (
      <div className="container-page" role="status" aria-label="Loading document">
        <div className="mx-auto max-w-3xl space-y-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  const { document: doc, timeline, checks } = history;
  const pdfHref = `${resolveApiBase()}/documents/${encodeURIComponent(doc.public_document_id)}/download`;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="card space-y-5">
          <PageHeader title={doc.holder_name} subtitle={documentTypeLabel(doc.document_type) ?? doc.document_type} />
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded bg-slate-100 px-2 py-1 font-mono text-xs font-semibold text-slate-700">{doc.public_document_id}</span>
            {BADGE[doc.status] && <StatusBadge status={BADGE[doc.status]} />}
          </div>

          {doc.revoke_reason && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              <strong>Why it was revoked:</strong> {doc.revoke_reason}
            </p>
          )}

          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Fact label="Department">{doc.department}</Fact>
            <Fact label="Year">{doc.issue_year}</Fact>
            <Fact label="Grade or class">{doc.grade_class ?? "—"}</Fact>
            <Fact label="Student number">{doc.student_number ?? "—"}</Fact>
            <Fact label="Registered">{new Date(doc.created_at).toLocaleDateString()}</Fact>
            <Fact label="Valid until">{doc.expires_at ? new Date(doc.expires_at).toLocaleDateString() : "No end date"}</Fact>
          </dl>

          <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-100 pt-4">
            <Tick yes={doc.is_signed} label="Digitally signed" />
            <Tick yes={doc.has_stamped_pdf} label="Stamped PDF on file" />
          </div>

          <div className="flex flex-wrap gap-3">
            {doc.has_stamped_pdf && (
              <a href={pdfHref} target="_blank" rel="noreferrer" download className="btn btn-primary gap-2 text-sm">
                <Download className="h-4 w-4" aria-hidden="true" />
                Download the stamped PDF
              </a>
            )}
            <Link href={`/verify/${encodeURIComponent(doc.public_document_id)}`} target="_blank" className="btn btn-outline gap-2 text-sm">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              See what a verifier sees
            </Link>
          </div>
        </div>

        {history.access && (
          <HolderAccessPanel
            publicDocumentId={doc.public_document_id}
            access={history.access}
            canChange={canRegenerate}
            onChanged={() => setReload((n) => n + 1)}
          />
        )}

        <DocumentQrPanel
          publicDocumentId={doc.public_document_id}
          status={doc.status}
          verifyUrl={history.qr.verify_url}
          scans={checks.total}
          canRegenerate={canRegenerate}
          onRegenerated={() => setReload((n) => n + 1)}
        />

        <div className="card">
          <h2 className="text-base font-semibold text-slate-900">What has happened</h2>
          <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-5">
            {timeline.map((event, index) => (
              <li key={`${event.at}-${index}`} className="relative">
                <span className="absolute -left-[1.6rem] top-1.5 h-2.5 w-2.5 rounded-full bg-brand-600" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-900">{event.label}</p>
                <p className="text-xs text-slate-500">
                  {new Date(event.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {event.by}
                </p>
                {event.note && <p className="mt-1 text-sm text-slate-600">{event.note}</p>}
              </li>
            ))}
          </ol>
        </div>

        <div className="card">
          <h2 className="text-base font-semibold text-slate-900">How often it was checked</h2>
          {checks.total === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Nobody has checked this document yet.</p>
          ) : (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-slate-700">
                Checked <strong>{checks.total.toLocaleString()}</strong> time{checks.total === 1 ? "" : "s"}
                {checks.last_checked_at && <>, most recently {new Date(checks.last_checked_at).toLocaleString()}</>}.
              </p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(checks.by_outcome).map(([outcome, count]) => (
                  <span key={outcome} className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${OUTCOME_STYLE[outcome] ?? "bg-slate-100 text-slate-700"}`}>
                    {outcomeLabel(outcome)}: {count}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function DocumentViewPage() {
  return (
    <Suspense fallback={<div className="container-page"><CardSkeleton /></div>}>
      <DocumentView />
    </Suspense>
  );
}

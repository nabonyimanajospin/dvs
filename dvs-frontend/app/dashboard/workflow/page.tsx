"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { hasPermission, type DashboardPermission } from "@/lib/permissions";
import { getReportSummary, type ReportSummary } from "@/lib/services/reports";
import { listInstitutionAuditLogs } from "@/lib/services/documents";
import { EMPTY_LOG_FILTERS } from "@/lib/log-filters";

type Health = "good" | "attention" | "quiet";

type Step = {
  title: string;
  what: string;
  /** The live figure for this step, or null when there is nothing to count. */
  figure: string | null;
  health: Health;
  note: string;
  action?: { label: string; href: string; permission?: DashboardPermission };
};

const HEALTH_STYLE: Record<Health, { dot: string; text: string; label: string }> = {
  good: { dot: "bg-emerald-500", text: "text-emerald-800", label: "Working" },
  attention: { dot: "bg-amber-500", text: "text-amber-800", label: "Needs attention" },
  quiet: { dot: "bg-slate-300", text: "text-slate-600", label: "No activity yet" },
};

function buildSteps(summary: ReportSummary, auditTotal: number, planName: string | null | undefined): Step[] {
  const issued = summary.issued.total;
  const checks = summary.verifications.total;
  const outcome = summary.verifications.by_outcome;
  const tampered = outcome.TAMPERED ?? 0;
  const genuine = outcome.VERIFIED ?? 0;
  const waiting = summary.issued.waiting_approval ?? 0;

  return [
    {
      title: "Institution",
      what: "Your institution is approved on DDVS and can issue documents under its own name.",
      figure: planName ? `Plan: ${planName}` : null,
      health: "good",
      note: "Approved and active",
      action: { label: "Institution settings", href: "/dashboard/settings", permission: "manage_settings" },
    },
    {
      title: "Digital credential",
      what: "A certificate, diploma or transcript is registered for a holder and given a unique document number.",
      figure: `${issued} issued in the last 30 days`,
      health: issued > 0 ? "good" : "quiet",
      note: waiting > 0 ? `${waiting} waiting for approval` : issued > 0 ? "Issuing normally" : "Nothing issued yet",
      action: { label: "Register documents", href: "/dashboard/documents/new", permission: "register_documents" },
    },
    {
      title: "Cryptographic signature",
      what: "Each document is signed with your institution's own private key the moment it is issued. Any later change breaks the signature.",
      figure: `${issued} signed`,
      health: issued > 0 ? "good" : "quiet",
      note: issued > 0 ? "Signed automatically at issue" : "Signs the first document you issue",
      action: { label: "See your signing key", href: "/dashboard/signing" },
    },
    {
      title: "Unique QR code",
      what: "A QR code that points to the public check page is stamped onto the PDF. Anyone can scan it with a phone camera.",
      figure: `${issued} stamped`,
      health: issued > 0 ? "good" : "quiet",
      note: issued > 0 ? "Stamped onto every issued PDF" : "Stamped onto the first PDF you issue",
      action: { label: "Open a credential's QR", href: "/dashboard/documents" },
    },
    {
      title: "Verification",
      what: "An employer, school or officer scans the QR code, types the document number, or uploads the PDF.",
      figure: `${checks} checks in the last 30 days`,
      health: checks > 0 ? "good" : "quiet",
      note: checks > 0 ? "Documents are being checked" : "No one has checked a document yet",
      action: { label: "See who checked", href: "/dashboard/verifications", permission: "view_verifications" },
    },
    {
      title: "Tamper detection",
      what: "Every check compares the file and its details with what was signed. Anything altered is flagged immediately.",
      figure: `${tampered} altered ${tampered === 1 ? "file" : "files"} caught`,
      health: tampered > 0 ? "attention" : checks > 0 ? "good" : "quiet",
      note: tampered > 0 ? "Someone presented an altered copy" : "No altered copies seen",
      action: { label: "Run the tamper check", href: "/dashboard/integrity", permission: "approve_documents" },
    },
    {
      title: "Authenticity result",
      what: "The person checking sees a plain answer: genuine, withdrawn, expired, not found, or not the original.",
      figure: checks > 0 ? `${genuine} of ${checks} came back genuine` : null,
      health: checks > 0 ? "good" : "quiet",
      note: checks > 0 ? "Results shown instantly" : "Appears after the first check",
      action: { label: "See the reports", href: "/dashboard/reports" },
    },
    {
      title: "Audit record",
      what: "Every issue, change, download and check is written to a tamper-evident log that cannot be edited afterwards.",
      figure: `${auditTotal} recorded actions`,
      health: auditTotal > 0 ? "good" : "quiet",
      note: auditTotal > 0 ? "Everything is recorded" : "Nothing recorded yet",
      action: { label: "Open the audit log", href: "/dashboard/audit-logs", permission: "view_audit_logs" },
    },
  ];
}

export default function WorkflowPage() {
  const { user } = useDashboardAuth();
  const role = user.effective_role ?? user.role;
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const [summary, audit] = await Promise.all([getReportSummary(), listInstitutionAuditLogs(1, 0, EMPTY_LOG_FILTERS)]);
      setSteps(buildSteps(summary, audit.total, user.plan_name));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Could not load the workflow.");
    }
  }, [user.plan_name]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <PageHeader
        title="How a document travels through DDVS"
        subtitle="From your institution to an audit record, in eight steps. The figures are live for the last 30 days, and each step takes you to its screen."
      />

      {problem && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <p className="font-semibold">We could not load the figures.</p>
          <p className="mt-1">{problem}</p>
          <button type="button" onClick={() => void load()} className="btn btn-outline mt-3 px-3 py-2 text-xs">
            Try again
          </button>
        </div>
      )}

      {!steps && !problem && <CardSkeleton />}

      {steps && (
        <ol className="relative space-y-0">
          {steps.map((step, index) => {
            const health = HEALTH_STYLE[step.health];
            const allowed = !step.action || !step.action.permission || hasPermission(role, step.action.permission);
            const last = index === steps.length - 1;
            return (
              <li key={step.title} className="relative flex gap-4 pb-6 sm:gap-5">
                {!last && <span className="absolute left-5 top-11 -ml-px h-[calc(100%-2.75rem)] w-0.5 bg-slate-200" aria-hidden="true" />}
                <span
                  className="relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-semibold text-white shadow-sm ring-4 ring-white"
                  aria-hidden="true"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold text-slate-900">
                      <span className="sr-only">Step {index + 1}: </span>
                      {step.title}
                    </h2>
                    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${health.text}`}>
                      <span className={`h-2.5 w-2.5 rounded-full ${health.dot}`} aria-hidden="true" />
                      <span className="sr-only">Status: </span>
                      {health.label}
                    </span>
                  </div>
                  <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-600">{step.what}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-slate-700">
                      {step.figure && <span className="font-semibold text-slate-900">{step.figure}</span>}
                      {step.figure && <span className="text-slate-400"> · </span>}
                      <span>{step.note}</span>
                    </p>
                    {step.action && allowed && (
                      <Link href={step.action.href} className="btn btn-outline px-3 py-2 text-xs">
                        {step.action.label}
                      </Link>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

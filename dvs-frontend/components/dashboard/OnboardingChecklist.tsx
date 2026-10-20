"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { getInstitutionSettings } from "@/lib/services/institutions";
import { listStudents } from "@/lib/services/students";

type OnboardingChecklistProps = {
  institutionId: string;
  documentCount: number;
};

type ChecklistState = {
  hasLogo: boolean;
  hasStudent: boolean;
  hasDocument: boolean;
  hasStudentsEnabled: boolean;
  loading: boolean;
};

export default function OnboardingChecklist({
  institutionId,
  documentCount,
}: OnboardingChecklistProps) {
  const [state, setState] = useState<ChecklistState>({
    hasLogo: false,
    hasStudent: false,
    hasDocument: documentCount > 0,
    hasStudentsEnabled: true,
    loading: true,
  });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const key = `dvs_onboarding_dismissed_${institutionId}`;
    setDismissed(localStorage.getItem(key) === "1");
  }, [institutionId]);

  useEffect(() => {
    async function load() {
      try {
        const [settings, students] = await Promise.all([
          getInstitutionSettings(),
          listStudents().catch(() => []),
        ]);
        setState({
          hasLogo: Boolean(settings.logo_url?.trim()),
          hasStudent: students.length > 0,
          hasDocument: documentCount > 0,
          hasStudentsEnabled: settings.has_students,
          loading: false,
        });
      } catch {
        setState((prev) => ({ ...prev, loading: false }));
      }
    }
    void load();
  }, [documentCount]);

  if (dismissed || state.loading) return null;

  const steps = [
    {
      id: "logo",
      done: state.hasLogo,
      title: "Upload your institution logo",
      detail: "Shown on public verification results.",
      href: "/dashboard/settings",
    },
    ...(state.hasStudentsEnabled
      ? [
          {
            id: "student",
            done: state.hasStudent,
            title: "Register your first participant",
            detail: "Link documents to student records.",
            href: "/dashboard/students/new",
          },
        ]
      : []),
    {
      id: "document",
      done: state.hasDocument,
      title: "Issue your first document",
      detail: "Upload a PDF — DDVS stamps it with a QR code.",
      href: "/dashboard/documents/new",
    },
  ];

  const completed = steps.filter((s) => s.done).length;
  if (completed === steps.length) return null;

  function dismiss() {
    localStorage.setItem(`dvs_onboarding_dismissed_${institutionId}`, "1");
    setDismissed(true);
  }

  return (
    <section aria-labelledby="institution-setup-title" className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">
            Setup
          </p>
          <h2 id="institution-setup-title" className="mt-1 font-sans text-lg font-semibold text-slate-900">
            Finish setting up your institution
          </h2>
          <p className="mt-1 text-sm text-slate-600" aria-live="polite">
            {completed} of {steps.length} steps complete. {" "}
            Follow these steps so your team can issue trusted documents right away.
          </p>
        </div>
        <button type="button" onClick={dismiss} className="min-h-10 rounded-md px-3 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900">
          Dismiss
        </button>
      </div>
      <ol className="mt-4 space-y-2">
        {steps.map((step, index) => (
          <li
            key={step.id}
            className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${
              step.done ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-slate-50/60"
            }`}
          >
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                step.done ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"
              }`}
            >
              {step.done ? "✓" : index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-medium ${step.done ? "text-emerald-800" : "text-slate-800"}`}>
                {step.title}
              </p>
              {!step.done && <p className="text-xs text-slate-500">{step.detail}</p>}
            </div>
            {!step.done && (
              <Link href={step.href} className="btn btn-outline min-h-10 shrink-0 py-1.5 text-xs">
                Continue
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

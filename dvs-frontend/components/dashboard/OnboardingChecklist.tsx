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
    <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-amber-700">
            Getting started
          </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">
            Complete your institution setup ({completed}/{steps.length})
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Follow these steps so your team can issue trusted documents right away.
          </p>
        </div>
        <button type="button" onClick={dismiss} className="text-xs text-slate-500 hover:text-slate-700">
          Dismiss
        </button>
      </div>
      <ol className="mt-4 space-y-2">
        {steps.map((step, index) => (
          <li
            key={step.id}
            className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${
              step.done ? "border-emerald-200 bg-emerald-50/60" : "border-white bg-white"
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
              <Link href={step.href} className="btn btn-primary shrink-0 py-1.5 text-xs">
                Go
              </Link>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

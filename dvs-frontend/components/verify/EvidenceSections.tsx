import React from "react";
import type { VerifyData } from "@/lib/services/verification";

export const DOCUMENT_TYPE_LABELS: Record<string, string> = {
  DEG: "Bachelor Degree",
  TRN: "Training Certificate",
  CRS: "Course Certificate",
  LIC: "License",
  CRT: "Certificate",
  DIP: "Diploma",
};

/** The API sends the type title-cased ("Dip"), so match case-insensitively. */
export function documentTypeLabel(value?: string | null): string | undefined {
  if (!value) return undefined;
  return DOCUMENT_TYPE_LABELS[value.trim().toUpperCase()] ?? value;
}

export function Row({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <tr className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60 transition-colors">
      <td className="py-2.5 pr-4 text-xs font-semibold uppercase tracking-wide text-slate-400 w-36 sm:w-44 align-top shrink-0">{label}</td>
      <td className="py-2.5 text-sm text-slate-800 break-words min-w-0">{value}</td>
    </tr>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-3 text-[0.65rem] font-bold uppercase tracking-[0.14em] text-slate-400 flex items-center gap-2">
      <span className="inline-block h-px w-3 bg-slate-300" aria-hidden="true" />
      {children}
    </p>
  );
}

export function MetaRow({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined || value === "") return null;
  return <Row label={label} value={String(value)} />;
}

export default function EvidenceSections({ data }: { data: VerifyData }) {
  const meta = (data.document_metadata ?? {}) as Record<string, unknown>;
  const holderLabel = data.holder_label || "Holder";
  const et = data.evidence_type;

  if (et === "full_transcript") {
    const hasStudent = Boolean(data.student_number);
    const hasAcademicRecords = (data.academic_records?.length ?? 0) > 0;
    return (
      <>
        {hasStudent && (
          <div>
            <SectionLabel>{holderLabel} Information</SectionLabel>
            <table className="w-full">
              <tbody>
                <Row label="Full Name" value={<span className="font-semibold">{data.holder_name}</span>} />
                <Row label={`${holderLabel} Number`} value={<span className="font-mono">{data.student_number}</span>} />
                <Row label="Program" value={data.student_program} />
                <Row label="Department" value={data.student_department} />
                <Row label="Level" value={data.student_level} />
                <Row label="Enrolled" value={data.enrollment_year} />
                <Row label="Graduated" value={data.graduation_year} />
              </tbody>
            </table>
          </div>
        )}
        <div>
          <SectionLabel>Document Details</SectionLabel>
          <table className="w-full">
            <tbody>
              {!hasStudent && <Row label="Holder Name" value={<span className="font-semibold">{data.holder_name}</span>} />}
              <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
              {!hasStudent && <Row label="Department" value={data.department} />}
              <Row label="Grade / Class" value={data.grade_class} />
              <Row label="Issue Year" value={data.issue_year} />
            </tbody>
          </table>
        </div>
        {hasAcademicRecords && (
          <div>
            <SectionLabel>Academic Records</SectionLabel>
            {/* Phones: one card per course with the grade up front (a wide table hides the grade off-screen) */}
            <ul className="space-y-2 sm:hidden" aria-label="Academic records">
              {data.academic_records!.map((r, i) => (
                <li key={i} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-snug text-slate-800">{r.course_name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {[r.course_code, r.academic_year, r.semester ? `Semester ${r.semester}` : null]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {r.grade ? (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-sm font-bold text-emerald-800">
                        {r.grade}
                      </span>
                    ) : null}
                    {r.score != null ? (
                      <p className="mt-1 text-xs tabular-nums text-slate-500">{r.score}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-x-auto sm:block">
              <div className="inline-block min-w-full align-middle">
                <div className="overflow-hidden rounded-lg border border-slate-200">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Course</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Grade</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Score</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Code</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Year</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">Semester</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.academic_records!.map((r, i) => (
                        <tr key={i} className={`border-t border-slate-100 ${i % 2 === 0 ? "bg-white" : "bg-slate-50/60"}`}>
                          <td className="px-4 py-2.5 font-medium text-slate-800">{r.course_name}</td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            {r.grade ? (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                                {r.grade}
                              </span>
                            ) : "—"}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 tabular-nums">{r.score ?? "—"}</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{r.course_code ?? "—"}</td>
                          <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{r.academic_year ?? "—"}</td>
                          <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{r.semester ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  if (et === "training_record") {
    return (
      <div>
        <SectionLabel>{holderLabel} & Training Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={`${holderLabel} ID`} value={<span className="font-mono">{data.student_number}</span>} />}
            <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
            <Row label="Issue Year" value={data.issue_year} />
            <MetaRow label="Duration" value={meta.duration} />
            <MetaRow label="Sessions" value={meta.sessions} />
            <MetaRow label="Certified by" value={meta.assessor_name} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "completion") {
    return (
      <div>
        <SectionLabel>{holderLabel} & Completion Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={`${holderLabel} ID`} value={<span className="font-mono">{data.student_number}</span>} />}
            <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
            <Row label="Issue Year" value={data.issue_year} />
            <MetaRow label="Duration" value={meta.duration} />
            <MetaRow label="Certified by" value={meta.assessor_name} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "attendance") {
    return (
      <div>
        <SectionLabel>Attendance Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            <MetaRow label="Event" value={meta.event_name} />
            <MetaRow label="Event Date" value={meta.event_date} />
            <MetaRow label="Attendance Duration" value={meta.attendance_duration} />
            <MetaRow label="Confirmation Method" value={meta.confirmation_method} />
            <MetaRow label="Reference Number" value={meta.reference_number} />
            <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "membership") {
    const ms = data.membership_status;
    return (
      <div>
        <SectionLabel>Membership Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={`${holderLabel} ID`} value={<span className="font-mono">{data.student_number}</span>} />}
            <MetaRow label="Membership Type" value={meta.membership_type} />
            <MetaRow label="Valid From" value={meta.valid_from} />
            <MetaRow label="Valid Until" value={meta.valid_until} />
            {ms && (
              <Row
                label="Membership Status"
                value={
                  <span className={ms === "ACTIVE" ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                    {ms === "ACTIVE" ? "✓ ACTIVE" : "✗ EXPIRED"}
                  </span>
                }
              />
            )}
            <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "clearance") {
    const cs = data.clearance_status;
    return (
      <div>
        <SectionLabel>Clearance Details</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            <MetaRow label="Clearance Type" value={meta.clearance_type} />
            <MetaRow label="Issue Date" value={meta.issue_date} />
            <MetaRow label="Valid Until" value={meta.valid_until} />
            {cs && (
              <Row
                label="Status"
                value={
                  <span className={cs === "VALID" ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                    {cs === "VALID" ? "✓ VALID" : "✗ EXPIRED"}
                  </span>
                }
              />
            )}
            <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
            <Row label="Issue Year" value={data.issue_year} />
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div>
      <SectionLabel>Document Details</SectionLabel>
      <table className="w-full">
        <tbody>
          <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
          <Row label="Document Type" value={documentTypeLabel(data.document_type)} />
          <Row label="Department" value={data.department} />
          <Row label="Grade / Class" value={data.grade_class} />
          <Row label="Issue Year" value={data.issue_year} />
        </tbody>
      </table>
    </div>
  );
}

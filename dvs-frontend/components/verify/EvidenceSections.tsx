import React from "react";
import type { VerifyData } from "@/lib/services/verification";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { isMessageKey } from "@/lib/i18n/messages";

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
    <tr className="border-b border-slate-100 last:border-b-0">
      <th
        scope="row"
        className="w-36 py-2.5 pr-4 text-left align-top text-xs font-semibold uppercase tracking-[0.04em] text-slate-500 sm:w-44"
      >
        {label}
      </th>
      <td className="min-w-0 break-words py-2.5 text-sm text-slate-900">{value}</td>
    </tr>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-2 border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-[0.08em] text-slate-600">
      {children}
    </h2>
  );
}

export function MetaRow({ label, value }: { label: string; value: unknown }) {
  if (value === null || value === undefined || value === "") return null;
  return <Row label={label} value={String(value)} />;
}

export default function EvidenceSections({ data }: { data: VerifyData }) {
  const { t } = useLanguage();
  const meta = (data.document_metadata ?? {}) as Record<string, unknown>;
  // The holder label ("Student", "Trainee"…) is the institution's own word, so it is shown as the institution wrote it.
  const holderLabel = data.holder_label || t("ev.holderDefault");
  const typeLabel = (value?: string | null) => {
    const key = `doctype.${(value ?? "").trim().toUpperCase()}`;
    return isMessageKey(key) ? t(key) : documentTypeLabel(value);
  };
  const et = data.evidence_type;

  if (et === "full_transcript") {
    const hasStudent = Boolean(data.student_number);
    const hasAcademicRecords = (data.academic_records?.length ?? 0) > 0;
    return (
      <>
        {hasStudent && (
          <div>
            <SectionLabel>{t("ev.holderInformation", { holder: holderLabel })}</SectionLabel>
            <table className="w-full">
              <tbody>
                <Row label={t("ev.fullName")} value={<span className="font-semibold">{data.holder_name}</span>} />
                <Row label={t("ev.holderNumber", { holder: holderLabel })} value={<span className="font-mono">{data.student_number}</span>} />
                <Row label={t("ev.program")} value={data.student_program} />
                <Row label={t("ev.department")} value={data.student_department} />
                <Row label={t("ev.level")} value={data.student_level} />
                <Row label={t("ev.enrolled")} value={data.enrollment_year} />
                <Row label={t("ev.graduated")} value={data.graduation_year} />
              </tbody>
            </table>
          </div>
        )}
        <div>
          <SectionLabel>{t("ev.documentDetails")}</SectionLabel>
          <table className="w-full">
            <tbody>
              {!hasStudent && <Row label={t("ev.holderName")} value={<span className="font-semibold">{data.holder_name}</span>} />}
              <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
              {!hasStudent && <Row label={t("ev.department")} value={data.department} />}
              <Row label={t("ev.gradeClass")} value={data.grade_class} />
              <Row label={t("ev.issueYear")} value={data.issue_year} />
            </tbody>
          </table>
        </div>
        {hasAcademicRecords && (
          <div>
            <SectionLabel>{t("ev.academicRecords")}</SectionLabel>
            {/* Phones: one card per course with the grade up front (a wide table hides the grade off-screen) */}
            <ul className="space-y-2 sm:hidden" aria-label={t("ev.academicRecordsAria")}>
              {data.academic_records!.map((r, i) => (
                <li key={i} className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold leading-snug text-slate-800">{r.course_name}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {[r.course_code, r.academic_year, r.semester ? t("ev.semester", { n: r.semester }) : null]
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
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">{t("ev.course")}</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">{t("ev.grade")}</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">{t("ev.score")}</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">{t("ev.code")}</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">{t("ev.year")}</th>
                        <th className="px-4 py-2 text-left font-medium whitespace-nowrap">{t("ev.semesterHeader")}</th>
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
        <SectionLabel>{t("ev.trainingDetails", { holder: holderLabel })}</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={t("ev.holderId", { holder: holderLabel })} value={<span className="font-mono">{data.student_number}</span>} />}
            <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
            <Row label={t("ev.issueYear")} value={data.issue_year} />
            <MetaRow label={t("ev.duration")} value={meta.duration} />
            <MetaRow label={t("ev.sessions")} value={meta.sessions} />
            <MetaRow label={t("ev.certifiedBy")} value={meta.assessor_name} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "completion") {
    return (
      <div>
        <SectionLabel>{t("ev.completionDetails", { holder: holderLabel })}</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={t("ev.holderId", { holder: holderLabel })} value={<span className="font-mono">{data.student_number}</span>} />}
            <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
            <Row label={t("ev.issueYear")} value={data.issue_year} />
            <MetaRow label={t("ev.duration")} value={meta.duration} />
            <MetaRow label={t("ev.certifiedBy")} value={meta.assessor_name} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "attendance") {
    return (
      <div>
        <SectionLabel>{t("ev.attendanceDetails")}</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            <MetaRow label={t("ev.event")} value={meta.event_name} />
            <MetaRow label={t("ev.eventDate")} value={meta.event_date} />
            <MetaRow label={t("ev.attendanceDuration")} value={meta.attendance_duration} />
            <MetaRow label={t("ev.confirmationMethod")} value={meta.confirmation_method} />
            <MetaRow label={t("ev.referenceNumber")} value={meta.reference_number} />
            <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "membership") {
    const ms = data.membership_status;
    return (
      <div>
        <SectionLabel>{t("ev.membershipDetails")}</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            {data.student_number && <Row label={t("ev.holderId", { holder: holderLabel })} value={<span className="font-mono">{data.student_number}</span>} />}
            <MetaRow label={t("ev.membershipType")} value={meta.membership_type} />
            <MetaRow label={t("ev.validFrom")} value={meta.valid_from} />
            <MetaRow label={t("ev.validUntil")} value={meta.valid_until} />
            {ms && (
              <Row
                label={t("ev.membershipStatus")}
                value={
                  <span className={ms === "ACTIVE" ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                    {ms === "ACTIVE" ? t("ev.active") : t("ev.expired")}
                  </span>
                }
              />
            )}
            <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
          </tbody>
        </table>
      </div>
    );
  }

  if (et === "clearance") {
    const cs = data.clearance_status;
    return (
      <div>
        <SectionLabel>{t("ev.clearanceDetails")}</SectionLabel>
        <table className="w-full">
          <tbody>
            <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
            <MetaRow label={t("ev.clearanceType")} value={meta.clearance_type} />
            <MetaRow label={t("ev.issueDate")} value={meta.issue_date} />
            <MetaRow label={t("ev.validUntil")} value={meta.valid_until} />
            {cs && (
              <Row
                label={t("ev.status")}
                value={
                  <span className={cs === "VALID" ? "font-semibold text-green-700" : "font-semibold text-red-700"}>
                    {cs === "VALID" ? t("ev.valid") : t("ev.expired")}
                  </span>
                }
              />
            )}
            <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
            <Row label={t("ev.issueYear")} value={data.issue_year} />
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div>
      <SectionLabel>{t("ev.documentDetails")}</SectionLabel>
      <table className="w-full">
        <tbody>
          <Row label={holderLabel} value={<span className="font-semibold">{data.holder_name}</span>} />
          <Row label={t("ev.documentType")} value={typeLabel(data.document_type)} />
          <Row label={t("ev.department")} value={data.department} />
          <Row label={t("ev.gradeClass")} value={data.grade_class} />
          <Row label={t("ev.issueYear")} value={data.issue_year} />
        </tbody>
      </table>
    </div>
  );
}

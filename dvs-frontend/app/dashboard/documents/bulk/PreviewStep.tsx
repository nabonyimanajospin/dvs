"use client";

import { useState } from "react";
import { typeLabel, type MatchItem } from "@/lib/bulk-match";
import type { CertificateStudent, DocumentAllowance } from "@/lib/services/documents";
import { describePosition } from "@/lib/qr-placement";
import { describeValidity, validityProblem, type Validity } from "@/lib/bulk-validity";
import StampPreview from "./StampPreview";

type PreviewStepProps = {
  items: MatchItem[];
  leftOut: MatchItem[];
  students: CertificateStudent[];
  filesByName: Map<string, File>;
  qrPosition: string;
  reviewed: string[];
  onReview: (key: string) => void;
  onEdit: (key: string) => void;
  /** People without an email who get a PIN. */
  pinFor: string[];
  onChangeQr: () => void;
  onBackToMatching: () => void;
  isAdmin: boolean;
  allowance: DocumentAllowance | null;
  overQuota: boolean;
  validity: Validity;
  onValidity: (validity: Validity) => void;
  termsAgreed: boolean;
  onTerms: (value: boolean) => void;
  loading: boolean;
  onGenerate: () => void;
};

export default function PreviewStep(props: PreviewStepProps) {
  const { items, leftOut, students, filesByName, qrPosition, reviewed, loading } = props;
  const [index, setIndex] = useState(0);
  const safeIndex = Math.min(index, Math.max(items.length - 1, 0));
  const current = items[safeIndex];
  const personOf = (item: MatchItem) => students.find((student) => student.student_number === item.studentNumber);
  const reviewedCount = items.filter((item) => reviewed.includes(item.key)).length;

  return (
    <section className="card !p-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Preview the documents</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {items.length} document{items.length === 1 ? "" : "s"}, each with its own QR code. {reviewedCount} checked. Nothing is registered until you press Generate.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline text-sm" onClick={props.onBackToMatching}>← Back to matching</button>
          <button type="button" className="btn btn-outline text-sm" onClick={props.onChangeQr}>← QR position</button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 text-sm text-slate-600">
        <span>QR code position: <strong className="text-slate-900">{describePosition(qrPosition)}</strong>. Applied to every document.</span>
        <button type="button" className="text-xs font-semibold text-brand-700 hover:underline" onClick={props.onChangeQr}>Change</button>
      </div>

      <div>
        <table className="table-stack w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-2 font-semibold">Person</th>
              <th className="px-4 py-2 font-semibold">Student ID</th>
              <th className="px-4 py-2 font-semibold">Email</th>
              <th className="px-4 py-2 font-semibold">Document</th>
              <th className="px-4 py-2 font-semibold">File</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {items.map((item, row) => {
              const person = personOf(item);
              const isReviewed = reviewed.includes(item.key);
              return (
                <tr key={item.key} onClick={() => setIndex(row)} className={`cursor-pointer border-t border-slate-100 ${row === safeIndex ? "bg-brand-50" : "hover:bg-slate-50"}`}>
                  <td data-label="Person" className="px-4 py-3 font-semibold text-slate-900">
                    {person?.full_name}
                    {isReviewed && <span className="ml-2 text-xs font-semibold text-emerald-700">Reviewed</span>}
                  </td>
                  <td data-label="Student ID" className="px-4 py-3 text-slate-600">{item.studentNumber}</td>
                  <td data-label="Email" className="px-4 py-3 text-slate-600">{person?.email || (item.studentNumber && props.pinFor.includes(item.studentNumber) ? "PIN" : "—")}</td>
                  <td data-label="Document" className="px-4 py-3 text-slate-600">{typeLabel(item.documentType).split(" — ")[0]}</td>
                  <td data-label="File" className="px-4 py-3 text-slate-500">{item.filename}</td>
                  <td data-label="" className="px-4 py-3">
                    <button type="button" className="btn btn-outline text-xs" onClick={(event) => { event.stopPropagation(); props.onEdit(item.key); }}>Edit</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {current && (
        <div className="border-t border-slate-200 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-slate-900">
              {personOf(current)?.full_name} · {typeLabel(current.documentType).split(" — ")[0]}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-outline text-xs disabled:opacity-40" disabled={safeIndex === 0} onClick={() => setIndex(safeIndex - 1)}>← Previous</button>
              <button type="button" className="btn btn-outline text-xs disabled:opacity-40" disabled={safeIndex >= items.length - 1} onClick={() => setIndex(safeIndex + 1)}>Next →</button>
              <button type="button" className={`btn text-xs ${reviewed.includes(current.key) ? "btn-outline" : "btn-primary"}`} onClick={() => props.onReview(current.key)}>
                {reviewed.includes(current.key) ? "✓ Reviewed" : "Mark as reviewed"}
              </button>
              <button type="button" className="btn btn-outline text-xs" onClick={() => props.onEdit(current.key)}>Edit</button>
            </div>
          </div>
          <div className="mx-auto max-w-3xl">
            <StampPreview file={filesByName.get(current.filename.toLowerCase())} position={qrPosition} />
            <p className="mt-2 text-xs text-slate-500">Document {safeIndex + 1} of {items.length} · from <code>{current.filename}</code>. The real ID is added when you generate.</p>
          </div>
        </div>
      )}

      {leftOut.length > 0 && (
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          Not in this batch: {leftOut.map((item) => item.filename).join(", ")}
        </p>
      )}

      <div className="space-y-2 border-t border-slate-200 px-5 py-4">
        <p className="text-sm font-semibold text-slate-900">How long do these documents stay valid?</p>
        <div role="radiogroup" aria-label="Validity of the documents" className="flex flex-wrap gap-2">
          {([
            ["never", "Never expires"],
            ["date", "Until a date"],
            ["after", "After a period"],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={props.validity.mode === mode}
              onClick={() =>
                props.onValidity(mode === "never" ? { mode: "never" } : mode === "date" ? { mode: "date", date: "" } : { mode: "after", amount: 1, unit: "years" })
              }
              className={`rounded-lg border px-3 py-1.5 text-sm ${props.validity.mode === mode ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-brand-400"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {props.validity.mode === "date" && (
          <input
            type="date"
            aria-label="Last day the documents are valid"
            className="input max-w-xs"
            min={new Date().toISOString().slice(0, 10)}
            value={props.validity.date}
            onChange={(event) => props.onValidity({ mode: "date", date: event.target.value })}
          />
        )}
        {props.validity.mode === "after" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-700">Valid for</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              aria-label="How many months or years the documents are valid"
              className="input w-24"
              value={Number.isFinite(props.validity.amount) ? props.validity.amount : ""}
              onChange={(event) => props.onValidity({ mode: "after", amount: event.target.value === "" ? Number.NaN : Number(event.target.value), unit: props.validity.mode === "after" ? props.validity.unit : "years" })}
            />
            <select
              aria-label="Unit of time"
              className="input w-28 bg-white"
              value={props.validity.unit}
              onChange={(event) => props.onValidity({ mode: "after", amount: props.validity.mode === "after" ? props.validity.amount : 1, unit: event.target.value === "months" ? "months" : "years" })}
            >
              <option value="months">months</option>
              <option value="years">years</option>
            </select>
            <span className="text-sm text-slate-500">from today</span>
          </div>
        )}
        {validityProblem(props.validity) ? (
          <p role="alert" className="text-sm text-amber-800">{validityProblem(props.validity)}</p>
        ) : (
          <p className="text-sm text-slate-600">Every document in this batch {describeValidity(props.validity)}.{props.validity.mode === "never" ? "" : " After that, verification shows “Expired”."}</p>
        )}
      </div>

      <div className="space-y-3 border-t border-slate-200 bg-slate-50 px-5 py-4">
        {props.allowance?.applies && props.allowance.remaining !== null && props.allowance.limit !== null && (
          <p
            role={props.overQuota ? "alert" : "status"}
            className={`rounded-lg border px-3 py-2 text-sm ${props.overQuota ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 bg-white text-slate-700"}`}
          >
            {props.overQuota
              ? `This batch has ${items.length} documents but you can issue ${props.allowance.remaining} more on your ${props.allowance.plan_name ?? "plan"}. You can preview everything, but not generate all of it.`
              : `You can issue ${props.allowance.remaining} more on your ${props.allowance.plan_name ?? "plan"}${typeof props.allowance.days_left === "number" ? ` (${props.allowance.days_left} day${props.allowance.days_left === 1 ? "" : "s"} left)` : ""}. This batch uses ${items.length}.`}
          </p>
        )}
        <p className="text-sm text-slate-600">
          {props.isAdmin
            ? "You are an institution administrator, so a registered document is available to the holder immediately. They sign in with the email on the student register, or use the PIN you give them."
            : "You are a registrar, so these records wait for an institution administrator to approve them. The holder can open the document after that approval."}
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-800">
          <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={props.termsAgreed} onChange={(event) => props.onTerms(event.target.checked)} />
          I confirm that these document records are authorized for issuance.
        </label>
        <button type="button" className="btn btn-primary" disabled={loading || items.length === 0 || Boolean(validityProblem(props.validity)) || (!props.termsAgreed && !props.overQuota)} onClick={props.onGenerate}>
          {loading ? "Registering & stamping…" : `Generate ${items.length} document${items.length === 1 ? "" : "s"}`}
        </button>
      </div>
    </section>
  );
}

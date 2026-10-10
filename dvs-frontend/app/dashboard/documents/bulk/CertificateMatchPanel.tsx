"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { unzipSync } from "fflate";
import StatusBadge from "@/components/StatusBadge";
import {
  downloadStampedDocumentsZip,
  matchCertificates,
  registerMatchedCertificates,
  type BulkResult,
  type CertificateProposal,
  type CertificateStudent,
} from "@/lib/services/documents";
import { showToast } from "@/lib/toast";
import { resolveApiBase } from "@/lib/api";
import { listStudentPage, type StudentListItem } from "@/lib/services/students";

const DOCUMENT_TYPES = [
  { code: "DEG", label: "Degree (DEG) — Bachelor, Master, PhD" },
  { code: "CRT", label: "Certificate (CRT) — Completion, Achievement, Diploma" },
  { code: "TRN", label: "Academic Transcript (TRN) — Official Grade Record" },
  { code: "CRS", label: "Course certificate (CRS) — Short Course / Workshop" },
  { code: "LIC", label: "Professional Licence (LIC) — Board Accreditation" },
];

type Choice = {
  status: "pending" | "kept" | "left-out";
  studentNumber: string | null;
  documentType: string;
};

type Props = {
  role: string;
};

function fileKey(name: string) {
  return name.toLowerCase();
}

async function pdfsFromZip(zip: File): Promise<File[]> {
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const pdfs: File[] = [];
  let total = 0;
  for (const [path, data] of Object.entries(entries)) {
    if (path.includes("__MACOSX") || path.endsWith("/")) continue;
    const base = path.split("/").pop() || "";
    if (!base || base.startsWith(".") || !base.toLowerCase().endsWith(".pdf")) continue;
    total += data.byteLength;
    if (pdfs.length >= 200 || total > 100 * 1024 * 1024) {
      throw new Error("A batch can contain at most 200 PDFs, or 100 MB.");
    }
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    pdfs.push(new File([copy], base, { type: "application/pdf" }));
  }
  pdfs.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }));
  if (!pdfs.length) throw new Error("That ZIP does not contain a PDF.");
  return pdfs;
}

export default function CertificateMatchPanel({ role }: Props) {
  const isAdmin = role === "institution_admin";
  const [files, setFiles] = useState<File[]>([]);
  const [pdfZip, setPdfZip] = useState<File | null>(null);
  const [proposals, setProposals] = useState<CertificateProposal[]>([]);
  const [students, setStudents] = useState<CertificateStudent[]>([]);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [step, setStep] = useState<"upload" | "review" | "check" | "done">("upload");
  const [loading, setLoading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [recipientQuery, setRecipientQuery] = useState("");
  const [recipientHits, setRecipientHits] = useState<StudentListItem[]>([]);
  const [selectedRecipients, setSelectedRecipients] = useState<Record<string, StudentListItem>>({});
  const [searchingRecipients, setSearchingRecipients] = useState(false);
  const recipientSearchSequence = useRef(0);
  const [checkIndex, setCheckIndex] = useState(0);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [qrPosition, setQrPosition] = useState<string>("bottom_right");
  const [downloadingZip, setDownloadingZip] = useState(false);

  async function handleDownloadAllZip() {
    if (!result) return;
    const docIds = result.registered.map((r) => r.public_document_id).filter(Boolean);
    if (!docIds.length) return;
    setDownloadingZip(true);
    try {
      const blob = await downloadStampedDocumentsZip(docIds);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `stamped_certificates_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast("ZIP archive downloaded successfully!", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Download failed.", "error");
    } finally {
      setDownloadingZip(false);
    }
  }

  const filesByName = useMemo(() => new Map(files.map((file) => [fileKey(file.name), file])), [files]);
  const pending = proposals.filter((item) => choices[item.filename]?.status === "pending");
  const kept = proposals.filter((item) => choices[item.filename]?.status === "kept");
  const current = pending[0] ?? null;
  const previewFile = step === "check"
    ? filesByName.get(fileKey(kept[checkIndex]?.filename || ""))
    : current ? filesByName.get(fileKey(current.filename)) : undefined;

  useEffect(() => {
    if (!previewFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(previewFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [previewFile]);

  function typeTaken(filename: string, studentNumber: string, documentType: string) {
    return proposals.some((item) => {
      if (item.filename === filename) return false;
      const choice = choices[item.filename];
      return choice?.status === "kept" && choice.studentNumber === studentNumber && choice.documentType === documentType;
    });
  }

  function keep(filename: string, student: CertificateStudent, documentType: string) {
    if (typeTaken(filename, student.student_number, documentType)) {
      showToast(`${student.full_name} already has this document type in the batch. Choose another type or leave this file out.`, "error");
      return;
    }
    setChoices((currentChoices) => ({
      ...currentChoices,
      [filename]: { status: "kept", studentNumber: student.student_number, documentType },
    }));
    setQuery("");
  }

  async function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    setUploadError(null);
    if (incoming.some((file) => file.name.toLowerCase().endsWith(".zip")) && incoming.length !== 1) {
      setUploadError("Choose one ZIP, or select the PDF files together.");
      return;
    }
    const zip = incoming.length === 1 && incoming[0].name.toLowerCase().endsWith(".zip") ? incoming[0] : null;
    if (zip) {
      if (zip.size > 100 * 1024 * 1024) {
        setUploadError("The ZIP is larger than the 100 MB upload limit.");
        return;
      }
      setPdfZip(zip);
      setFiles([]);
      await readCertificates([], zip);
      return;
    }
    const next = [...files];
    const seen = new Set(next.map((file) => fileKey(file.name)));
    try {
      for (const file of incoming) {
        const expanded = file.name.toLowerCase().endsWith(".zip") ? await pdfsFromZip(file) : [file];
        for (const pdf of expanded) {
          if (!pdf.name.toLowerCase().endsWith(".pdf")) {
            showToast(`${pdf.name} is not a PDF.`, "error");
            continue;
          }
          const key = fileKey(pdf.name);
          if (seen.has(key)) {
            showToast(`${pdf.name} is already in this batch.`, "error");
            continue;
          }
          seen.add(key);
          next.push(pdf);
        }
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "The ZIP could not be opened.");
      return;
    }
    if (next.length > 200) {
      setUploadError("A batch can contain at most 200 PDFs.");
      return;
    }
    setPdfZip(null);
    if (next.length > 0) {
      setFiles(next);
      await readCertificates(next, null);
    }
  }

  async function readCertificates(filesToRead: File[] = files, zipToRead: File | null = pdfZip) {
    if (!filesToRead.length && !zipToRead) {
      showToast("Add the document PDFs first.", "error");
      return;
    }
    setLoading(true);
    setUploadError(null);
    try {
      const match = await matchCertificates(filesToRead, zipToRead, Object.keys(selectedRecipients));
      const previewFiles = zipToRead ? await pdfsFromZip(zipToRead) : filesToRead;
      const initial: Record<string, Choice> = {};
      for (const proposal of match.proposals) {
        if (proposal.decision === "matched" && proposal.student_number) {
          initial[proposal.filename] = { status: "kept", studentNumber: proposal.student_number, documentType: proposal.document_type };
        } else if (proposal.decision === "duplicate-file") {
          initial[proposal.filename] = { status: "left-out", studentNumber: null, documentType: proposal.document_type };
        } else {
          initial[proposal.filename] = { status: "pending", studentNumber: proposal.student_number, documentType: proposal.document_type };
        }
      }
      setProposals(match.proposals);
      setFiles(previewFiles);
      setStudents(match.students);
      setChoices(initial);
      setTermsAgreed(false);
      setResult(null);
      setCheckIndex(0);
      const needsDecision = match.proposals.some((proposal) => initial[proposal.filename].status === "pending");
      setStep(needsDecision ? "review" : "check");
    } catch (err) {
      const message = err instanceof Error ? err.message : "The documents could not be read.";
      setUploadError(message);
      showToast(message, "error");
    } finally {
      setLoading(false);
    }
  }

  async function approveBatch() {
    if (!termsAgreed) {
      showToast("Confirm that these records are authorized before registering them.", "error");
      return;
    }
    const assignments = kept.flatMap((proposal) => {
      const choice = choices[proposal.filename];
      if (!choice?.studentNumber) return [];
      return [{
        filename: proposal.filename,
        student_number: choice.studentNumber,
        document_type: choice.documentType,
        qr_position: qrPosition,
      }];
    });
    if (!assignments.length) {
      showToast("No document is paired with a person yet.", "error");
      return;
    }
    setLoading(true);
    try {
      const registered = await registerMatchedCertificates(pdfZip ? [] : files, assignments, pdfZip);
      setResult(registered);
      setStep("done");
      if (registered.failed_count > 0) {
        showToast(
          registered.registered_count > 0
            ? `${registered.registered_count} documents were registered. ${registered.failed_count} still need attention.`
            : "No documents were registered.",
          "error",
        );
      } else {
        showToast(`${registered.registered_count} documents were registered.`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "The batch could not be registered.", "error");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setFiles([]);
    setPdfZip(null);
    setProposals([]);
    setStudents([]);
    setChoices({});
    setStep("upload");
    setResult(null);
    setUploadError(null);
    setTermsAgreed(false);
    setSelectedRecipients({});
    setRecipientQuery("");
  }

  const selectedType = current ? choices[current.filename]?.documentType || current.document_type : "CRT";
  const search = query.trim().toLowerCase();
  const suggestedNumbers = new Set((current?.alternatives || []).map((item) => item.student_number));
  const searchHits = students
    .filter((student) => {
      if (!search) return false;
      return [student.full_name, student.student_number, student.email || "", student.department || ""].join(" ").toLowerCase().includes(search);
    })
    .filter((student) => !suggestedNumbers.has(student.student_number))
    .slice(0, 6);

  useEffect(() => {
    const search = recipientQuery.trim();
    const sequence = ++recipientSearchSequence.current;
    if (search.length < 2) {
      setRecipientHits([]);
      setSearchingRecipients(false);
      return;
    }
    setSearchingRecipients(true);
    listStudentPage({ search, limit: 20, offset: 0 })
      .then((page) => {
        if (sequence === recipientSearchSequence.current) setRecipientHits(page.items);
      })
      .catch((error) => {
        if (sequence === recipientSearchSequence.current) {
          showToast(error instanceof Error ? error.message : "Could not search the student register.", "error");
        }
      })
      .finally(() => {
        if (sequence === recipientSearchSequence.current) setSearchingRecipients(false);
      });
  }, [recipientQuery]);

  return (
    <div className="space-y-6">
      <ol aria-label="Document registration steps" className="grid grid-cols-3 gap-2 text-xs sm:text-sm">
        {[
          [1, "Choose recipients and upload"],
          [2, "Review matches"],
          [3, "Confirm registration"],
        ].map(([number, label]) => {
          const activeStep = step === "upload" ? 1 : step === "review" ? 2 : step === "check" ? 3 : 4;
          const active = Number(number) === activeStep;
          const complete = Number(number) < activeStep;
          return (
            <li key={number} aria-current={active ? "step" : undefined} className={`rounded-lg border px-3 py-2 ${active ? "border-brand-300 bg-brand-50 font-semibold text-brand-800" : complete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-500"}`}>
              <span className="mr-1">{complete ? "✓" : number}.</span>{label}
            </li>
          );
        })}
      </ol>
      {step === "upload" && (
        <div className="card space-y-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Choose recipients and documents</h2>
            <p className="mt-1 text-sm text-slate-600">
              Search and select the people for this batch, or leave the list empty to match against the full student register. Then choose several document PDFs or one ZIP; matching starts automatically.
            </p>
          </div>
          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-800" htmlFor="bulk-recipient-search">Who should receive these documents? <span className="font-normal text-slate-500">Optional</span></label>
            <p className="text-xs text-slate-500">Select people to limit matching to this group. Leave it empty to search your full student register.</p>
            <input
              id="bulk-recipient-search"
              className="input"
              placeholder="Search by name or student number"
              value={recipientQuery}
              onChange={(event) => setRecipientQuery(event.target.value)}
              disabled={loading}
            />
            {searchingRecipients && <p className="text-xs text-slate-500">Searching the student register...</p>}
            {recipientHits.length > 0 && (
              <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                {recipientHits.map((student) => {
                  const selected = Boolean(selectedRecipients[student.id]);
                  return (
                    <li key={student.id}>
                      <label className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
                        <input
                          type="checkbox"
                          checked={selected}
                          className="h-4 w-4 rounded border-slate-300 text-brand-600"
                          onChange={() => setSelectedRecipients((currentRecipients) => {
                            const next = { ...currentRecipients };
                            if (next[student.id]) delete next[student.id];
                            else if (Object.keys(next).length >= 1000) {
                              showToast("Select no more than 1,000 students for one batch.", "error");
                            } else next[student.id] = student;
                            return next;
                          })}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium text-slate-900">{student.full_name}</span>
                          <span className="block text-xs text-slate-500">{student.student_number}{student.program ? ` - ${student.program}` : ""}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {recipientQuery.trim().length >= 2 && !searchingRecipients && recipientHits.length === 0 && (
              <p className="text-sm text-slate-500">No students found. Check the name or student number.</p>
            )}
            {Object.keys(selectedRecipients).length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Selected recipients">
                {Object.values(selectedRecipients).map((student) => (
                  <button
                    key={student.id}
                    type="button"
                    className="rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800"
                    onClick={() => setSelectedRecipients((currentRecipients) => {
                      const next = { ...currentRecipients };
                      delete next[student.id];
                      return next;
                    })}
                    aria-label={`Remove ${student.full_name}`}
                  >
                    {student.full_name} x
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="block cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
            <span className="text-sm font-semibold text-slate-800">{loading ? "Uploading and matching documents..." : "Choose PDF documents or one ZIP"}</span>
            <input
              type="file"
              accept="application/pdf,.pdf,application/zip,.zip"
              multiple
              className="sr-only"
              disabled={loading}
              onChange={(event) => {
                if (event.target.files) void addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </label>
          <p role="status" aria-live="polite" className="text-sm text-slate-600">
            {loading
              ? "Uploading your files securely and checking each document for a student match. This may take a little while for large files."
              : pdfZip
                ? `Selected ZIP: ${pdfZip.name}`
                : files.length > 0
                  ? `${files.length} document PDF${files.length === 1 ? "" : "s"} selected.`
                  : "Choose one or more PDFs, or one ZIP containing PDFs. Matching starts after selection."}
          </p>
          {files.length > 0 && (
            <p className="text-sm text-slate-700">{files.length} document PDF{files.length === 1 ? "" : "s"} selected.</p>
          )}
          {uploadError && (
            <div role="alert" className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <p><span className="font-semibold">Upload or matching failed.</span> {uploadError}</p>
              {(files.length > 0 || pdfZip) && (
                <button type="button" className="font-semibold underline" disabled={loading} onClick={() => void readCertificates(files, pdfZip)}>
                  Try again
                </button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href="/dashboard/students" className="text-sm font-medium text-brand-700 underline">Open the student register</Link>
            {Object.keys(selectedRecipients).length > 0 && (
              <span className="text-sm text-slate-600">Matching against {Object.keys(selectedRecipients).length} selected student{Object.keys(selectedRecipients).length === 1 ? "" : "s"}</span>
            )}
          </div>
        </div>
      )}

      {step === "review" && current && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">{titleFor(current.decision)}</h2>
            <p className="text-sm text-slate-500">{pending.length} still to decide · {kept.length} paired</p>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <iframe title={current.filename} src={previewUrl || undefined} className="h-[520px] w-full rounded-lg border border-slate-200 bg-white" />
            <div className="space-y-3">
              <p className="text-sm text-slate-700">{current.reason}</p>
              <p className="text-sm text-slate-600">
                The document says: <span className="font-semibold text-slate-900">{current.extracted_name || "no name"}</span>
                {current.extracted_student_number ? ` · ${current.extracted_student_number}` : ""}
              </p>
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-700">Document Type</label>
                <select
                  className="input cursor-pointer bg-white text-slate-900 text-xs py-2 font-medium"
                  value={selectedType}
                  onChange={(e) => {
                    const newType = e.target.value;
                    setChoices((currentChoices) => {
                      const prev = currentChoices[current.filename] || {
                        status: current.decision === "matched" ? "kept" : "pending",
                        studentNumber: current.student_number,
                        documentType: current.document_type,
                      };
                      return {
                        ...currentChoices,
                        [current.filename]: { ...prev, documentType: newType },
                      };
                    });
                  }}
                >
                  {DOCUMENT_TYPES.map((type) => (
                    <option key={type.code} value={type.code} className="bg-white text-slate-900 py-1">
                      {type.label}
                    </option>
                  ))}
                </select>
              </div>
              {current.alternatives.map((alternative) => {
                const student = students.find((item) => item.student_number === alternative.student_number) || {
                  student_number: alternative.student_number,
                  full_name: alternative.full_name,
                  email: alternative.email,
                  department: null,
                };
                return (
                  <PersonButton
                    key={alternative.student_number}
                    student={student}
                    disabled={typeTaken(current.filename, student.student_number, selectedType)}
                    onClick={() => keep(current.filename, student, selectedType)}
                  />
                );
              })}
              <input
                className="input"
                placeholder="Search the register by name, student ID, or email"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {searchHits.map((student) => (
                <PersonButton
                  key={student.student_number}
                  student={student}
                  disabled={typeTaken(current.filename, student.student_number, selectedType)}
                  onClick={() => keep(current.filename, student, selectedType)}
                />
              ))}
              {students.length === 0 && (
                <p className="text-sm text-slate-600">
                  Nobody is on the student register yet. <Link href="/dashboard/students" className="font-medium text-brand-700 underline">Add students first</Link>.
                </p>
              )}
              <button
                type="button"
                className="btn btn-outline w-full"
                onClick={() => setChoices((currentChoices) => ({
                  ...currentChoices,
                  [current.filename]: { ...currentChoices[current.filename], status: "left-out", studentNumber: null },
                }))}
              >
                Leave this file out
              </button>
            </div>
          </div>
        </div>
      )}

      {step === "review" && !current && kept.length === 0 && (
        <div className="card space-y-2">
          <h2 className="text-lg font-bold text-slate-900">Nothing in this batch can be registered</h2>
          <p className="text-sm text-slate-600">Identical copies are left out. A document is registered only after it is paired with someone already on the student register.</p>
        </div>
      )}

      {(step === "review" || step === "check") && kept.length > 0 && step === "review" && pending.length === 0 && (
        <div className="card space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Every document has a decision</h2>
          <button type="button" className="btn btn-primary" onClick={() => { setCheckIndex(0); setStep("check"); }}>
            Review the documents
          </button>
        </div>
      )}

      {step === "review" && pending.length === 0 && kept.length > 0 && (
        <PairedList proposals={proposals} choices={choices} students={students} onChange={(filename) => {
          setChoices((currentChoices) => ({
            ...currentChoices,
            [filename]: { ...currentChoices[filename], status: "pending", studentNumber: null },
          }));
        }} />
      )}

      {step === "review" && pending.length > 0 && kept.length > 0 && (
        <PairedList proposals={kept} choices={choices} students={students} onChange={(filename) => {
          setChoices((currentChoices) => ({
            ...currentChoices,
            [filename]: { ...currentChoices[filename], status: "pending", studentNumber: null },
          }));
        }} />
      )}

      {step === "check" && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">Look through the batch</h2>
            <p className="text-sm text-slate-500">{kept.length === 0 ? "Nothing to register" : `${checkIndex + 1} of ${kept.length}`}</p>
          </div>
          {kept.length > 0 && (
            <>
              <p className="text-sm text-slate-700">{keptLabel(kept[checkIndex], choices, students)}</p>
              <iframe title={kept[checkIndex].filename} src={previewUrl || undefined} className="h-[520px] w-full rounded-lg border border-slate-200 bg-white" />
              <div className="flex gap-2">
                <button type="button" className="btn btn-outline" disabled={checkIndex === 0} onClick={() => setCheckIndex((index) => index - 1)}>Previous</button>
                <button type="button" className="btn btn-outline" disabled={checkIndex >= kept.length - 1} onClick={() => setCheckIndex((index) => index + 1)}>Next</button>
              </div>
            </>
          )}

          {/* QR Code & Verification Stamp Placement */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-sm font-semibold text-slate-800">
                  QR Code &amp; Verification Stamp Placement
                </label>
                <p className="text-xs text-slate-500">
                  Select where the official DDVS verification stamp with unique QR code will be embedded on each document in this batch.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
                {qrPosition === "bottom_right" && "Bottom Right ↘ (Default)"}
                {qrPosition === "bottom_left" && "Bottom Left ↙"}
                {qrPosition === "top_left" && "Top Left ↖"}
                {qrPosition === "top_right" && "Top Right ↗"}
              </span>
            </div>

            {/* Visual Document Layout Preview */}
            <div className="relative mx-auto w-full max-w-sm rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-3 aspect-[4/3] flex flex-col justify-between overflow-hidden select-none">
              <div className="absolute inset-2 pointer-events-none rounded border border-amber-200/80 bg-white/80 shadow-inner flex flex-col items-center justify-center p-3 text-center">
                <div className="h-2 w-16 bg-amber-300/60 rounded mb-1.5" />
                <div className="h-2.5 w-28 bg-slate-200 rounded mb-1.5" />
                <div className="h-1.5 w-20 bg-slate-100 rounded mb-3" />
                <div className="w-full border-t border-slate-100 my-1" />
                <div className="flex gap-4 opacity-50 mt-auto">
                  <div className="h-1 w-12 border-b border-slate-300" />
                  <div className="h-1 w-12 border-b border-slate-300" />
                </div>
              </div>

              {/* Top corners */}
              <div className="relative z-10 flex justify-between">
                <button
                  type="button"
                  onClick={() => setQrPosition("top_left")}
                  className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                    qrPosition === "top_left"
                      ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                      : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                  }`}
                >
                  {qrPosition === "top_left" ? <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span> : <span>↖ Top Left</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setQrPosition("top_right")}
                  className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                    qrPosition === "top_right"
                      ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                      : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                  }`}
                >
                  {qrPosition === "top_right" ? <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span> : <span>Top Right ↗</span>}
                </button>
              </div>

              {/* Bottom corners */}
              <div className="relative z-10 flex justify-between">
                <button
                  type="button"
                  onClick={() => setQrPosition("bottom_left")}
                  className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                    qrPosition === "bottom_left"
                      ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                      : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                  }`}
                >
                  {qrPosition === "bottom_left" ? <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span> : <span>↙ Bottom Left</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setQrPosition("bottom_right")}
                  className={`flex items-center justify-center p-1.5 rounded-lg text-xs font-medium transition-all ${
                    qrPosition === "bottom_right"
                      ? "bg-brand-600 text-white shadow-md ring-2 ring-brand-400/50"
                      : "bg-white/95 text-slate-600 border border-slate-200 hover:border-brand-400"
                  }`}
                >
                  {qrPosition === "bottom_right" ? <span className="px-1 text-[10px] font-bold">✓ STAMP HERE</span> : <span>Bottom Right ↘</span>}
                </button>
              </div>
            </div>
          </div>

          <p className="text-sm text-slate-600">
            {isAdmin
              ? "You are an institution administrator, so a registered document is available to the holder immediately. They sign in with the email already on the student register."
              : "You are a registrar, so these records wait for an institution administrator to approve them. The holder can open the document after that approval."}
          </p>
          <label className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={termsAgreed} onChange={(event) => setTermsAgreed(event.target.checked)} />
            I confirm that these document records are authorized for issuance.
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-outline" onClick={() => setStep("review")}>Back to decisions</button>
            <button type="button" className="btn btn-primary" disabled={loading || kept.length === 0} onClick={() => void approveBatch()}>
              {loading ? "Registering & Stamping..." : "Approve and register batch"}
            </button>
          </div>
        </div>
      )}

      {step === "done" && result && (
        <div className="card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {result.registered_count} document{result.registered_count === 1 ? "" : "s"} registered &amp; stamped
              </h2>
              <p className="text-sm text-slate-600">
                {isAdmin
                  ? "Every document has received its unique verification QR code and cryptographic seal."
                  : "These records stay pending until an institution administrator approves them."}
              </p>
            </div>
            {result.registered_count > 1 && (
              <button
                type="button"
                className="btn btn-primary flex items-center gap-2 text-sm"
                disabled={downloadingZip}
                onClick={handleDownloadAllZip}
              >
                <span>📦</span> {downloadingZip ? "Packaging ZIP..." : `Download All Stamped PDFs (${result.registered_count} Files as .ZIP)`}
              </button>
            )}
          </div>
          <ul className="space-y-2 text-sm">
            {result.registered.map((item) => (
              <li key={item.public_document_id || item.row} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <span>
                  <span className="font-semibold text-slate-900">{item.holder_name}</span>
                  <span className="text-slate-500"> · {item.document_type} · {item.public_document_id}</span>
                </span>
                <div className="flex items-center gap-2">
                  <StatusBadge status={item.status === "active" ? "ACTIVE" : "PENDING_APPROVAL"} />
                  {item.public_document_id && (
                    <a
                      href={`${resolveApiBase()}/documents/${encodeURIComponent(item.public_document_id)}/download`}
                      download
                      className="btn btn-outline btn-sm text-xs py-1"
                    >
                      Download PDF
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {result.failed.length > 0 && (
            <ul className="space-y-1 text-sm text-red-700">
              {result.failed.map((item) => <li key={`${item.row}-${item.error}`}>{item.error}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            {result.registered_count > 1 && (
              <button
                type="button"
                className="btn btn-primary flex items-center gap-2"
                disabled={downloadingZip}
                onClick={handleDownloadAllZip}
              >
                <span>📦</span> Download All Stamped PDFs (.ZIP)
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={reset}>Register another batch</button>
          </div>
        </div>
      )}

      {step !== "upload" && step !== "done" && (
        <button type="button" className="text-sm font-medium text-slate-500 underline" onClick={reset}>Start again</button>
      )}
    </div>
  );
}

function titleFor(decision: string) {
  if (decision === "blank") return "This document has no name";
  if (decision === "ambiguous") return "Choose the student ID";
  if (decision === "unmatched") return "This name is not on the register";
  if (decision === "already-has-certificate") return "This person already has this document type";
  if (decision === "review") return "The name is close. Choose the person.";
  return "Choose the person";
}

function keptLabel(proposal: CertificateProposal, choices: Record<string, Choice>, students: CertificateStudent[]) {
  const choice = choices[proposal.filename];
  const student = students.find((item) => item.student_number === choice?.studentNumber);
  const type = DOCUMENT_TYPES.find((item) => item.code === choice?.documentType)?.label || choice?.documentType;
  if (!student) return proposal.filename;
  return `${student.full_name} · ${student.student_number} · ${student.email || "no email yet"} · ${type}`;
}

function PersonButton({ student, disabled, onClick }: { student: CertificateStudent; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn btn-outline h-auto w-full justify-start whitespace-normal py-3 text-left" disabled={disabled} onClick={onClick}>
      <span className="block font-semibold">{student.full_name}</span>
      <span className="block text-xs font-normal text-slate-500">
        {student.student_number} · {student.email || "No email yet. Add one on the student register before this person can sign in."}
      </span>
    </button>
  );
}

function PairedList({
  proposals,
  choices,
  students,
  onChange,
}: {
  proposals: CertificateProposal[];
  choices: Record<string, Choice>;
  students: CertificateStudent[];
  onChange: (filename: string) => void;
}) {
  const paired = proposals.filter((item) => choices[item.filename]?.status === "kept");
  if (!paired.length) return null;
  return (
    <div className="card space-y-2">
      <h3 className="text-sm font-semibold text-slate-900">Paired</h3>
      {paired.map((item) => (
        <div key={item.filename} className="flex items-center justify-between gap-3 text-sm">
          <span>{keptLabel(item, choices, students)}</span>
          <button type="button" className="text-brand-700 underline" onClick={() => onChange(item.filename)}>Change</button>
        </div>
      ))}
    </div>
  );
}

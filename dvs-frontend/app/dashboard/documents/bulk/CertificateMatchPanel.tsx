"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { parseQrPosition } from "@/components/dashboard/QrPositionPicker";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import Link from "next/link";
import { unzipSync } from "fflate";
import StatusBadge from "@/components/StatusBadge";
import {
  matchCertificates,
  registerMatchedCertificates,
  type BulkResult,
  type CertificateProposal,
  getDocumentAllowance,
  type CertificateStudent,
  type DocumentAllowance,
} from "@/lib/services/documents";
import { tooLarge } from "@/lib/upload-limits";
import { showToast } from "@/lib/toast";
import BulkDownloadButtons from "@/components/dashboard/BulkDownloadButtons";
import { resolveApiBase } from "@/lib/api";
import BatchPins, { pinsFrom } from "@/components/dashboard/BatchPins";
import { NO_DEFAULTS, type PersonDefaults } from "@/components/dashboard/NewPersonForm";
import { useLeaveWarning } from "@/lib/hooks/useLeaveWarning";
import { listStudentPage, type Student, type StudentListItem } from "@/lib/services/students";
import { afterRegistration, buildAssignments, isReady, itemsFromProposals, keepFirst, peopleWithoutAccess, rematchPending, typeLabel, type MatchItem } from "@/lib/bulk-match";
import { explainFailure, resultHeadline } from "@/lib/bulk-failures";
import { NEVER_EXPIRES, validityProblem, validityToIso, type Validity } from "@/lib/bulk-validity";
import MatchStep, { type OpenMode } from "./MatchStep";
import PreviewStep from "./PreviewStep";
import QrStep from "./QrStep";
import QuotaDialog from "./QuotaDialog";

type Props = {
  role: string;
  /** True while there is work here that is saved nowhere, so the page keeps this panel when another way is opened. */
  onWorking?: (working: boolean) => void;
};

type Phase = "upload" | "match" | "qr" | "preview" | "done";

const STEPS = ["Upload", "Match people", "Add QR codes", "Preview", "Download"];
const PHASE_STEP: Record<Phase, number> = { upload: 0, match: 1, qr: 2, preview: 3, done: 4 };
const MAX_FILES = 200;

const FILE_TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const LEAVE_MESSAGE = "This batch is not saved. If you leave this page, the files and your choices are lost. Leave anyway?";
const LEAVE_PINS_MESSAGE = "The PINs of this batch are shown only this once and you have not copied them. Leave anyway?";

function fileKey(name: string) {
  return name.toLowerCase();
}

function readableSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The files of the ZIP, only to show them here: the server reads the ZIP itself and has already checked it. */
async function filesFromZip(zip: File): Promise<File[]> {
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  const files: File[] = [];
  for (const [path, data] of Object.entries(entries)) {
    if (path.includes("__MACOSX") || path.endsWith("/")) continue;
    const base = path.split("/").pop() || "";
    const type = FILE_TYPES[base.toLowerCase().split(".").pop() ?? ""];
    if (!base || base.startsWith(".") || !type) continue;
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    files.push(new File([copy], base, { type }));
  }
  return files;
}

export default function CertificateMatchPanel({ role, onWorking }: Props) {
  const isAdmin = role === "institution_admin";
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("upload");
  const [files, setFiles] = useState<File[]>([]);
  const [pdfZip, setPdfZip] = useState<File | null>(null);
  const [students, setStudents] = useState<CertificateStudent[]>([]);
  const [items, setItems] = useState<MatchItem[]>([]);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [openMode, setOpenMode] = useState<OpenMode>("edit");
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [recipientQuery, setRecipientQuery] = useState("");
  const [recipientHits, setRecipientHits] = useState<StudentListItem[]>([]);
  const [selectedRecipients, setSelectedRecipients] = useState<Record<string, StudentListItem>>({});
  const [searchingRecipients, setSearchingRecipients] = useState(false);
  const recipientSearchSequence = useRef(0);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [qrPosition, setQrPosition] = useState<string>("bottom_right");
  // Start from the corner the institution chose in Settings (once, so a later choice is never undone).
  const { settings: institutionSettings } = useInstitutionSettings();
  const appliedDefaultCorner = useRef(false);
  useEffect(() => {
    if (appliedDefaultCorner.current || !institutionSettings) return;
    appliedDefaultCorner.current = true;
    const corner = parseQrPosition(institutionSettings.default_qr_position);
    if (corner) setQrPosition(corner);
  }, [institutionSettings]);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [downloadIds, setDownloadIds] = useState<string[]>([]);
  const [allowance, setAllowance] = useState<DocumentAllowance | null>(null);
  const [quotaOpen, setQuotaOpen] = useState(false);
  // The batch rows sent to the server, in order, so a failed row number can be turned back into a file in the list.
  const [sentKeys, setSentKeys] = useState<string[]>([]);
  const [validity, setValidity] = useState<Validity>(NEVER_EXPIRES);

  // People without an email who will get a PIN instead.
  const [pinFor, setPinFor] = useState<string[]>([]);
  const [pinsCopied, setPinsCopied] = useState(false);
  // The course and level of the last person added, offered again for the next one.
  const [personDefaults, setPersonDefaults] = useState<PersonDefaults>(NO_DEFAULTS);

  const pins = useMemo(() => pinsFrom(result?.registered ?? []), [result]);
  const pinsWaiting = phase === "done" && pins.length > 0 && !pinsCopied;
  const unsaved = phase === "match" || phase === "qr" || phase === "preview";
  useLeaveWarning(unsaved || pinsWaiting, unsaved ? LEAVE_MESSAGE : LEAVE_PINS_MESSAGE);
  const working = loading || phase !== "upload";
  useEffect(() => onWorking?.(working), [onWorking, working]);

  const filesByName = useMemo(() => new Map(files.map((file) => [fileKey(file.name), file])), [files]);
  const readyItems = items.filter(isReady);
  const withoutAccess = peopleWithoutAccess(items, students, pinFor);
  const overQuota = Boolean(
    allowance?.applies && (allowance.blocked || (allowance.remaining !== null && readyItems.length > allowance.remaining)),
  );
  const leftOut = items.filter((item) => item.status === "left-out");

  async function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    setUploadError(null);
    if (incoming.length === 0) return;
    if (incoming.some((file) => file.name.toLowerCase().endsWith(".zip")) && incoming.length !== 1) {
      setUploadError("Choose one ZIP, or select the files together.");
      return;
    }
    const zip = incoming.length === 1 && incoming[0].name.toLowerCase().endsWith(".zip") ? incoming[0] : null;
    if (zip) {
      const problem = tooLarge([zip]);
      if (problem) {
        setUploadError(problem);
        return;
      }
      setPdfZip(zip);
      setFiles([]);
      await readCertificates([], zip);
      return;
    }
    const next = [...files];
    const seen = new Set(next.map((file) => fileKey(file.name)));
    for (const file of incoming) {
      if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) {
        showToast(`${file.name} is not a PDF, JPG or PNG.`, "error");
        continue;
      }
      const key = fileKey(file.name);
      if (seen.has(key)) {
        showToast(`${file.name} is already in this batch.`, "error");
        continue;
      }
      seen.add(key);
      next.push(file);
    }
    if (next.length > MAX_FILES) {
      setUploadError("A batch can contain at most 200 files.");
      return;
    }
    const problem = tooLarge(next);
    if (problem) {
      setUploadError(problem);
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
      showToast("Add the documents first.", "error");
      return;
    }
    setLoading(true);
    setUploadError(null);
    try {
      const match = await matchCertificates(filesToRead, zipToRead, Object.keys(selectedRecipients));
      const previewFiles = zipToRead ? await filesFromZip(zipToRead).catch(() => []) : filesToRead;
      const nextItems = itemsFromProposals(match.proposals as CertificateProposal[]);
      const firstPending = nextItems.find((item) => item.status === "pending");
      setFiles(previewFiles);
      setStudents(match.students);
      setItems(nextItems);
      setUploadedCount(match.proposals.length);
      setReviewed([]);
      setTermsAgreed(false);
      setResult(null);
      setPinFor([]);
      setPinsCopied(false);
      setOpenKey(firstPending?.key ?? null);
      setOpenMode("edit");
      setPhase("match");
    } catch (err) {
      const message = err instanceof Error ? err.message : "The documents could not be read.";
      setUploadError(message);
      showToast(message, "error");
    } finally {
      setLoading(false);
    }
  }

  /** Somebody was added to the register in another tab, or here: they can be chosen now. */
  function addPerson(person: Student, defaults: PersonDefaults) {
    setPersonDefaults(defaults);
    setStudents((current) => [
      ...current.filter((student) => student.student_number !== person.student_number),
      { id: person.id, student_number: person.student_number, full_name: person.full_name, email: person.email, department: person.department || person.program },
    ]);
  }

  /** Match the files that still wait against the register as it is now. Every choice already made stays. */
  async function matchAgain() {
    setLoading(true);
    try {
      const match = await matchCertificates(pdfZip ? [] : files, pdfZip);
      const next = rematchPending(items, match.proposals as CertificateProposal[]);
      const before = items.filter((item) => item.status === "pending").length;
      const left = next.filter((item) => item.status === "pending").length;
      setStudents(match.students);
      setItems(next);
      setOpenKey(next.find((item) => item.status === "pending")?.key ?? null);
      setOpenMode("edit");
      showToast(before > left ? `${before - left} more document${before - left === 1 ? " is" : "s are"} matched.` : "The register was read again. Nothing new could be matched.", before > left ? "success" : "info");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The register could not be read again.", "error");
    } finally {
      setLoading(false);
    }
  }

  async function generate() {
    // Check the allowance fresh: it may have changed since the preview opened.
    let current = allowance;
    try {
      current = await getDocumentAllowance();
      setAllowance(current);
    } catch {
      /* the server refuses an oversized batch itself, so a failed check is not fatal */
    }
    if (current?.applies && (current.blocked || (current.remaining !== null && readyItems.length > current.remaining))) {
      setQuotaOpen(true);
      return;
    }
    if (!termsAgreed) {
      showToast("Confirm that these records are authorized before registering them.", "error");
      return;
    }
    const problem = validityProblem(validity);
    if (problem) {
      showToast(problem, "error");
      return;
    }
    const assignments = buildAssignments(items, qrPosition, validityToIso(validity), pinFor);
    if (!assignments.length) {
      showToast("No document is paired with a person yet.", "error");
      return;
    }
    setLoading(true);
    try {
      setSentKeys(items.filter(isReady).map((item) => item.key));
      const registered = await registerMatchedCertificates(pdfZip ? [] : files, assignments, pdfZip);
      setResult(registered);
      setDownloadIds(registered.registered.map((item) => item.public_document_id).filter(Boolean));
      setPhase("done");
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

  /** Back to the batch: what failed waits for a choice with its reason, and what is issued is not sent again. */
  function reviewFailed() {
    if (!result || (pinsWaiting && !window.confirm(LEAVE_PINS_MESSAGE))) return;
    setItems((current) => afterRegistration(current, sentKeys, result));
    setResult(null);
    setReviewed([]);
    setOpenKey(null);
    setPhase("match");
  }

  function reset() {
    if (unsaved && !window.confirm("Start again? The files and the choices you made for this batch are lost.")) return;
    if (pinsWaiting && !window.confirm(LEAVE_PINS_MESSAGE)) return;
    setFiles([]);
    setPdfZip(null);
    setStudents([]);
    setItems([]);
    setUploadedCount(0);
    setReviewed([]);
    setOpenKey(null);
    setPhase("upload");
    setResult(null);
    setDownloadIds([]);
    setUploadError(null);
    setTermsAgreed(false);
    setSelectedRecipients({});
    setRecipientQuery("");
    setValidity(NEVER_EXPIRES);
    setPinFor([]);
    setPinsCopied(false);
  }

  function openForEdit(key: string) {
    setOpenKey(key);
    setOpenMode("edit");
    setPhase("match");
  }

  useEffect(() => {
    if (phase !== "match" && phase !== "preview") return;
    let cancelled = false;
    getDocumentAllowance()
      .then((value) => { if (!cancelled) setAllowance(value); })
      .catch(() => { if (!cancelled) setAllowance(null); });
    return () => { cancelled = true; };
  }, [phase]);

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

  const recipientCount = Object.keys(selectedRecipients).length;

  return (
    <div className="space-y-6">
      <ol aria-label="Document registration steps" className="grid grid-cols-5 gap-1.5 text-[11px] leading-tight sm:gap-2 sm:text-sm sm:leading-normal">
        {STEPS.map((label, number) => {
          const activeStep = PHASE_STEP[phase];
          const active = number === activeStep;
          const complete = number < activeStep;
          return (
            <li
              key={label}
              aria-current={active ? "step" : undefined}
              className={`min-w-0 rounded-lg border px-1 py-2 text-center sm:px-3 ${active ? "border-brand-300 bg-brand-50 font-semibold text-brand-800" : complete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-500"}`}
            >
              <span className="mb-0.5 block text-sm font-semibold sm:mb-0 sm:mr-1 sm:inline sm:text-inherit">{complete ? "✓" : number + 1}<span className="hidden sm:inline">.</span></span>
              <span className="block break-words sm:inline">{label}</span>
            </li>
          );
        })}
      </ol>

      {phase === "upload" && (
        <div className="card space-y-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Upload the documents</h2>
            <p className="mt-1 text-sm text-slate-600">
              Drop one file, many files, or one ZIP. Each is read and matched to a person on your student register. Next you check anything uncertain and add anyone who is new, place the QR code, preview, and download the stamped files.
            </p>
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-medium text-slate-800" htmlFor="bulk-recipient-search">
              Who should receive these documents? <span className="font-normal text-slate-500">Optional</span>
            </label>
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
                {recipientHits.map((student) => (
                  <li key={student.id}>
                    <label className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedRecipients[student.id])}
                        className="h-4 w-4 rounded border-slate-300 text-brand-600"
                        onChange={() => setSelectedRecipients((current) => {
                          const next = { ...current };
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
                ))}
              </ul>
            )}
            {recipientQuery.trim().length >= 2 && !searchingRecipients && recipientHits.length === 0 && (
              <p className="text-sm text-slate-500">No students found. Check the name or student number.</p>
            )}
            {recipientCount > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Selected recipients">
                {Object.values(selectedRecipients).map((student) => (
                  <button
                    key={student.id}
                    type="button"
                    className="rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800"
                    onClick={() => setSelectedRecipients((current) => {
                      const next = { ...current };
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

          <div
            role="button"
            tabIndex={0}
            aria-disabled={loading}
            onClick={() => { if (!loading) inputRef.current?.click(); }}
            onKeyDown={(event) => { if (!loading && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); inputRef.current?.click(); } }}
            onDragOver={(event) => { event.preventDefault(); if (!loading) setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (!loading) void addFiles(event.dataTransfer.files);
            }}
            className={`cursor-pointer rounded-lg border-2 border-dashed px-6 py-12 text-center transition ${dragging ? "border-brand-600 bg-brand-50" : "border-slate-300 bg-slate-50 hover:border-brand-500"} ${loading ? "cursor-wait opacity-80" : ""}`}
          >
            {loading ? (
              <div className="flex flex-col items-center gap-2">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
                <p className="text-sm font-semibold text-slate-800">Uploading and matching documents…</p>
              </div>
            ) : (
              <>
                <p className="text-lg font-semibold text-slate-900">Drop the documents here, or click to choose</p>
                <p className="mt-1 text-sm text-slate-600">PDF files, photos (JPG, PNG) or one ZIP · up to 200 files and 50 MB · matching starts automatically</p>
              </>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,application/zip,.zip"
              multiple
              className="sr-only"
              disabled={loading}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => {
                if (event.target.files) void addFiles(event.target.files);
                event.target.value = "";
              }}
            />
          </div>

          <p role="status" aria-live="polite" className="text-sm text-slate-600">
            {loading
              ? "Uploading your files securely and checking each document for a student match. This may take a little while for large files."
              : pdfZip
                ? `Selected ZIP: ${pdfZip.name} (${readableSize(pdfZip.size)})`
                : files.length > 0
                  ? `${files.length} document${files.length === 1 ? "" : "s"} selected (${readableSize(files.reduce((sum, file) => sum + file.size, 0))}).`
                  : "Someone is not on the register yet? You can add them in the next step. No document is saved until you generate."}
          </p>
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
            <Link href="/dashboard/students" target="_blank" className="tap text-sm font-medium text-brand-700 underline">Open the student register (new tab)</Link>
            {recipientCount > 0 && (
              <span className="text-sm text-slate-600">Matching against {recipientCount} selected student{recipientCount === 1 ? "" : "s"}</span>
            )}
          </div>
        </div>
      )}

      {phase === "match" && (
        <MatchStep
          items={items}
          onChange={setItems}
          students={students}
          filesByName={filesByName}
          uploadedCount={uploadedCount}
          reviewed={reviewed}
          onReview={(key) => setReviewed((current) => (current.includes(key) ? current : [...current, key]))}
          onUnreview={(keys) => setReviewed((current) => (keys === "all" ? [] : current.filter((key) => !keys.includes(key))))}
          openKey={openKey}
          openMode={openMode}
          onOpen={(key, mode) => { setOpenKey(key); setOpenMode(mode); }}
          onContinue={() => setPhase("qr")}
          onReset={reset}
          loading={loading}
          onMatchAgain={() => void matchAgain()}
          personDefaults={personDefaults}
          onAddPerson={addPerson}
          withoutAccess={withoutAccess}
          pinFor={pinFor}
          onEmail={(studentNumber, email) => setStudents((current) => current.map((student) => (student.student_number === studentNumber ? { ...student, email } : student)))}
          onPin={(numbers) => setPinFor((current) => [...new Set([...current, ...numbers])])}
          onNoPin={(studentNumber) => setPinFor((current) => current.filter((number) => number !== studentNumber))}
        />
      )}

      {phase === "qr" && (
        <QrStep
          items={readyItems}
          students={students}
          filesByName={filesByName}
          qrPosition={qrPosition}
          onQrPosition={setQrPosition}
          onBack={() => setPhase("match")}
          onNext={() => setPhase("preview")}
        />
      )}

      {phase === "preview" && (
        <PreviewStep
          items={readyItems}
          leftOut={leftOut}
          students={students}
          filesByName={filesByName}
          qrPosition={qrPosition}
          reviewed={reviewed}
          onReview={(key) => setReviewed((current) => (current.includes(key) ? current : [...current, key]))}
          onEdit={openForEdit}
          pinFor={pinFor}
          onChangeQr={() => setPhase("qr")}
          onBackToMatching={() => setPhase("match")}
          isAdmin={isAdmin}
          allowance={allowance}
          overQuota={overQuota}
          validity={validity}
          onValidity={setValidity}
          termsAgreed={termsAgreed}
          onTerms={setTermsAgreed}
          loading={loading}
          onGenerate={() => void generate()}
        />
      )}

      {quotaOpen && allowance && (
        <QuotaDialog
          allowance={allowance}
          needed={readyItems.length}
          canManageBilling={isAdmin}
          onClose={() => setQuotaOpen(false)}
          onKeepFirst={(count) => {
            setItems((current) => keepFirst(current, count));
            setReviewed([]);
            setQuotaOpen(false);
          }}
          onBackToMatching={() => { setQuotaOpen(false); setPhase("match"); }}
        />
      )}

      {phase === "done" && result && (
        <div className="card space-y-4">
          {(() => {
            const headline = resultHeadline(result.registered_count, result.failed_count);
            return (
              <div>
                <h2 className={`text-lg font-bold ${headline.tone === "bad" ? "text-red-800" : headline.tone === "warn" ? "text-amber-800" : "text-slate-900"}`}>
                  {headline.text}
                </h2>
                {result.registered_count > 0 ? (
                  <p className="text-sm text-slate-600">
                    {isAdmin
                      ? "Each registered document has its own ID, cryptographic seal and verification QR code, and is on its holder's account. Choose what to download."
                      : "These records stay pending until an institution administrator approves them."}
                  </p>
                ) : (
                  <p className="text-sm text-slate-600">None of the documents in this batch could be registered. Nothing was issued and nothing was counted against your plan. See why below.</p>
                )}
              </div>
            );
          })()}
          <BatchPins pins={pins} onSaved={() => setPinsCopied(true)} />
          {result.registered.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    className="h-4 w-4"
                    checked={downloadIds.length === result.registered.length}
                    onChange={() => setDownloadIds(downloadIds.length === result.registered.length ? [] : result.registered.map((item) => item.public_document_id))}
                  />
                  {downloadIds.length === result.registered.length ? "All selected" : `${downloadIds.length} of ${result.registered.length} selected`}
                </label>
              </div>
              <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">
                {result.registered.map((item) => (
                  <li key={item.public_document_id || item.row} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2">
                    <label className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4"
                        aria-label={`Select ${item.holder_name}`}
                        checked={downloadIds.includes(item.public_document_id)}
                        onChange={() => setDownloadIds((current) => (current.includes(item.public_document_id) ? current.filter((id) => id !== item.public_document_id) : [...current, item.public_document_id]))}
                      />
                      <span className="min-w-0">
                        <span className="font-semibold text-slate-900">{item.holder_name}</span>
                        <span className="text-slate-500"> · {typeLabel(item.document_type).split(" — ")[0]} · {item.public_document_id}</span>
                      </span>
                    </label>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={item.status === "active" ? "ACTIVE" : "PENDING_APPROVAL"} />
                      {item.public_document_id && (
                        <a
                          href={`${resolveApiBase()}/documents/${encodeURIComponent(item.public_document_id)}/download`}
                          download
                          className="btn btn-outline btn-sm py-1 text-xs"
                        >
                          Download PDF
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.failed.length > 0 && (
            <section aria-label="Documents that were not registered" className="space-y-2">
              <h3 className="text-sm font-bold text-slate-900">Not registered ({result.failed.length})</h3>
              <ul className="space-y-2">
                {result.failed.map((item) => {
                  const why = explainFailure(item.error);
                  return (
                    <li key={`${item.row}-${item.error}`} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
                      <p className="break-words font-semibold text-red-900">
                        {item.holder_name || item.student_number || "A document"}
                        {item.filename ? <span className="font-normal text-red-800"> · {item.filename}</span> : null}
                      </p>
                      <p className="mt-0.5 font-medium text-red-900">{why.title}</p>
                      <p className="text-red-800">{why.advice}</p>
                      {why.existingId && (
                        <Link href={`/dashboard/documents/view?id=${encodeURIComponent(why.existingId)}`} className="mt-1 inline-block font-mono text-xs font-semibold text-red-900 underline">
                          Open {why.existingId}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {downloadIds.length > 0 ? (
            <BulkDownloadButtons key={downloadIds.join("|")} count={downloadIds.length} documentIds={downloadIds} />
          ) : (
            result.registered.length > 0 && <p className="text-xs text-slate-500">Tick at least one document to download.</p>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            {result.failed.length > 0 && (
              <button type="button" className="btn btn-primary" onClick={reviewFailed}>Back to the batch to fix these</button>
            )}
            <Link href="/dashboard/documents" className="btn btn-outline">Open the register</Link>
            <button type="button" className="btn btn-outline" onClick={reset}>Start another batch</button>
          </div>
        </div>
      )}
    </div>
  );
}

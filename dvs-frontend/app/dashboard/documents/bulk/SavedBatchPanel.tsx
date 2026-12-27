"use client";

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { parseQrPosition } from "@/components/dashboard/QrPositionPicker";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import Link from "next/link";
import { CardSkeleton } from "@/components/Skeleton";
import { resolveApiBase } from "@/lib/api";
import {
  cancelBatch,
  createBatch,
  getBatch,
  listBatches,
  listBatchItems,
  registerBatch,
  updateBatch,
  updateBatchItem,
  uploadBatchFiles,
  uploadBatchRecipients,
  waitForBatch,
  type BatchDetail,
  type BatchItem,
  type BatchSummary,
  type BulkRegistrationResult,
  type MatchCounts,
} from "@/lib/services/batches";
import { tooLarge } from "@/lib/upload-limits";
import { showToast } from "@/lib/toast";
import BulkDownloadButtons from "@/components/dashboard/BulkDownloadButtons";
import QrPositionPicker from "@/components/dashboard/QrPositionPicker";
import BatchPins, { pinsFrom } from "@/components/dashboard/BatchPins";
import { explainFailure, resultHeadline } from "@/lib/bulk-failures";
import { DOCUMENT_TYPES, typeLabel } from "@/lib/bulk-match";
import { useLeaveWarning } from "@/lib/hooks/useLeaveWarning";
import { listStudentPage } from "@/lib/services/students";
import RegisterPicker from "./RegisterPicker";
import PdfFrame from "@/components/pdf/PdfFrame";

const PAGE_SIZE = 8;
const STEPS = [
  ["recipients", "Recipients"],
  ["certificates", "Documents"],
  ["match", "Match"],
  ["review", "Review"],
  ["approve", "Approve"],
] as const;

const PINS_MESSAGE = "The PINs of this batch are shown only this once and you have not copied them. Leave anyway?";

type Step = (typeof STEPS)[number][0];
type Filter = "needs_attention" | "matched" | "left_out" | "";

function countsLine(counts: MatchCounts | undefined): string {
  if (!counts || counts.certificates === 0) return "No documents yet";
  const issued = counts.registered ? `${counts.registered} registered · ` : "";
  return `${issued}${counts.matched} matched · ${counts.need_confirming} need confirming · ${counts.need_person} need a person`;
}

export function ContinueBatches({ onOpen }: { onOpen: (id: string) => void }) {
  const [batches, setBatches] = useState<BatchSummary[] | null>(null);

  useEffect(() => {
    listBatches()
      .then((data) => setBatches(data.batches.filter((row) => row.status !== "cancelled" && row.status !== "expired")))
      .catch(() => setBatches([]));
  }, []);

  if (!batches) return <CardSkeleton />;
  if (batches.length === 0) return null;

  return (
    <div className="card">
      <h2 className="text-base font-semibold text-slate-900">Continue where you left off</h2>
      <ul className="mt-3 divide-y divide-slate-100">
        {batches.map((row) => (
          <li key={row.id}>
            <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 py-2 text-left text-sm" onClick={() => onOpen(row.id)}>
              <span className="font-medium text-slate-900">{row.name}</span>
              <span className="text-slate-500">{row.status.replaceAll("_", " ")} · {countsLine(row.match_counts)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SavedBatchPanel({ initialBatchId = null }: { initialBatchId?: string | null }) {
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [items, setItems] = useState<BatchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>("needs_attention");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [step, setStep] = useState<Step>("recipients");
  const [name, setName] = useState("");
  const [documentType, setDocumentType] = useState("CRT");
  const [department, setDepartment] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registrationResult, setRegistrationResult] = useState<BulkRegistrationResult | null>(null);
  const [qrPosition, setQrPosition] = useState<string>("bottom_right");
  // A PIN for each person without an email, returned once when the batch is registered.
  const [createPins, setCreatePins] = useState(false);
  const [pinsCopied, setPinsCopied] = useState(false);
  const pins = pinsFrom(registrationResult?.registered ?? []);
  const pinsWaiting = pins.length > 0 && !pinsCopied;
  useLeaveWarning(pinsWaiting, PINS_MESSAGE);
  // Start from the corner the institution chose in Settings (once, so a later choice is never undone).
  const { settings: institutionSettings } = useInstitutionSettings();
  const appliedDefaultCorner = useRef(false);
  useEffect(() => {
    if (appliedDefaultCorner.current || !institutionSettings) return;
    appliedDefaultCorner.current = true;
    const corner = parseQrPosition(institutionSettings.default_qr_position);
    if (corner) setQrPosition(corner);
  }, [institutionSettings]);

  /** Show the answer, then move on to the next document that still needs somebody. */
  function settle(targetItem: BatchItem, res: { item: BatchItem; counts: MatchCounts }) {
    setBatch((prev) => (prev ? { ...prev, match_counts: res.counts } : null));
    const next = items.map((it) => (it.id === targetItem.id ? { ...it, ...res.item } : it));
    setItems(next);
    const waiting = (it: BatchItem) => !it.registered && !["confirmed", "auto_confirmed", "excluded"].includes(it.match_status);
    const after = next.findIndex((it, index) => index > selected && waiting(it));
    const position = after >= 0 ? after : next.findIndex(waiting);
    if (position >= 0) setSelected(position);
  }

  async function handleRegisterPerson(targetItem: BatchItem, studentId: string) {
    if (!batch) return;
    setBusy(true);
    try {
      settle(targetItem, await updateBatchItem(batch.id, targetItem.id, { student_id: studentId, match_status: "confirmed" }));
      setBatch(await getBatch(batch.id)); // somebody new may now be on the list
      showToast("Person chosen.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not choose this person.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmItem(targetItem: BatchItem, candidateId?: string) {
    if (!batch) return;
    const recipId = candidateId || targetItem.recipient_id || targetItem.candidates?.[0]?.id;
    if (!recipId) {
      showToast("Select a candidate before confirming.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await updateBatchItem(batch.id, targetItem.id, {
        recipient_id: recipId,
        match_status: "confirmed",
      });
      settle(targetItem, res);
      showToast("Match confirmed.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not confirm match.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleExcludeItem(targetItem: BatchItem) {
    if (!batch) return;
    setBusy(true);
    try {
      const res = await updateBatchItem(batch.id, targetItem.id, {
        match_status: "excluded",
      });
      settle(targetItem, res);
      showToast("Item left out of issuance.", "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not exclude item.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleIncludeItem(targetItem: BatchItem) {
    if (!batch) return;
    setBusy(true);
    try {
      const res = await updateBatchItem(batch.id, targetItem.id, {
        match_status: targetItem.candidates?.length ? "needs_confirmation" : "unresolved",
      });
      setBatch((prev) => (prev ? { ...prev, match_counts: res.counts } : null));
      setItems((prev) =>
        prev.map((it) => (it.id === targetItem.id ? { ...it, ...res.item } : it))
      );
      showToast("Item put back for review.", "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update item.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegisterBatch() {
    if (!batch) return;
    if (!termsAgreed) {
      showToast("You must confirm terms agreement before registering documents.", "error");
      return;
    }
    setRegistering(true);
    try {
      const result = await registerBatch(batch.id, termsAgreed, qrPosition, createPins);
      setPinsCopied(false);
      setRegistrationResult(result);
      const updated = await getBatch(batch.id);
      setBatch(updated);
      if (result.failed_count > 0) {
        showToast(
          `${result.registered_count} documents registered, ${result.failed_count} failed.`,
          "error"
        );
      } else {
        showToast(`All ${result.registered_count} documents registered successfully!`, "success");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Batch registration failed.", "error");
    } finally {
      setRegistering(false);
    }
  }

  async function loadItems(current: BatchDetail, nextOffset = offset, nextFilter = filter, nextQuery = query) {
    setLoadingItems(true);
    try {
      const page = await listBatchItems(current.id, {
        status: nextFilter || undefined,
        q: nextQuery || undefined,
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setItems(page.items);
      setTotal(page.total);
      setBatch({ ...current, match_counts: page.counts });
      setSelected(0);
    } finally {
      setLoadingItems(false);
    }
  }

  async function openBatch(id: string) {
    setBusy(true);
    try {
      let detail = await getBatch(id);
      if (detail.status === "analyzing") detail = await waitForBatch(id);
      setBatch(detail);
      setOffset(0);
      setStep(detail.match_counts.certificates > 0 ? "match" : detail.recipient_count > 0 ? "certificates" : "recipients");
      await loadItems(detail, 0, "needs_attention", "");
      setFilter("needs_attention");
      setQuery("");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not open the batch.", "error");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (initialBatchId) {
      openBatch(initialBatchId).catch(() => undefined);
    }
    // Open the draft the entry page asked for. Later edits stay on this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBatchId]);

  useEffect(() => {
    const item = items[selected];
    if (!batch || !item) {
      setPreviewUrl(null);
      setPreviewBlob(null);
      return;
    }
    let cancelled = false;
    let url = "";
    // The Review step shows where the stamp will go; earlier steps show the plain document.
    const source =
      step === "review"
        ? `${resolveApiBase()}/batches/${batch.id}/files/${item.file_id}/stamp-preview?position=${encodeURIComponent(qrPosition)}`
        : `${resolveApiBase()}/batches/${batch.id}/files/${item.file_id}`;
    fetch(source, { credentials: "include", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("The document could not be opened.");
        const fetched = await res.blob();
        url = URL.createObjectURL(fetched);
        if (!cancelled) {
          setPreviewUrl(url);
          setPreviewBlob(fetched);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewUrl(null);
          setPreviewBlob(null);
        }
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [batch, items, selected, step, qrPosition]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const created = await createBatch({
        name,
        default_document_type: documentType,
        default_department: department,
        default_issue_year: new Date().getFullYear(),
        notify_holders: true,
      });
      setName("");
      setBatch(created);
      setItems([]);
      setStep("recipients");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not start the batch.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecipients(file: File | null) {
    if (!batch || !file) return;
    setBusy(true);
    try {
      const result = await uploadBatchRecipients(batch.id, file, batch.version);
      if (result.problems.length) {
        showToast(`${result.problems.length} recipient row${result.problems.length === 1 ? "" : "s"} need attention.`, "info");
      }
      const detail = result.analysis_started ? await waitForBatch(batch.id) : await getBatch(batch.id);
      setBatch(detail);
      if (detail.match_counts.certificates > 0) await loadItems(detail, 0);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not read the recipient file.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleWholeRegister() {
    if (!batch) return;
    setBusy(true);
    try {
      const ids: string[] = [];
      for (let from = 0; ; from += 200) {
        const page = await listStudentPage({ limit: 200, offset: from });
        if (page.total === 0) throw new Error("The student register is empty. Add people there, or add them one by one in step 3.");
        if (page.total > 1000) throw new Error(`The register has ${page.total} people, and a batch can list 1,000. Upload a CSV of this group instead.`);
        ids.push(...page.items.map((student) => student.id));
        if (page.items.length === 0 || ids.length >= page.total) break;
      }
      const result = await uploadBatchRecipients(batch.id, ids, batch.version);
      const detail = result.analysis_started ? await waitForBatch(batch.id) : await getBatch(batch.id);
      setBatch(detail);
      if (detail.match_counts.certificates > 0) await loadItems(detail, 0);
      showToast(`${ids.length} people from the student register are on this list.`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not use the student register.", "error");
    } finally {
      setBusy(false);
    }
  }

  /** Takes a plain list: the browser empties its own list as soon as the file box is cleared. */
  async function handleFiles(files: File[]) {
    if (!batch || !files.length) return;
    const zipCount = files.filter((file) => file.name.toLowerCase().endsWith(".zip")).length;
    if (zipCount && files.length > 1) {
      showToast("Choose one ZIP, or choose the individual files.", "error");
      return;
    }
    const problem = tooLarge(files);
    if (problem) {
      showToast(problem, "error");
      return;
    }
    setBusy(true);
    try {
      const current = await getBatch(batch.id);
      await uploadBatchFiles(batch.id, files, current.version);
      const settled = await waitForBatch(batch.id);
      setBatch(settled);
      setStep("match");
      setFilter("needs_attention");
      setOffset(0);
      await loadItems(settled, 0, "needs_attention", query);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not read the documents.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function changePage(nextOffset: number, nextFilter = filter, nextQuery = query) {
    if (!batch) return;
    setOffset(nextOffset);
    setFilter(nextFilter);
    setQuery(nextQuery);
    await loadItems(batch, nextOffset, nextFilter, nextQuery);
  }

  function onListKey(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((index) => Math.min(index + 1, items.length - 1));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((index) => Math.max(index - 1, 0));
    }
  }

  if (!batch) {
    return (
      <form className="card space-y-4" onSubmit={handleCreate}>
        <h2 className="text-base font-semibold text-slate-900">Start a batch</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-700">
            Batch name
            <input className="input mt-1" value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label className="block text-sm text-slate-700">
            Document type
            <select className="input mt-1" value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
              {DOCUMENT_TYPES.map((type) => (
                <option key={type.code} value={type.code}>{type.label}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-slate-700 sm:col-span-2">
            Department, unless a recipient row has its own
            <input className="input mt-1" value={department} onChange={(event) => setDepartment(event.target.value)} />
          </label>
        </div>
        <button className="btn btn-primary" type="submit" disabled={busy}>Start batch</button>
      </form>
    );
  }

  const counts = batch.match_counts;
  const item = items[selected];
  const closed = ["cancelled", "expired", "completed"].includes(batch.status);
  const started = (counts.registered ?? 0) > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{batch.name}</h2>
          <p className="text-sm text-slate-600">{countsLine(counts)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-outline text-sm" onClick={() => { if (!pinsWaiting || window.confirm(PINS_MESSAGE)) { setRegistrationResult(null); setBatch(null); } }}>Save and exit</button>
          {!closed && (
            <button
              type="button"
              className="btn btn-outline text-sm"
              disabled={busy}
              onClick={() => {
                cancelBatch(batch.id)
                  .then((updated) => {
                    setBatch(updated);
                    showToast("The batch was cancelled and its unread files were removed.", "info");
                  })
                  .catch((err) => showToast(err instanceof Error ? err.message : "Could not cancel the batch.", "error"));
              }}
            >
              Cancel batch
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {STEPS.map(([id, label], index) => (
          <button
            key={id}
            type="button"
            className={step === id ? "btn btn-primary text-sm" : "btn btn-outline text-sm"}
            onClick={() => setStep(id)}
          >
            {index + 1} {label}
          </button>
        ))}
      </div>

      {step === "recipients" && (
        <div className="card space-y-3">
          <p className="text-sm text-slate-600">{batch.recipient_count} people on this list. A row with the same student number and a different name is shown and not linked.</p>
          <button type="button" className="btn btn-outline min-h-11 text-sm" disabled={busy || closed || started} onClick={() => void handleWholeRegister()}>Use everyone on the student register</button>
          <label className="block text-sm text-slate-700">
            Or upload a recipient list (CSV)
            <input className="input mt-1" type="file" accept=".csv,text/csv" disabled={busy || closed || started} onChange={(event) => { const file = event.target.files?.[0] || null; event.target.value = ""; handleRecipients(file); }} />
          </label>
          {batch.conflicts.length > 0 && (
            <ul className="space-y-1 text-sm text-slate-700">
              {batch.conflicts.map((conflict) => (
                <li key={`${conflict.line}-${conflict.code}`}>{conflict.line ? `Line ${conflict.line}: ` : ""}{conflict.message}</li>
              ))}
            </ul>
          )}
          {batch.department_warning && <p className="text-sm text-amber-800">{batch.department_warning}</p>}
          <button type="button" className="btn btn-primary" onClick={() => setStep("certificates")}>Continue to documents</button>
        </div>
      )}

      {step === "certificates" && (
        <div className="card space-y-3">
          <p className="text-sm text-slate-600">Add PDFs or pictures (JPG, PNG): select many files at once, or one ZIP: up to 500 files and 50 MB. Pictures are turned into PDFs automatically.</p>
          <label className="block text-sm text-slate-700">
            Documents
            <input className="input mt-1" type="file" accept=".pdf,.jpg,.jpeg,.png,.zip,application/pdf,image/jpeg,image/png,application/zip" multiple disabled={busy || closed || started} onChange={(event) => { const list = Array.from(event.target.files ?? []); event.target.value = ""; void handleFiles(list); }} />
          </label>
          {busy && <p role="status" className="text-sm font-semibold text-blue-900">Reading the documents. A large batch can take a minute.</p>}
          {batch.upload_notices.length > 0 && (
            <ul className="space-y-1 text-sm text-slate-700">
              {batch.upload_notices.map((notice) => (
                <li key={`${notice.filename}-${notice.reason}`}>{notice.filename}: {notice.reason}</li>
              ))}
            </ul>
          )}
          {batch.analysis_error && <p className="text-sm text-amber-800">{batch.analysis_error}</p>}
        </div>
      )}

      {(step === "match" || step === "review") && (
        <div className="card space-y-4">
          <p className="text-sm text-slate-600">
            {counts.certificates} {counts.certificates === 1 ? "document" : "documents"} · {batch.recipient_count} {batch.recipient_count === 1 ? "person" : "people"} on the list · {counts.matched} matched · {counts.need_confirming} need confirming · {counts.need_person} need a person · {counts.left_out} left out
          </p>
          {step === "review" && (
            <>
              <p className="text-sm text-slate-600">
                Check each document and who it will be issued to. The stamp position below applies to every
                document in this batch.
              </p>
              <QrPositionPicker value={qrPosition} onChange={setQrPosition} />
            </>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap gap-2">
              {([
                ["needs_attention", "Needs attention"],
                ["matched", "Matched"],
                ["left_out", "Left out"],
                ["", "All"],
              ] as const).map(([value, label]) => (
                <button key={label} type="button" className={filter === value ? "btn btn-primary text-sm" : "btn btn-outline text-sm"} onClick={() => changePage(0, value, query)}>
                  {label}
                </button>
              ))}
            </div>
            <input
              className="input sm:ml-auto sm:max-w-xs"
              placeholder="Search file or person"
              value={query}
              onChange={(event) => {
                const value = event.target.value;
                setQuery(value);
                changePage(0, filter, value);
              }}
            />
          </div>
          {loadingItems ? <CardSkeleton /> : (
            <div className="flex flex-col-reverse gap-4 lg:flex-row">
              <div className="lg:w-72" tabIndex={0} onKeyDown={onListKey} aria-label="Documents">
                {items.length === 0 && <p className="text-sm text-slate-600">Nothing in this list.</p>}
                <ul className="divide-y divide-slate-100">
                  {items.map((row, index) => (
                    <li key={row.id}>
                      <button type="button" className={`w-full py-2 text-left text-sm ${index === selected ? "bg-slate-50" : ""}`} onClick={() => setSelected(index)}>
                        <span className="block break-words font-medium text-slate-900">{row.filename}</span>
                        <span className="block break-words text-slate-600">{row.reason}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex items-center justify-between text-sm">
                  <button type="button" className="btn btn-outline text-sm" disabled={offset === 0} onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}>Back</button>
                  <span className="text-slate-500">{total === 0 ? "0" : `${offset + 1}–${Math.min(offset + items.length, total)} of ${total}`}</span>
                  <button type="button" className="btn btn-outline text-sm" disabled={offset + PAGE_SIZE >= total} onClick={() => changePage(offset + PAGE_SIZE)}>Next</button>
                </div>
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                {previewUrl ? (
                  <>
                    <PdfFrame title={item?.filename || "Document"} blob={previewBlob} url={previewUrl} height={420} />
                    <a href={previewUrl} target="_blank" rel="noreferrer" className="inline-block text-sm font-medium text-brand-700 underline">
                      Open the document in a new tab
                    </a>
                    {step === "review" && (
                      <p className="text-xs text-slate-500">
                        The red dashed box is a simulation of the QR stamp. The real, scannable stamp with the
                        document&apos;s own ID is added only when you register the batch.
                      </p>
                    )}
                  </>
                ) : (
                  <div className="flex h-40 items-center justify-center rounded border border-slate-200 text-sm text-slate-500">No document selected</div>
                )}
                {item && (
                  <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                    <div>
                      <p className="text-xs uppercase tracking-wide text-slate-500">Proposed person</p>
                      <p className="break-words text-base font-semibold text-slate-900">{item.recipient_name || "Needs a person"}</p>
                      {item.student_number && <p className="text-sm text-slate-600">ID: {item.student_number}</p>}
                      <p className="text-sm text-slate-600">{typeLabel(item.document_type).split(" — ")[0]}</p>
                      {item.registered && <p className="text-sm font-semibold text-emerald-700">✓ Registered</p>}
                      <p className="mt-1 break-words text-sm text-slate-700">{item.reason}</p>
                      {item.detail && <p className="text-sm text-slate-500">{item.detail}</p>}
                    </div>

                    {!item.registered && item.candidates && item.candidates.length > 0 && item.match_status !== "auto_confirmed" && item.match_status !== "confirmed" && (
                      <div className="space-y-1">
                        <p className="text-xs font-medium text-slate-700">Possible candidates:</p>
                        <div className="flex flex-wrap gap-2">
                          {item.candidates.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              className="btn btn-outline btn-sm text-xs"
                              disabled={busy || closed}
                              onClick={() => handleConfirmItem(item, cand.id)}
                            >
                              Assign {cand.full_name} ({cand.student_number || "No ID"})
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {!closed && !item.registered && item.match_status !== "excluded" && (
                      <details key={item.id} open={!item.recipient_id && !item.candidates?.length}>
                        <summary className="tap cursor-pointer text-sm font-medium text-brand-700">
                          {item.recipient_id ? "Choose somebody else" : "Choose from the student register, or add a new person"}
                        </summary>
                        <div className="mt-2">
                          <RegisterPicker disabled={busy} onPick={(studentId) => void handleRegisterPerson(item, studentId)} />
                        </div>
                      </details>
                    )}

                    <div className={`flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 ${item.registered ? "hidden" : ""}`}>
                      {item.match_status !== "confirmed" && item.match_status !== "auto_confirmed" && item.match_status !== "excluded" && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm text-xs"
                          disabled={busy || closed || (!item.recipient_id && (!item.candidates || item.candidates.length === 0))}
                          onClick={() => handleConfirmItem(item)}
                        >
                          Confirm Match
                        </button>
                      )}

                      {item.match_status !== "excluded" ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm text-xs text-rose-700 border-rose-200 hover:bg-rose-50"
                          disabled={busy || closed}
                          onClick={() => handleExcludeItem(item)}
                        >
                          Leave out of issuance
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm text-xs text-brand-700 border-brand-200 hover:bg-brand-50"
                          disabled={busy || closed}
                          onClick={() => handleIncludeItem(item)}
                        >
                          Put back in review
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {step === "approve" && (
        <div className="card space-y-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Approve & Register Batch</h3>
            <p className="mt-1 text-sm text-slate-600">
              {counts.matched} documents matched and ready to register · {counts.need_confirming + counts.need_person} still open · {counts.left_out} left out.
            </p>
          </div>

          {registrationResult ? (
            <div className={`space-y-4 rounded-lg border p-4 sm:p-6 ${registrationResult.failed_count === 0 ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60"}`}>
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white font-bold text-lg ${registrationResult.failed_count === 0 ? "bg-emerald-600" : "bg-amber-600"}`}>{registrationResult.failed_count === 0 ? "✓" : "!"}</span>
                <div>
                  <h4 className="text-base font-bold text-emerald-950">{registrationResult.failed_count === 0 ? "Registration Complete" : resultHeadline(registrationResult.registered_count, registrationResult.failed_count).text}</h4>
                  <p className="text-sm text-emerald-800">
                    {registrationResult.registered_count} {registrationResult.registered_count === 1 ? "document" : "documents"} successfully registered and sealed.
                    {registrationResult.failed_count > 0 && ` ${registrationResult.failed_count} items failed.`}
                  </p>
                </div>
              </div>

              <BatchPins pins={pins} onSaved={() => setPinsCopied(true)} />

              {registrationResult.registered_count > 1 && (
                <BulkDownloadButtons batchId={batch.id} count={registrationResult.registered_count} />
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                {registrationResult.failed_count > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary text-sm"
                    onClick={() => {
                      if (pinsWaiting && !window.confirm(PINS_MESSAGE)) return;
                      setRegistrationResult(null);
                      setTermsAgreed(false);
                      setStep("match");
                      void changePage(0, "needs_attention", "");
                    }}
                  >
                    Put right what failed
                  </button>
                )}
                <Link href="/dashboard/documents" className="btn btn-primary text-sm">
                  View in Document Registry →
                </Link>
                <button
                  type="button"
                  className="btn btn-outline text-sm"
                  onClick={() => {
                    if (pinsWaiting && !window.confirm(PINS_MESSAGE)) return;
                    setRegistrationResult(null);
                    setTermsAgreed(false);
                    setCreatePins(false);
                    setBatch(null);
                  }}
                >
                  Start Another Batch
                </button>
              </div>

              {registrationResult.failed.length > 0 && (
                <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-4">
                  <h5 className="text-xs font-semibold uppercase text-rose-900">Items Needing Attention:</h5>
                  <ul className="mt-2 space-y-1 text-xs text-rose-800">
                    {registrationResult.failed.map((fl, i) => (
                      <li key={i} className="break-words"><strong>{fl.holder_name || fl.filename || `Row ${fl.row}`}</strong>: {explainFailure(fl.error).title}. {explainFailure(fl.error).advice}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {batch.match_counts.matched_without_email > 0 && !closed && (
                <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-relaxed text-amber-950" role="status">
                 <p>
                  <strong>
                    {batch.match_counts.matched_without_email === 1 ? "1 matched person has no email in this batch." : `${batch.match_counts.matched_without_email} matched people have no email in this batch.`}
                  </strong>{" "}
                  A new document needs its holder&apos;s email. Unless the student register already has one, that certificate will be set aside with the reason, and the rest will be registered.
                 </p>
                 <label className="flex min-h-11 cursor-pointer items-start gap-3">
                   <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={createPins} disabled={registering} onChange={(event) => setCreatePins(event.target.checked)} />
                   <span><strong>Create a PIN for each person without an email.</strong> You will see the PINs once, after registering.</span>
                 </label>
                </div>
              )}

              <QrPositionPicker value={qrPosition} onChange={setQrPosition} />

              <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  checked={batch.notify_holders}
                  disabled={busy || closed || registering}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setBusy(true);
                    updateBatch(batch.id, { expected_version: batch.version, notify_holders: next })
                      .then(setBatch)
                      .catch((err) => showToast(err instanceof Error ? err.message : "Could not update the email setting.", "error"))
                      .finally(() => setBusy(false));
                  }}
                />
                <div>
                  <span className="font-medium text-slate-900">Email notification to holders</span>
                  <p className="text-xs text-slate-500">
                    {batch.notify_holders
                      ? `${batch.match_counts.matched_with_email} ${batch.match_counts.matched_with_email === 1 ? "matched holder has an email address and" : "matched holders have an email address and"} will receive a notification upon issuance.`
                      : "Automatic holder emails are turned off for this batch."}
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-lg border border-brand-200 bg-brand-50/50 p-4 text-sm text-brand-950 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-brand-400 text-brand-600 focus:ring-brand-500"
                  checked={termsAgreed}
                  disabled={busy || closed || registering}
                  onChange={(e) => setTermsAgreed(e.target.checked)}
                />
                <div>
                  <span className="font-semibold text-brand-950">Confirm issuance authorization *</span>
                  <p className="text-xs text-brand-800">
                    I confirm that I am authorized to issue these official document records on behalf of this institution. Tamper-evident cryptographic signatures will be generated for each document.
                  </p>
                </div>
              </label>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  className="btn btn-outline text-sm"
                  onClick={() => setStep("review")}
                  disabled={registering}
                >
                  ← Back to Review
                </button>

                <button
                  type="button"
                  className="btn btn-primary text-sm px-6 py-2.5 shadow-sm"
                  disabled={busy || closed || registering || counts.matched === 0 || !termsAgreed}
                  onClick={handleRegisterBatch}
                >
                  {registering
                    ? "Issuing & Signing Documents..."
                    : `Register ${counts.matched} ${counts.matched === 1 ? "Document" : "Documents"} Now`}
                </button>
              </div>

              {counts.matched === 0 && (
                <p className="text-xs text-amber-700 bg-amber-50 p-3 rounded-md border border-amber-200">
                  There are currently 0 matched documents. Go to the <strong>Match</strong> or <strong>Review</strong> tab to confirm recipients before registration.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

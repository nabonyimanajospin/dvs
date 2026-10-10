"use client";

import { FormEvent, KeyboardEvent, useEffect, useState } from "react";
import Link from "next/link";
import { CardSkeleton } from "@/components/Skeleton";
import { resolveApiBase } from "@/lib/api";
import {
  getBatchDownloadZipUrl,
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
import { showToast } from "@/lib/toast";

const TYPES = ["CRT", "DEG", "TRN", "CRS", "LIC"];
const PAGE_SIZE = 8;
const STEPS = [
  ["recipients", "Recipients"],
  ["certificates", "Documents"],
  ["match", "Match"],
  ["review", "Review"],
  ["approve", "Approve"],
] as const;

type Step = (typeof STEPS)[number][0];
type Filter = "needs_attention" | "matched" | "left_out" | "";

function countsLine(counts: MatchCounts | undefined): string {
  if (!counts || counts.certificates === 0) return "No documents yet";
  return `${counts.matched} matched · ${counts.need_confirming} need confirming · ${counts.need_person} need a person`;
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
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [registrationResult, setRegistrationResult] = useState<BulkRegistrationResult | null>(null);
  const [qrPosition, setQrPosition] = useState<string>("bottom_right");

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
      setBatch((prev) => (prev ? { ...prev, match_counts: res.counts } : null));
      setItems((prev) =>
        prev.map((it) => (it.id === targetItem.id ? { ...it, ...res.item } : it))
      );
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
      setBatch((prev) => (prev ? { ...prev, match_counts: res.counts } : null));
      setItems((prev) =>
        prev.map((it) => (it.id === targetItem.id ? { ...it, ...res.item } : it))
      );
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
      const result = await registerBatch(batch.id, termsAgreed, qrPosition);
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
      return;
    }
    let cancelled = false;
    let url = "";
    fetch(`${resolveApiBase()}/batches/${batch.id}/files/${item.file_id}`, { credentials: "include", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("The document could not be opened.");
        url = URL.createObjectURL(await res.blob());
        if (!cancelled) setPreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setPreviewUrl(null);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [batch, items, selected]);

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

  async function handleFiles(list: FileList | null) {
    if (!batch || !list?.length) return;
    const files = Array.from(list);
    const zipCount = files.filter((file) => file.name.toLowerCase().endsWith(".zip")).length;
    if (zipCount && files.length > 1) {
      showToast("Choose one ZIP, or choose the PDF files.", "error");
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
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-700">
            Batch name
            <input className="input mt-1" value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label className="block text-sm text-slate-700">
            Document type
            <select className="input mt-1" value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
              {TYPES.map((type) => (
                <option key={type} value={type}>{type}</option>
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
  const closed = batch.status === "cancelled" || batch.status === "expired";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{batch.name}</h2>
          <p className="text-sm text-slate-600">{countsLine(counts)}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-outline text-sm" onClick={() => setBatch(null)}>Save and exit</button>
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
          <label className="block text-sm text-slate-700">
            Recipient list (CSV)
            <input className="input mt-1" type="file" accept=".csv,text/csv" disabled={busy || closed} onChange={(event) => { const file = event.target.files?.[0] || null; event.target.value = ""; handleRecipients(file); }} />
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
          <p className="text-sm text-slate-600">Up to 500 PDFs, or one ZIP of up to 200 MB.</p>
          <label className="block text-sm text-slate-700">
            Documents
            <input className="input mt-1" type="file" accept=".pdf,.zip,application/pdf,application/zip" multiple disabled={busy || closed} onChange={(event) => { const list = event.target.files; event.target.value = ""; handleFiles(list); }} />
          </label>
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
            {counts.certificates} documents · {batch.recipient_count} people · {counts.matched} matched · {counts.need_confirming} need confirming · {counts.need_person} need a person · {counts.left_out} left out
          </p>
          {step === "review" && <p className="text-sm text-slate-600">Look through the document beside the person. Changing a person is the next step.</p>}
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
                  <iframe title={item?.filename || "Document"} src={previewUrl} className="h-[420px] w-full rounded border border-slate-200" />
                ) : (
                  <div className="flex h-40 items-center justify-center rounded border border-slate-200 text-sm text-slate-500">No document selected</div>
                )}
                {item && (
                  <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                    <div>
                      <p className="text-xs uppercase tracking-wide text-slate-500">Proposed person</p>
                      <p className="break-words text-base font-semibold text-slate-900">{item.recipient_name || "Needs a person"}</p>
                      {item.student_number && <p className="text-sm text-slate-600">ID: {item.student_number}</p>}
                      <p className="mt-1 break-words text-sm text-slate-700">{item.reason}</p>
                      {item.detail && <p className="text-sm text-slate-500">{item.detail}</p>}
                    </div>

                    {item.candidates && item.candidates.length > 0 && item.match_status !== "auto_confirmed" && item.match_status !== "confirmed" && (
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

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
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
            <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white font-bold text-lg">✓</span>
                <div>
                  <h4 className="text-base font-bold text-emerald-950">Registration Complete</h4>
                  <p className="text-sm text-emerald-800">
                    {registrationResult.registered_count} {registrationResult.registered_count === 1 ? "document" : "documents"} successfully registered and sealed.
                    {registrationResult.failed_count > 0 && ` ${registrationResult.failed_count} items failed.`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <Link href="/dashboard/documents" className="btn btn-primary text-sm">
                  View in Document Registry →
                </Link>
                {registrationResult.registered_count > 1 && (
                  <a
                    href={getBatchDownloadZipUrl(batch.id)}
                    download
                    className="btn btn-outline text-sm border-brand-300 text-brand-700 hover:bg-brand-50 flex items-center gap-2"
                  >
                    <span>📦</span> Download All Stamped PDFs (.ZIP)
                  </a>
                )}
                <button
                  type="button"
                  className="btn btn-outline text-sm"
                  onClick={() => {
                    setRegistrationResult(null);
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
                      <li key={i}>Row {fl.row}: {fl.error}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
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
                      ? `${batch.will_email} ${batch.will_email === 1 ? "holder" : "holders"} with verified email will receive notification upon issuance.`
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

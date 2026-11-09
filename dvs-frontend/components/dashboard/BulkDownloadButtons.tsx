"use client";

import { useState } from "react";
import { FileText, Package, Printer } from "lucide-react";
import {
  describeDownload,
  downloadBatchDocuments,
  downloadChosenDocuments,
  type DownloadKind,
} from "@/lib/bulk-download";

type BulkDownloadButtonsProps = {
  count: number;
} & ({ batchId: string; documentIds?: never } | { documentIds: string[]; batchId?: never });

/**
 * After issuing many documents: one PDF to print them all, or a ZIP of separate files.
 * If anything could not be included the message stays on screen, because a missing certificate
 * is something to notice before printing, not after.
 */
export default function BulkDownloadButtons({ count, batchId, documentIds }: BulkDownloadButtonsProps) {
  const [busy, setBusy] = useState<DownloadKind | null>(null);
  const [report, setReport] = useState<{ text: string; ok: boolean } | null>(null);

  async function run(kind: DownloadKind) {
    setBusy(kind);
    setReport(null);
    try {
      const outcome = batchId
        ? await downloadBatchDocuments(batchId, kind)
        : await downloadChosenDocuments(documentIds ?? [], kind);
      setReport(describeDownload(outcome, kind));
    } catch (error) {
      setReport({ ok: false, text: error instanceof Error ? error.message : "The download failed. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  // One document: its official file, nothing else to choose. Several: the official files are what holders get and
  // what passes an upload check; the joined print copy is only for paper, and says so.
  const single = count === 1;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {single ? (
          <button type="button" className="btn btn-primary gap-2 text-sm" disabled={busy !== null} onClick={() => void run("print")}>
            <FileText className="h-4 w-4" aria-hidden="true" />
            {busy === "print" ? "Preparing your PDF…" : "Download the official PDF"}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-primary gap-2 text-sm" disabled={busy !== null} onClick={() => void run("zip")}>
              <Package className="h-4 w-4" aria-hidden="true" />
              {busy === "zip" ? "Preparing your ZIP…" : `Download the official files (${count}, ZIP)`}
            </button>
            <button type="button" className="btn btn-outline gap-2 text-sm" disabled={busy !== null} onClick={() => void run("print")}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              {busy === "print" ? "Preparing your PDF…" : "One PDF for printing only"}
            </button>
          </>
        )}
      </div>
      {!single && (
        <p className="text-xs leading-relaxed text-slate-500">
          Give each holder their own official file. The printing PDF joins all of them for paper; it is not an issued
          file, so an upload check will call it a print copy and ask for each document&apos;s number.
        </p>
      )}
      {report && (
        <p
          role={report.ok ? "status" : "alert"}
          className={`rounded-lg border px-3 py-2 text-sm ${
            report.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {report.text}
        </p>
      )}
    </div>
  );
}

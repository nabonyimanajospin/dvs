"use client";

import { useState } from "react";
import { Check, Copy, Download, RefreshCw } from "lucide-react";
import { documentQrUrl, regenerateDocumentQr } from "@/lib/services/documents";
import { showToast } from "@/lib/toast";

type Props = {
  publicDocumentId: string;
  /** Document status as the server reports it (active, revoked, ...). */
  status: string;
  verifyUrl: string;
  scans: number;
  canRegenerate: boolean;
  /** Called after a fresh image was made, so the history list can show the new entry. */
  onRegenerated: () => void;
};

const QR_STATUS: Record<string, { label: string; meaning: string; tone: string }> = {
  active: { label: "Active", meaning: "Scanning it shows that the document is genuine.", tone: "bg-emerald-100 text-emerald-900" },
  pending_approval: { label: "Not live yet", meaning: "Scanning it shows \"not found\" until the document is approved.", tone: "bg-amber-100 text-amber-900" },
  revoked: { label: "Revoked", meaning: "Scanning it shows that the document was withdrawn.", tone: "bg-rose-100 text-rose-900" },
  expired: { label: "Expired", meaning: "Scanning it shows that the document has expired.", tone: "bg-amber-100 text-amber-900" },
  disputed: { label: "Under review", meaning: "Scanning it shows that the document is being reviewed.", tone: "bg-indigo-100 text-indigo-900" },
};

/** The document's QR code: what it looks like, what it does today, and how to get the image. */
export default function DocumentQrPanel({ publicDocumentId, status, verifyUrl, scans, canRegenerate, onRegenerated }: Props) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = QR_STATUS[status] ?? { label: status, meaning: "", tone: "bg-slate-100 text-slate-800" };

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(verifyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Could not copy. Select the address and copy it by hand.", "error");
    }
  }

  async function regenerate() {
    setBusy(true);
    try {
      await regenerateDocumentQr(publicDocumentId);
      showToast("A fresh QR image was saved. The QR already printed on the PDF keeps working.", "success");
      onRegenerated();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not create a fresh QR image.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="qr-heading">
      <h2 id="qr-heading" className="text-base font-semibold text-slate-900">
        QR code
      </h2>
      <div className="mt-4 flex flex-col gap-5 sm:flex-row">
        <div className="shrink-0 self-start rounded-lg border border-slate-200 bg-white p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, per-request image; there is nothing to optimise */}
          <img src={documentQrUrl(publicDocumentId)} alt={`QR code for document ${publicDocumentId}`} width={160} height={160} className="h-40 w-40" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${state.tone}`}>{state.label}</span>
            <span>{state.meaning}</span>
          </p>
          <div>
            <p className="text-sm text-slate-500">It opens this page</p>
            <p className="mt-0.5 break-all font-mono text-sm text-slate-900">{verifyUrl}</p>
          </div>
          <p className="text-sm text-slate-600">
            Scanned or checked <strong>{scans.toLocaleString()}</strong> time{scans === 1 ? "" : "s"}.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <a href={documentQrUrl(publicDocumentId, true)} download className="btn btn-outline gap-2 px-3 py-2 text-xs">
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download QR image
            </a>
            <button type="button" onClick={() => void copyAddress()} className="btn btn-outline gap-2 px-3 py-2 text-xs">
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              {copied ? "Copied" : "Copy address"}
            </button>
            {canRegenerate && (
              <button type="button" onClick={() => void regenerate()} disabled={busy} className="btn btn-outline gap-2 px-3 py-2 text-xs">
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
                {busy ? "Working..." : "Regenerate QR image"}
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Regenerating draws a new image of the same code (for example after the website address changed). The signed PDF is not changed.
          </p>
        </div>
      </div>
    </section>
  );
}

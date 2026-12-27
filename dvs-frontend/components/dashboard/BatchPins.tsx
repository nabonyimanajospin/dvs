"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";
import { showToast } from "@/lib/toast";

export type BatchPin = { name: string; documentId: string; pin: string };

export function pinsFrom(rows: { holder_name: string; public_document_id: string; verification_pin?: string | null }[]): BatchPin[] {
  return rows.flatMap((row) => (row.verification_pin ? [{ name: row.holder_name, documentId: row.public_document_id, pin: row.verification_pin }] : []));
}

/** The PINs made for a batch. The server keeps only their fingerprints, so this is the one time they can be read. */
export default function BatchPins({ pins, onSaved }: { pins: BatchPin[]; onSaved?: () => void }) {
  const [copied, setCopied] = useState(false);
  if (pins.length === 0) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(pins.map((row) => `${row.name}\t${row.documentId}\t${row.pin}`).join("\n"));
      setCopied(true);
      onSaved?.();
    } catch {
      showToast("Could not copy. Write the PINs down.", "error");
    }
  }

  return (
    <section aria-label="PINs for people without an email" className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-950">
        <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
        {pins.length === 1 ? "1 PIN. It is" : `${pins.length} PINs. They are`} shown only this once.
      </p>
      <p className="text-sm text-amber-900">
        Copy or write down before you leave this page, and give each PIN only to its holder. It opens the full name, the grades and the PDF.
      </p>
      <ul className="max-h-72 divide-y divide-amber-200 overflow-y-auto rounded-lg border border-amber-200 bg-white">
        {pins.map((row) => (
          <li key={row.documentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 break-words">
              <span className="font-semibold text-slate-900">{row.name}</span>
              <span className="text-slate-500"> · {row.documentId}</span>
            </span>
            <span data-testid="batch-pin" className="font-mono text-lg font-bold tracking-[0.15em] text-slate-900">{row.pin}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-outline min-h-11 bg-white text-sm" onClick={() => void copy()}>
        {copied ? "✓ Copied" : "Copy all PINs"}
      </button>
    </section>
  );
}

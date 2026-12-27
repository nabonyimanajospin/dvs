"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { showToast } from "@/lib/toast";

/** A PIN that was just created. The server keeps only its fingerprint, so this is the one time it can be read. */
export default function HolderPin({ pin }: { pin: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(pin);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Could not copy. Write the PIN down.", "error");
    }
  }

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4" role="status">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-950">
        <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
        The holder&apos;s PIN. It is shown only this once.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span data-testid="holder-pin" className="rounded-md bg-white px-4 py-2 font-mono text-2xl font-bold tracking-[0.2em] text-slate-900">
          {pin}
        </span>
        <button type="button" onClick={() => void copy()} className="btn btn-outline min-h-11 gap-2 text-sm">
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-amber-900">
        Write it down now and give it only to the holder. Anyone who has it can open the full name, the grades and the PDF.
      </p>
    </div>
  );
}

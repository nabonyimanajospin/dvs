"use client";

import { FormEvent, useState } from "react";
import { confirmHolderName } from "@/lib/services/verification";
import { errorToUserMessage } from "@/lib/user-facing-errors";

type ConfirmPaperCardProps = { documentId: string };

/**
 * A QR code can be copied onto a fake paper, and scanning it then shows the real record. So the person
 * holding the paper types the name printed on it; the answer is only "matches" or "does not match".
 */
export default function ConfirmPaperCard({ documentId }: ConfirmPaperCardProps) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<"match" | "mismatch" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function check(event: FormEvent) {
    event.preventDefault();
    if (busy || name.trim().length < 2) return;
    setBusy(true);
    setProblem(null);
    try {
      setAnswer((await confirmHolderName(documentId, name.trim())) ? "match" : "mismatch");
    } catch (error) {
      setAnswer(null);
      setProblem(errorToUserMessage(error, "verify"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Check the paper" className="rounded-xl border border-brand-200 bg-brand-50 p-4 print:hidden">
      <h2 className="text-sm font-bold text-brand-900">Holding a printed copy? Check it matches</h2>
      <p className="mt-1 text-sm text-slate-700">
        Anyone can copy a QR code onto another paper. Type the holder&apos;s name exactly as it is printed on your paper. We will tell you
        only whether it matches this record, and we will not show the record&apos;s name.
      </p>
      <form onSubmit={check} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="paper-name" className="sr-only">Name printed on the paper</label>
        <input
          id="paper-name"
          className="input flex-1"
          placeholder="Name printed on the paper"
          value={name}
          onChange={(event) => { setName(event.target.value); setAnswer(null); }}
          maxLength={200}
          autoComplete="off"
        />
        <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>{busy ? "Checking…" : "Check the name"}</button>
      </form>
      {answer === "match" && (
        <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
          The name on your paper matches this official record. Also check that the institution above is the one named on the paper.
        </p>
      )}
      {answer === "mismatch" && (
        <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900">
          The name does not match this record. Do not accept the paper as genuine: it may be a copy or a fake that carries a real QR code.
          Check the spelling (full name, as printed) and try once more.
        </p>
      )}
      {problem && <p role="alert" className="mt-3 text-sm text-red-800">{problem}</p>}
    </section>
  );
}

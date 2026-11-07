"use client";

import { FormEvent, useState } from "react";
import { confirmPaper, type PaperCheck } from "@/lib/services/verification";
import { errorToUserMessage } from "@/lib/user-facing-errors";

type ConfirmPaperCardProps = { documentId: string };

/**
 * A QR code can be copied onto a fake paper, and scanning it then shows the real record. So the person
 * holding the paper types the name printed on it, and the grade if it shows one; each answer is only
 * "matches" or "does not match". The grade is answered only when the name matches.
 */
export default function ConfirmPaperCard({ documentId }: ConfirmPaperCardProps) {
  const [name, setName] = useState("");
  const [grade, setGrade] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<(PaperCheck & { askedGrade: boolean }) | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function check(event: FormEvent) {
    event.preventDefault();
    if (busy || name.trim().length < 2) return;
    setBusy(true);
    setProblem(null);
    try {
      const askedGrade = grade.trim().length > 0;
      const result = await confirmPaper(documentId, name.trim(), askedGrade ? grade.trim() : undefined);
      setAnswer({ ...result, askedGrade });
    } catch (error) {
      setAnswer(null);
      setProblem(errorToUserMessage(error, "verify"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Check the paper" className="rounded-lg border border-brand-200 bg-brand-50 p-4 print:hidden">
      <h2 className="text-sm font-bold text-brand-900">Holding a printed copy? Check it matches</h2>
      <p className="mt-1 text-sm text-slate-700">
        Anyone can copy a QR code onto another paper. Type the holder&apos;s name exactly as it is printed on your paper, and the grade
        if your paper shows one. We will tell you only whether they match this record, and we will not show the record.
      </p>
      <form onSubmit={check} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label htmlFor="paper-name" className="sr-only">Name printed on the paper</label>
        <input
          id="paper-name"
          className="input"
          placeholder="Name printed on the paper"
          value={name}
          onChange={(event) => { setName(event.target.value); setAnswer(null); }}
          maxLength={200}
          autoComplete="off"
        />
        <label htmlFor="paper-grade" className="sr-only">Grade printed on the paper (optional)</label>
        <input
          id="paper-grade"
          className="input"
          placeholder="Grade on the paper (optional)"
          value={grade}
          onChange={(event) => { setGrade(event.target.value); setAnswer(null); }}
          maxLength={80}
          autoComplete="off"
        />
        <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>{busy ? "Checking…" : "Check the paper"}</button>
      </form>
      {answer?.matches === true && (
        <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
          The name on your paper matches this official record. Also check that the institution above is the one named on the paper.
        </p>
      )}
      {answer?.matches === false && (
        <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900">
          The name does not match this record. Do not accept the paper as genuine: it may be a copy or a fake that carries a real QR code.
          Check the spelling (full name, as printed) and try once more.
        </p>
      )}
      {answer?.matches && answer.askedGrade && answer.gradeMatches === true && (
        <p role="status" className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
          The grade on your paper matches this record.
        </p>
      )}
      {answer?.matches && answer.askedGrade && answer.gradeMatches === false && (
        <p role="alert" className="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900">
          The grade does not match this record. Do not accept the paper as it is: the grade may have been changed. Check you typed it
          exactly as printed.
        </p>
      )}
      {answer?.matches && answer.askedGrade && answer.gradeMatches == null && (
        <p role="status" className="mt-2 text-sm text-slate-700">
          This record has no grade to compare.
        </p>
      )}
      {problem && <p role="alert" className="mt-3 text-sm text-red-800">{problem}</p>}
    </section>
  );
}

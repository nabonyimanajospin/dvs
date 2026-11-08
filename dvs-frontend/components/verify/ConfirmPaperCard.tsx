"use client";

import { FormEvent, useState } from "react";
import { confirmPaper, type PaperCheck } from "@/lib/services/verification";
import { errorToUserMessage } from "@/lib/user-facing-errors";
import { useLanguage } from "@/lib/i18n/LanguageProvider";

type ConfirmPaperCardProps = { documentId: string };

/**
 * A QR code can be copied onto a fake paper, and scanning it then shows the real record. So the person
 * holding the paper types the name printed on it, and the grade if it shows one; each answer is only
 * "matches" or "does not match". The grade is answered only when the name matches.
 */
export default function ConfirmPaperCard({ documentId }: ConfirmPaperCardProps) {
  const { t } = useLanguage();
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
    <section aria-label={t("paper.aria")} className="rounded-lg border border-brand-200 bg-brand-50 p-4 print:hidden">
      <h2 className="text-sm font-bold text-brand-900">{t("paper.title")}</h2>
      <p className="mt-1 text-sm text-slate-700">
        {t("paper.intro")}
      </p>
      <form onSubmit={check} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label htmlFor="paper-name" className="sr-only">{t("paper.nameLabel")}</label>
        <input
          id="paper-name"
          className="input"
          placeholder={t("paper.nameLabel")}
          value={name}
          onChange={(event) => { setName(event.target.value); setAnswer(null); }}
          maxLength={200}
          autoComplete="off"
        />
        <label htmlFor="paper-grade" className="sr-only">{t("paper.gradeLabel")}</label>
        <input
          id="paper-grade"
          className="input"
          placeholder={t("paper.gradePlaceholder")}
          value={grade}
          onChange={(event) => { setGrade(event.target.value); setAnswer(null); }}
          maxLength={80}
          autoComplete="off"
        />
        <button className="btn btn-primary" disabled={busy || name.trim().length < 2}>{busy ? t("paper.checking") : t("paper.check")}</button>
      </form>
      {answer?.matches === true && (
        <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
          {t("paper.nameMatch")}
        </p>
      )}
      {answer?.matches === false && (
        <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900">
          {t("paper.nameMismatch")}
        </p>
      )}
      {answer?.matches && answer.askedGrade && answer.gradeMatches === true && (
        <p role="status" className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
          {t("paper.gradeMatch")}
        </p>
      )}
      {answer?.matches && answer.askedGrade && answer.gradeMatches === false && (
        <p role="alert" className="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-medium text-red-900">
          {t("paper.gradeMismatch")}
        </p>
      )}
      {answer?.matches && answer.askedGrade && answer.gradeMatches == null && (
        <p role="status" className="mt-2 text-sm text-slate-700">
          {t("paper.noGrade")}
        </p>
      )}
      {problem && <p role="alert" className="mt-3 text-sm text-red-800">{problem}</p>}
    </section>
  );
}

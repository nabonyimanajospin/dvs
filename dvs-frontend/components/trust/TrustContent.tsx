"use client";

import Link from "next/link";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { MessageKey } from "@/lib/i18n/messages";


const CONTROLS = [
  { title: "trust.c1.title", body: "trust.c1.body" },
  { title: "trust.c2.title", body: "trust.c2.body" },
  { title: "trust.c3.title", body: "trust.c3.body" },
  { title: "trust.c4.title", body: "trust.c4.body" },
] as const satisfies ReadonlyArray<{ title: MessageKey; body: MessageKey }>;

// The status column shows the system's own codes; the meaning is translated.
const RESULTS = [
  { status: "VERIFIED", meaning: "trust.r.verified" },
  { status: "REVOKED", meaning: "trust.r.revoked" },
  { status: "EXPIRED", meaning: "trust.r.expired" },
  { status: "TAMPERED", meaning: "trust.r.tampered" },
  { status: "NOT FOUND", meaning: "trust.r.notFound" },
] as const satisfies ReadonlyArray<{ status: string; meaning: MessageKey }>;

export default function TrustContent() {
  const { t } = useLanguage();
  return (
    <div className="bg-[var(--ddvs-paper)]">
      <section className="border-b border-slate-200 bg-[var(--ddvs-ink)] text-white">
        <div className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200">
            {t("trust.assurance")}
          </p>
          <div className="mt-5 h-px w-24 bg-brand-400" />
          <h1 className="font-display mt-8 text-4xl font-semibold tracking-tight sm:text-5xl">
            {t("trust.title")}
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-white/70 sm:text-lg">
            {t("trust.intro")}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
          {t("trust.controls")}
        </p>
        <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
          {t("trust.controlsTitle")}
        </h2>
        <div className="mt-12 grid grid-cols-1 gap-px bg-slate-200 sm:grid-cols-2">
          {CONTROLS.map((item) => (
            <div key={item.title} className="bg-[var(--ddvs-paper)] p-8">
              <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                {t(item.title)}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{t(item.body)}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
            {t("trust.flow")}
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
            {t("trust.flowTitle")}
          </h2>
          <ol className="mt-10 max-w-3xl space-y-8">
            <li className="flex gap-5">
              <span className="font-display text-2xl font-semibold text-brand-700/30">01</span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                  {t("trust.step1.title")}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {t("trust.step1.body")}
                </p>
              </div>
            </li>
            <li className="flex gap-5">
              <span className="font-display text-2xl font-semibold text-brand-700/30">02</span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                  {t("trust.step2.title")}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {t("trust.step2.body")}
                </p>
              </div>
            </li>
            <li className="flex gap-5">
              <span className="font-display text-2xl font-semibold text-brand-700/30">03</span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
                  {t("trust.step3.title")}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {t("trust.step3.body")}
                </p>
              </div>
            </li>
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
          {t("trust.outcomes")}
        </p>
        <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
          {t("trust.outcomesTitle")}
        </h2>
        <div className="mt-10 overflow-hidden border border-slate-200">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-white">
                <th className="px-5 py-3 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {t("trust.status")}
                </th>
                <th className="px-5 py-3 text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  {t("trust.meaning")}
                </th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map((row) => (
                <tr key={row.status} className="border-b border-slate-100 last:border-0">
                  <td className="px-5 py-4 align-top font-mono text-xs font-semibold text-[var(--ddvs-ink)]">
                    {row.status}
                  </td>
                  <td className="px-5 py-4 text-sm leading-relaxed text-slate-600">
                    {t(row.meaning)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-6 py-16 sm:px-8 lg:grid-cols-2 lg:px-10">
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              {t("trust.scope")}
            </p>
            <h2 className="font-display mt-3 text-2xl font-semibold text-[var(--ddvs-ink)]">
              {t("trust.confirmsTitle")}
            </h2>
            <ul className="mt-6 space-y-3 text-sm leading-relaxed text-slate-600">
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                {t("trust.confirms1")}
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                {t("trust.confirms2")}
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                {t("trust.confirms3")}
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                {t("trust.confirms4")}
              </li>
            </ul>
          </div>
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              {t("trust.limits")}
            </p>
            <h2 className="font-display mt-3 text-2xl font-semibold text-[var(--ddvs-ink)]">
              {t("trust.limitsTitle")}
            </h2>
            <ul className="mt-6 space-y-3 text-sm leading-relaxed text-slate-600">
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                {t("trust.limits1")}
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                {t("trust.limits2")}
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                {t("trust.limits3")}
              </li>
              <li className="flex gap-3">
                <span className="mt-2 h-px w-4 shrink-0 bg-slate-400" aria-hidden />
                {t("trust.limits4")}
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:px-10">
        <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
          {t("trust.operations")}
        </p>
        <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
          {t("trust.safeguards")}
        </h2>
        <div className="mt-10 grid grid-cols-1 gap-8 sm:grid-cols-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--ddvs-ink)]">
              {t("trust.makerChecker.title")}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {t("trust.makerChecker.body")}
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--ddvs-ink)]">
              {t("trust.audit.title")}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {t("trust.audit.body")}
            </p>
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-[var(--ddvs-ink)]">
              {t("trust.access.title")}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {t("trust.access.body")}
            </p>
          </div>
        </div>

        <div className="mt-14 border border-slate-200 bg-white p-8">
          <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
            {t("trust.pilot.title")}
          </h3>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-600">
            {t("trust.pilot.body")}
          </p>
        </div>
      </section>

      <section className="bg-[var(--ddvs-ink)] text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-14 sm:flex-row sm:items-end sm:justify-between sm:px-8 lg:px-10">
          <div className="max-w-xl">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200">
              {t("trust.next")}
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold">
              {t("trust.nextTitle")}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/65">
              {t("trust.nextBody")}
            </p>
          </div>
          <div className="grid w-full gap-3 sm:w-auto sm:shrink-0 sm:auto-cols-fr sm:grid-flow-col">
            <Link
              href="/verify"
              className="inline-flex items-center justify-center border border-white bg-white px-7 py-3 text-sm font-semibold tracking-wide text-[var(--ddvs-ink)] transition-colors hover:bg-brand-50"
            >
              {t("trust.openVerification")}
            </Link>
            <Link
              href="/institutions"
              className="inline-flex items-center justify-center border border-white/35 px-7 py-3 text-sm font-semibold tracking-wide text-white transition-colors hover:border-white hover:bg-white/5"
            >
              {t("trust.approvedInstitutions")}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { MessageKey } from "@/lib/i18n/messages";

const LAST_CHANGED = "2026-12-27";

const SECTIONS = {
  privacy: ["who", "holder", "staff", "visitor", "why", "see", "keep", "rights", "cookies"],
  terms: ["use", "inst", "docs", "plans", "suspend", "liability"],
} as const;

/** The public Privacy and Terms pages. The words are in lib/i18n/account.ts; one line of a section is one bullet. */
export default function LegalContent({ page }: { page: "privacy" | "terms" }) {
  const { t, lang } = useLanguage();
  const other = page === "privacy" ? "terms" : "privacy";
  const email = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@ddvs.rw";
  const [beforeEmail, afterEmail] = t("legal.contactAt", { email: "\n" }).split("\n");
  // Not every browser knows month names in Kinyarwanda, so that page shows the date in figures.
  const changed = lang === "rw" ? LAST_CHANGED : new Date(`${LAST_CHANGED}T00:00:00Z`).toLocaleDateString(lang, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div className="container-page">
      <article className="mx-auto max-w-3xl">
        <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong className="block">{t("legal.draft")}</strong>
          {t("legal.draftText")}
        </p>

        <h1 className="mt-8 text-3xl font-bold tracking-tight text-slate-900">{t(`${page}.title`)}</h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600">{t(`${page}.intro`)}</p>
        <p className="mt-2 text-sm text-slate-500">{t("legal.updated", { date: changed })}</p>

        <div className="mt-8 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white px-5 sm:px-8">
          {SECTIONS[page].map((name) => {
            const lines = t(`${page}.${name}.body` as MessageKey).split("\n");
            return (
              <section key={name} className="py-6" aria-labelledby={`${page}-${name}`}>
                <h2 id={`${page}-${name}`} className="text-lg font-semibold text-slate-900">
                  {t(`${page}.${name}.title` as MessageKey)}
                </h2>
                {lines.length === 1 ? (
                  <p className="mt-2 leading-relaxed text-slate-700">{lines[0]}</p>
                ) : (
                  <ul className="mt-2 list-disc space-y-2 pl-5 leading-relaxed text-slate-700 marker:text-slate-400">
                    {lines.map((line) => <li key={line}>{line}</li>)}
                  </ul>
                )}
              </section>
            );
          })}
          <section className="py-6" aria-labelledby={`${page}-contact`}>
            <h2 id={`${page}-contact`} className="text-lg font-semibold text-slate-900">{t(`${page}.contact.title`)}</h2>
            <p className="mt-2 leading-relaxed text-slate-700">
              {beforeEmail}
              <a href={`mailto:${email}`} className="font-medium text-brand-700 underline">{email}</a>
              {afterEmail}
            </p>
          </section>
        </div>

        <p className="mt-6 text-sm text-slate-600">
          {t("legal.seeOther")}{" "}
          <Link href={`/${other}`} className="tap font-medium text-brand-700 underline">{t(`legal.${other}`)}</Link>
        </p>
      </article>
    </div>
  );
}

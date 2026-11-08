"use client";

import { usePathname } from "next/navigation";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { LANGUAGES } from "@/lib/i18n/messages";

/** Pages whose words exist in every language. Elsewhere the switcher is hidden, so it never promises a change it cannot make. */
export function isTranslatedPage(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/verify" ||
    pathname.startsWith("/verify/") ||
    pathname === "/trust" ||
    pathname === "/institutions"
  );
}

/** ENG · FRA · KIN, top right of the public pages. English unless the visitor picks another for this tab. */
export default function LanguageSwitcher() {
  const pathname = usePathname();
  const { lang, setLang, t } = useLanguage();
  if (!isTranslatedPage(pathname)) return null;

  return (
    <div
      role="group"
      aria-label={t("lang.label")}
      className="flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold"
    >
      {LANGUAGES.map((language) => {
        const active = language.code === lang;
        return (
          <button
            key={language.code}
            type="button"
            lang={language.htmlLang}
            title={language.name}
            aria-label={language.name}
            aria-pressed={active}
            onClick={() => setLang(language.code)}
            className={`rounded-full px-2.5 py-1 tracking-wide transition-colors ${
              active ? "bg-brand-700 text-white shadow-sm" : "text-slate-600 hover:bg-white hover:text-brand-800"
            }`}
          >
            {language.short}
          </button>
        );
      })}
    </div>
  );
}

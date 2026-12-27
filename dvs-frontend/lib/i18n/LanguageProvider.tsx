"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isTranslatedPage } from "@/lib/i18n/translated-pages";
import { LANGUAGES, translate, type Lang, type MessageKey } from "@/lib/i18n/messages";

// The choice lasts for this browser tab only (sessionStorage): a new visit always starts in English.
const STORAGE_KEY = "ddvs-language";

type LanguageContextValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, values?: Record<string, string | number>) => string;
};

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  t: (key, values) => translate("en", key, values),
});

function isLang(value: unknown): value is Lang {
  return LANGUAGES.some((language) => language.code === value);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  // The server always renders English; a tab that switched earlier switches back right after the page loads.
  const [chosen, setLangState] = useState<Lang>("en");
  const lang = isTranslatedPage(usePathname() ?? "") ? chosen : "en";

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (isLang(saved)) setLangState(saved);
    } catch {
      // Storage can be blocked (private mode, strict settings): stay in English.
    }
  }, []);

  useEffect(() => {
    const language = LANGUAGES.find((item) => item.code === lang);
    document.documentElement.lang = language?.htmlLang ?? "en";
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      window.sessionStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Not saved, but the page still switches.
    }
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({ lang, setLang, t: (key, values) => translate(lang, key, values) }),
    [lang, setLang],
  );
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

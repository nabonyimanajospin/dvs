"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import InstitutionLogo from "@/components/InstitutionLogo";
import { CardSkeleton } from "@/components/Skeleton";
import { apiFetch } from "@/lib/api";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { MessageKey } from "@/lib/i18n/messages";

type Institution = {
  name: string;
  code: string;
  website: string | null;
  logo_url: string | null;
  holder_label: string;
};

type ApiEnvelope<T> = { success: boolean; data: T };

export default function InstitutionsDirectoryPage() {
  const { t } = useLanguage();
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<MessageKey | null>(null);
  const [search, setSearch] = useState("");

  const loadInstitutions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ApiEnvelope<Institution[]>>("/verification/public/institutions");
      if (res.success) {
        setInstitutions(res.data);
      } else {
        setError("inst.loadFailed");
      }
    } catch {
      setError("inst.noServer");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInstitutions();
  }, [loadInstitutions]);

  const filtered = search.trim()
    ? institutions.filter(
        (i) =>
          i.name.toLowerCase().includes(search.toLowerCase()) ||
          i.code.toLowerCase().includes(search.toLowerCase())
      )
    : institutions;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="mb-2">
          <Link href="/" className="tap inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors">
            {t("inst.back")}
          </Link>
        </div>

        <div className="text-center">
          <h1 className="text-3xl font-extrabold text-brand-900">{t("inst.title")}</h1>
          <p className="mt-2 text-slate-500 max-w-xl mx-auto text-sm leading-relaxed">
            {t("inst.intro")}
          </p>
        </div>

        <div className="relative">
          <input
            type="text"
            className="input w-full"
            placeholder={t("inst.search")}
            aria-label={t("inst.search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" role="status" aria-label={t("inst.loading")}>
            {[...Array(4)].map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        )}

        {error && !loading && (
          <div className="card text-center py-8 space-y-3 border-amber-200 bg-amber-50/50">
            <p className="text-sm font-semibold text-amber-900">{t(error)}</p>
            <button
              onClick={() => void loadInstitutions()}
              className="btn btn-outline text-xs text-amber-800 border-amber-300 hover:bg-amber-100"
            >
              {t("inst.retry")}
            </button>
          </div>
        )}

        {!loading && !error && filtered.length === 0 && (
          <div className="card text-center text-slate-500 py-12 space-y-4">
            <p className="text-sm">
              {search.trim()
                ? t("inst.noMatch", { search })
                : t("inst.none")}
            </p>
            <div>
              <Link href="/register" className="btn btn-primary text-xs">
                {t("inst.register")}
              </Link>
            </div>
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <>
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span>{filtered.length === 1 ? t("inst.countOne") : t("inst.countMany", { count: filtered.length })}</span>
              <span>{t("inst.registryActive")}</span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {filtered.map((inst) => (
                <div
                  key={inst.code}
                  className="group flex min-w-0 items-center gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4 shadow-sm transition-all duration-200 hover:border-brand-400 hover:shadow-md hover:-translate-y-0.5"
                >
                  <InstitutionLogo
                    logoUrl={inst.logo_url}
                    name={inst.name}
                    code={inst.code}
                    variant="card"
                    size="md"
                    className="transition-all duration-200 group-hover:border-brand-200 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    {inst.website ? (
                      <a
                        href={inst.website}
                        target="_blank"
                        rel="noreferrer"
                        className="tap block break-words text-sm font-bold text-brand-700 hover:underline"
                      >
                        {inst.name}
                      </a>
                    ) : (
                      <p className="break-words text-sm font-bold text-slate-900">{inst.name}</p>
                    )}
                    <p className="font-mono text-xs text-slate-400 mt-0.5">{inst.code}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <span className="inline-block rounded-full bg-green-50 border border-green-200 px-2 py-0.5 text-[11px] font-semibold text-green-700">
                        {t("inst.approvedIssuer")}
                      </span>
                      <span className="inline-block rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">
                        {inst.holder_label || t("inst.studentDefault")}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="text-center pt-6 border-t border-slate-200">
          <p className="text-xs text-slate-500 mb-3">{t("inst.joinQuestion")}</p>
          <Link href="/register" className="btn btn-primary text-xs">
            {t("inst.apply")}
          </Link>
        </div>
      </div>
    </div>
  );
}


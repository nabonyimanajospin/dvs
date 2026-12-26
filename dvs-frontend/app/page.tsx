"use client";

import VerifyDemo from "@/components/home/VerifyDemo";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import InstitutionLogo from "@/components/InstitutionLogo";
import BrandLogo from "@/components/BrandLogo";
import { getCachedUser, getDefaultRouteForRole, resolveCurrentUser } from "@/lib/services/auth";
import { apiFetch } from "@/lib/api";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { MessageKey } from "@/lib/i18n/messages";

function useCounter(target: number, duration = 1600, start = false) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!start) return;
    let startTime: number | null = null;
    const step = (timestamp: number) => {
      if (!startTime) startTime = timestamp;
      const progress = Math.min((timestamp - startTime) / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3);
      setValue(Math.floor(ease * target));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [target, duration, start]);
  return value;
}

function useInView(threshold = 0.25) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setInView(true);
      },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return { ref, inView };
}

type LiveInstitution = {
  name: string;
  code: string;
  website: string | null;
  logo_url: string | null;
  holder_label: string;
};

const ASSURANCES = [
  { title: "home.assurance1.title", desc: "home.assurance1.desc" },
  { title: "home.assurance2.title", desc: "home.assurance2.desc" },
  { title: "home.assurance3.title", desc: "home.assurance3.desc" },
] as const satisfies ReadonlyArray<{ title: MessageKey; desc: MessageKey }>;

const STEPS = [
  { n: "01", title: "home.step1.title", desc: "home.step1.desc" },
  { n: "02", title: "home.step2.title", desc: "home.step2.desc" },
  { n: "03", title: "home.step3.title", desc: "home.step3.desc" },
] as const satisfies ReadonlyArray<{ n: string; title: MessageKey; desc: MessageKey }>;

const COVERAGE = [
  "home.coverage.degrees",
  "home.coverage.transcripts",
  "home.coverage.licences",
  "home.coverage.training",
  "home.coverage.membership",
  "home.coverage.clearances",
  "home.coverage.courses",
  "home.coverage.conferences",
] as const satisfies ReadonlyArray<MessageKey>;

let _statsCache: {
  data: { stats: { institutions: number; documents: number; verifications: number }; institutions: LiveInstitution[] } | null;
  ts: number;
} = { data: null, ts: 0 };

export default function HomePage() {
  const { t } = useLanguage();
  const [dashboardHref, setDashboardHref] = useState("/login");
  const [authChecked, setAuthChecked] = useState(false);
  const statsSection = useInView(0.3);
  const [stats, setStats] = useState({ institutions: 0, documents: 0, verifications: 0 });
  const [liveInstitutions, setLiveInstitutions] = useState<LiveInstitution[]>([]);

  const docsCount = useCounter(stats.documents, 1600, statsSection.inView);
  const instCount = useCounter(stats.institutions, 1600, statsSection.inView);
  const verCount = useCounter(stats.verifications, 1600, statsSection.inView);

  useEffect(() => {
    const cached = getCachedUser();
    if (cached) {
      setDashboardHref(getDefaultRouteForRole(cached.role));
      setAuthChecked(true);
    }

    void resolveCurrentUser()
      .then((user) => {
        if (user) setDashboardHref(getDefaultRouteForRole(user.role));
      })
      .finally(() => setAuthChecked(true));

    const loadPublicData = () => {
      if (_statsCache.data && Date.now() - _statsCache.ts < 60_000) {
        setStats(_statsCache.data.stats);
        setLiveInstitutions(_statsCache.data.institutions);
        return;
      }
      void Promise.all([
        apiFetch<{ success: boolean; data: { institutions: number; documents: number; verifications: number } }>(
          "/verification/public/stats"
        ).catch(() => null),
        apiFetch<{ success: boolean; data: LiveInstitution[] }>("/verification/public/institutions").catch(
          () => null
        ),
      ]).then(([statsRes, institutionsRes]) => {
        const statsData = statsRes?.success ? statsRes.data : { institutions: 0, documents: 0, verifications: 0 };
        const instData = institutionsRes?.success ? institutionsRes.data : [];
        if (statsRes?.success) setStats(statsData);
        if (institutionsRes?.success) setLiveInstitutions(instData);
        if (statsRes?.success || institutionsRes?.success) {
          _statsCache = { data: { stats: statsData, institutions: instData }, ts: Date.now() };
        }
      });
    };

    if (typeof window !== "undefined" && "requestIdleCallback" in window) {
      window.requestIdleCallback(loadPublicData, { timeout: 2000 });
    } else {
      setTimeout(loadPublicData, 50);
    }
  }, []);

  const loginLabel =
    !authChecked || dashboardHref === "/login" ? t("home.signIn") : t("home.goDashboard");

  return (
    <div className="overflow-x-hidden bg-[var(--ddvs-paper)]">
      {/* ── HERO ─────────────────────────────────────────────────────────── */}
      <section className="landing-hero relative flex w-full flex-col overflow-hidden bg-[var(--ddvs-ink)] text-white">
        {/* Full-bleed institutional atmosphere — document grid / registry feel */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(11,109,183,0.28),transparent_55%),radial-gradient(ellipse_at_90%_80%,rgba(8,47,77,0.55),transparent_50%)]" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-gradient-to-l from-black/25 to-transparent" />

        <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center gap-10 px-4 py-16 sm:px-8 sm:py-20 lg:flex-row lg:items-center lg:justify-between lg:px-10">
          <div className="max-w-3xl">
            <div className="animate-ddvs-fade flex items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/ddvs-icon.svg"
                alt=""
                aria-hidden
                fetchPriority="high"
                loading="eager"
                className="h-14 w-14 sm:h-16 sm:w-16 object-contain drop-shadow-sm"
              />
              <div>
                <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200/90">
                  {t("home.platform")}
                </p>
                <p className="mt-1 text-[0.7rem] uppercase tracking-[0.08em] text-white/45">
                  {t("home.systemName")}
                </p>
              </div>
            </div>
            <div className="animate-ddvs-rule mt-6 h-px w-24 bg-brand-400" />

            <h1 className="animate-ddvs-rise font-display mt-8 text-5xl font-semibold leading-[1.05] text-white sm:text-6xl lg:text-7xl">
              DDVS
            </h1>

            <p className="animate-ddvs-rise mt-5 max-w-xl text-xl font-medium text-white/90 sm:text-2xl [animation-delay:80ms]">
              {t("home.tagline")}
            </p>

            <p className="animate-ddvs-rise mt-5 max-w-xl text-base leading-relaxed text-white/65 [animation-delay:140ms]">
              {t("home.intro")}
            </p>

            <div className="animate-ddvs-rise mt-10 flex flex-wrap gap-3 [animation-delay:220ms]">
              <Link
                href="/verify"
                className="inline-flex items-center rounded-md bg-white px-7 py-3.5 text-sm font-semibold tracking-wide text-[var(--ddvs-ink)] shadow-lg transition-all hover:bg-brand-50 hover:scale-[1.02] active:scale-[0.98]"
              >
                {t("home.verifyCta")}
              </Link>
              <Link
                href={dashboardHref}
                className="inline-flex items-center rounded-md border border-white/35 px-7 py-3.5 text-sm font-semibold tracking-wide text-white transition-all hover:border-white hover:bg-white/10 hover:scale-[1.02] active:scale-[0.98]"
              >
                {loginLabel}
              </Link>
            </div>
          </div>
          <div className="hidden shrink-0 lg:block">
            <VerifyDemo />
          </div>
        </div>
      </section>

      {/* ── TRUST PILLARS ────────────────────────────────────────────────── */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-0 px-6 sm:grid-cols-3 sm:px-8 lg:px-10">
          {ASSURANCES.map((item, i) => (
            <div
              key={item.title}
              className={`py-10 sm:py-12 ${i < ASSURANCES.length - 1 ? "sm:border-r sm:border-slate-200 sm:pr-8" : ""} ${i > 0 ? "sm:pl-8 border-t border-slate-200 sm:border-t-0" : ""}`}
            >
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
                {String(i + 1).padStart(2, "0")}
              </p>
              <h2 className="font-display mt-3 text-xl font-semibold text-[var(--ddvs-ink)]">
                {t(item.title)}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{t(item.desc)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── HOW IT WORKS ─────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 py-20 sm:px-8 lg:px-10">
          <div className="max-w-2xl">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              {t("home.process")}
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)] sm:text-4xl">
              {t("home.howTitle")}
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              {t("home.howIntro")}{" "}
              <Link href="/trust" className="font-semibold text-brand-800 underline-offset-4 hover:underline">
                {t("home.readTrust")}
              </Link>
            </p>
          </div>

        <ol className="mt-14 grid grid-cols-1 gap-10 sm:grid-cols-3 sm:gap-8">
          {STEPS.map((step) => (
            <li key={step.n} className="relative">
              <span className="font-display text-4xl font-semibold text-brand-700/25">{step.n}</span>
              <h3 className="font-display mt-3 text-lg font-semibold text-[var(--ddvs-ink)]">
                {t(step.title)}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{t(step.desc)}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ── COVERAGE + STATS ─────────────────────────────────────────────── */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-6 py-20 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:px-10">
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              {t("home.scope")}
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
              {t("home.coverageTitle")}
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              {t("home.coverageIntro")}
            </p>
            <ul className="mt-8 columns-1 gap-x-10 sm:columns-2">
              {COVERAGE.map((label) => (
                <li
                  key={label}
                  className="flex items-baseline gap-3 border-b border-slate-100 py-2.5 text-sm text-slate-800"
                >
                  <span className="h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                  {t(label)}
                </li>
              ))}
            </ul>
          </div>

          <div ref={statsSection.ref} className="flex flex-col justify-center rounded-lg border border-slate-200 bg-[var(--ddvs-paper)] p-8 sm:p-10 shadow-sm">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              {t("home.activity")}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {t("home.activityIntro")}
            </p>
            <dl className="mt-10 space-y-6">
              <div className="flex items-end justify-between border-b border-slate-200 pb-5">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t("home.docsIssued")}
                </dt>
                <dd className="font-display text-4xl font-semibold text-[var(--ddvs-ink)] tabular-nums">
                  {docsCount.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-end justify-between border-b border-slate-200 pb-5">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t("home.approvedInstitutions")}
                </dt>
                <dd className="font-display text-4xl font-semibold text-[var(--ddvs-ink)] tabular-nums">
                  {instCount.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-end justify-between">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t("home.verificationsDone")}
                </dt>
                <dd className="font-display text-4xl font-semibold text-[var(--ddvs-ink)] tabular-nums">
                  {verCount.toLocaleString()}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* ── WHO USES IT ──────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 py-20 sm:px-8 lg:px-10">
        <div className="max-w-2xl">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
            {t("home.stakeholders")}
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
            {t("home.builtFor")}
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-px bg-slate-200 sm:grid-cols-3">
          <div className="bg-[var(--ddvs-paper)] p-8">
            <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
              {t("home.issuers.title")}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {t("home.issuers.desc")}
            </p>
            <Link
              href="/register"
              className="tap mt-6 inline-flex text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
            >
              {t("home.issuers.link")}
            </Link>
          </div>
          <div className="bg-[var(--ddvs-paper)] p-8">
            <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
              {t("home.employers.title")}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {t("home.employers.desc")}
            </p>
            <Link
              href="/verify"
              className="tap mt-6 inline-flex text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
            >
              {t("home.employers.link")}
            </Link>
          </div>
          <div className="bg-[var(--ddvs-paper)] p-8">
            <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
              {t("home.holders.title")}
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {t("home.holders.desc")}
            </p>
            <Link
              href="/verify"
              className="tap mt-6 inline-flex text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
            >
              {t("home.holders.link")}
            </Link>
          </div>
        </div>
      </section>

      {/* ── APPROVED INSTITUTIONS (Rotating Marquee Ticker) ──────────────── */}
      {liveInstitutions.length > 0 && (
        <section className="border-t border-slate-200 bg-slate-50/50 py-10 sm:py-12 overflow-hidden">
          <div className="mx-auto max-w-6xl px-6 sm:px-8 lg:px-10">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
                  {t("home.registry")}
                </p>
                <h2 className="font-display mt-1 text-2xl font-semibold text-[var(--ddvs-ink)] sm:text-3xl">
                  {t("home.approvedInstitutions")}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {t("home.approvedOnly")}
                </p>
              </div>
              <Link
                href="/institutions"
                className="tap inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 transition-colors shrink-0"
              >
                {t("home.viewAll")}
              </Link>
            </div>
          </div>

          {/* Rotating Marquee Strip */}
          <div className="relative mt-6 py-2 overflow-hidden">
            {/* Left & Right gradient fade hints */}
            <div className="pointer-events-none absolute left-0 top-0 bottom-0 z-10 w-16 bg-gradient-to-r from-slate-50 to-transparent" />
            <div className="pointer-events-none absolute right-0 top-0 bottom-0 z-10 w-16 bg-gradient-to-l from-slate-50 to-transparent" />

            <div className="animate-marquee-slow flex gap-4">
              {/* Two copies is the minimum for a seamless infinite loop */}
              {[...liveInstitutions, ...liveInstitutions].map((inst, idx) => (
                <div
                  key={`${inst.code}-${idx}`}
                  className="flex min-w-[260px] max-w-[300px] shrink-0 items-center gap-3 rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm transition-all hover:border-brand-300 hover:shadow-md"
                >
                  <InstitutionLogo
                    logoUrl={inst.logo_url}
                    name={inst.name}
                    code={inst.code}
                    variant="card"
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    {inst.website ? (
                      <a
                        href={inst.website}
                        target="_blank"
                        rel="noreferrer"
                        className="block truncate text-xs font-bold text-slate-900 hover:text-brand-700 transition-colors"
                        title={inst.name}
                      >
                        {inst.name}
                      </a>
                    ) : (
                      <p className="truncate text-xs font-bold text-slate-900" title={inst.name}>{inst.name}</p>
                    )}
                    <div className="mt-1 flex items-center justify-between gap-1">
                      <span className="font-mono text-[11px] text-slate-400">{inst.code}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                        {inst.holder_label}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── INSTITUTION CTA ──────────────────────────────────────────────── */}
      <section className="bg-[var(--ddvs-ink)] text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-16 sm:flex-row sm:items-end sm:justify-between sm:px-8 lg:px-10">
          <div className="max-w-xl">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-200">
              {t("home.forIssuers")}
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold sm:text-4xl">
              {t("home.registerTitle")}
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/65">
              {t("home.registerDesc")}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/register"
              className="inline-flex items-center rounded-md bg-white px-7 py-3.5 text-sm font-semibold tracking-wide text-[var(--ddvs-ink)] shadow-lg transition-all hover:bg-brand-50 hover:scale-[1.02] active:scale-[0.98]"
            >
              {t("home.beginApplication")}
            </Link>
            <Link
              href="/verify"
              className="inline-flex items-center rounded-md border border-white/35 px-7 py-3.5 text-sm font-semibold tracking-wide text-white transition-all hover:border-white hover:bg-white/10 hover:scale-[1.02] active:scale-[0.98]"
            >
              {t("home.tryVerification")}
            </Link>
          </div>
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────────────────── */}
      <footer className="border-t border-slate-800 bg-[var(--ddvs-ink)] px-6 py-14 text-white sm:px-8">
        <div className="mx-auto max-w-6xl">
          <div className="grid grid-cols-1 gap-10 sm:grid-cols-3">
            <div>
              <BrandLogo href="/" variant="onDark" />
              <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/55">
                {t("home.footerDesc")}
              </p>
            </div>
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-white/40">
                {t("home.footerPlatform")}
              </p>
              <div className="mt-4 space-y-2.5">
                <Link href="/verify" className="block text-sm text-white/70 hover:text-white">
                  {t("home.verifyCta")}
                </Link>
                <Link href="/institutions" className="block text-sm text-white/70 hover:text-white">
                  {t("home.approvedInstitutions")}
                </Link>
                <Link href="/trust" className="block text-sm text-white/70 hover:text-white">
                  {t("home.trustSecurity")}
                </Link>
                <Link href="/register" className="block text-sm text-white/70 hover:text-white">
                  {t("home.institutionApplication")}
                </Link>
                <Link href="/login" className="block text-sm text-white/70 hover:text-white">
                  {t("home.signIn")}
                </Link>
                <Link href="/privacy" className="block text-sm text-white/70 hover:text-white">
                  {t("legal.privacy")}
                </Link>
                <Link href="/terms" className="block text-sm text-white/70 hover:text-white">
                  {t("legal.terms")}
                </Link>
              </div>
            </div>
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-white/40">
                {t("home.contact")}
              </p>
              <div className="mt-4 space-y-2.5 text-sm text-white/70">
                <p>{process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@ddvs.rw"}</p>
                <p>Kigali, Rwanda</p>
              </div>
            </div>
          </div>
          <div className="mt-12 border-t border-white/10 pt-6 text-xs text-white/40">
            {t("home.copyright", { year: new Date().getFullYear() })}
          </div>
        </div>
      </footer>
    </div>
  );
}

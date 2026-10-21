"use client";

import VerifyDemo from "@/components/home/VerifyDemo";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import InstitutionLogo from "@/components/InstitutionLogo";
import BrandLogo from "@/components/BrandLogo";
import { getCachedUser, getDefaultRouteForRole, resolveCurrentUser } from "@/lib/services/auth";
import { apiFetch } from "@/lib/api";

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
  {
    title: "Cryptographic seal",
    desc: "Each issued document carries a unique identifier and a digital signature. Alteration breaks verification.",
  },
  {
    title: "Approved issuers only",
    desc: "Institutions are reviewed before they may issue. Public verification always shows the authorised source.",
  },
  {
    title: "Independent checks",
    desc: "Employers and agencies verify without contacting the issuer. Results return in seconds, with clear status.",
  },
];

const STEPS = [
  {
    n: "01",
    title: "Authorised institution joins",
    desc: "An organisation applies, is reviewed, and is approved to issue documents on the platform.",
  },
  {
    n: "02",
    title: "Document is registered",
    desc: "The issuer records the credential. DDVS assigns an identity, QR mark, and tamper-evident seal.",
  },
  {
    n: "03",
    title: "Anyone confirms authenticity",
    desc: "Scan the QR code or enter the document ID. Receive a definitive verification result.",
  },
];

const COVERAGE = [
  "Degrees & diplomas",
  "Academic transcripts",
  "Professional licences",
  "Training certificates",
  "Membership credentials",
  "Background clearances",
  "Course completions",
  "Conference attendance",
];

let _statsCache: {
  data: { stats: { institutions: number; documents: number; verifications: number }; institutions: LiveInstitution[] } | null;
  ts: number;
} = { data: null, ts: 0 };

export default function HomePage() {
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
    !authChecked || dashboardHref === "/login" ? "Institution sign-in" : "Go to dashboard";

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
                  Digital Trust Platform
                </p>
                <p className="mt-1 text-[0.7rem] uppercase tracking-[0.08em] text-white/45">
                  Digital Document Verification System
                </p>
              </div>
            </div>
            <div className="animate-ddvs-rule mt-6 h-px w-24 bg-brand-400" />

            <h1 className="animate-ddvs-rise font-display mt-8 text-5xl font-semibold leading-[1.05] text-white sm:text-6xl lg:text-7xl">
              DDVS
            </h1>

            <p className="animate-ddvs-rise mt-5 max-w-xl text-xl font-medium text-white/90 sm:text-2xl [animation-delay:80ms]">
              Official credentials. Independently verifiable.
            </p>

            <p className="animate-ddvs-rise mt-5 max-w-xl text-base leading-relaxed text-white/65 [animation-delay:140ms]">
              A national platform for issuing and verifying degrees, licences, and
              certificates — so institutions, employers, and agencies can rely on a
              single source of truth.
            </p>

            <div className="animate-ddvs-rise mt-10 flex flex-wrap gap-3 [animation-delay:220ms]">
              <Link
                href="/verify"
                className="inline-flex items-center rounded-md bg-white px-7 py-3.5 text-sm font-semibold tracking-wide text-[var(--ddvs-ink)] shadow-lg transition-all hover:bg-brand-50 hover:scale-[1.02] active:scale-[0.98]"
              >
                Verify a document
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
                {item.title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── HOW IT WORKS ─────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 py-20 sm:px-8 lg:px-10">
          <div className="max-w-2xl">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              Process
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)] sm:text-4xl">
              How verification works
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              Designed for registries and regulated issuers — not marketing claims.
              Every step is auditable.{" "}
              <Link href="/trust" className="font-semibold text-brand-800 underline-offset-4 hover:underline">
                Read Trust &amp; security
              </Link>
            </p>
          </div>

        <ol className="mt-14 grid grid-cols-1 gap-10 sm:grid-cols-3 sm:gap-8">
          {STEPS.map((step) => (
            <li key={step.n} className="relative">
              <span className="font-display text-4xl font-semibold text-brand-700/25">{step.n}</span>
              <h3 className="font-display mt-3 text-lg font-semibold text-[var(--ddvs-ink)]">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.desc}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ── COVERAGE + STATS ─────────────────────────────────────────────── */}
      <section className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid grid-cols-1 max-w-6xl gap-12 px-6 py-20 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:px-10">
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              Scope
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
              Documents the platform covers
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              One verification standard across academic, professional, and official
              credentials.
            </p>
            <ul className="mt-8 columns-1 gap-x-10 sm:columns-2">
              {COVERAGE.map((label) => (
                <li
                  key={label}
                  className="flex items-baseline gap-3 border-b border-slate-100 py-2.5 text-sm text-slate-800"
                >
                  <span className="h-px w-4 shrink-0 bg-brand-600" aria-hidden />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <div ref={statsSection.ref} className="flex flex-col justify-center rounded-lg border border-slate-200 bg-[var(--ddvs-paper)] p-8 sm:p-10 shadow-sm">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-brand-700">
              Platform activity
            </p>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Live figures from the registry. Verification does not require an account.
            </p>
            <dl className="mt-10 space-y-6">
              <div className="flex items-end justify-between border-b border-slate-200 pb-5">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Documents issued
                </dt>
                <dd className="font-display text-4xl font-semibold text-[var(--ddvs-ink)] tabular-nums">
                  {docsCount.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-end justify-between border-b border-slate-200 pb-5">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Approved institutions
                </dt>
                <dd className="font-display text-4xl font-semibold text-[var(--ddvs-ink)] tabular-nums">
                  {instCount.toLocaleString()}
                </dd>
              </div>
              <div className="flex items-end justify-between">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Verifications completed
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
            Stakeholders
          </p>
          <h2 className="font-display mt-3 text-3xl font-semibold text-[var(--ddvs-ink)]">
            Built for institutions, employers, and holders
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-px bg-slate-200 sm:grid-cols-3">
          <div className="bg-[var(--ddvs-paper)] p-8">
            <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
              Issuing institutions
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Universities, professional bodies, and government offices register
              credentials once. Holders and third parties verify thereafter without
              repeated paperwork.
            </p>
            <Link
              href="/register"
              className="tap mt-6 inline-flex text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
            >
              Apply to join the registry
            </Link>
          </div>
          <div className="bg-[var(--ddvs-paper)] p-8">
            <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
              Employers & agencies
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Confirm authenticity from a QR code or document ID. Results include
              status and issuer identity — without phone calls or email chains.
            </p>
            <Link
              href="/verify"
              className="tap mt-6 inline-flex text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
            >
              Open public verification
            </Link>
          </div>
          <div className="bg-[var(--ddvs-paper)] p-8">
            <h3 className="font-display text-lg font-semibold text-[var(--ddvs-ink)]">
              Document holders
            </h3>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              Share a verifiable credential with employers and authorities. The
              document&apos;s digital identity remains under institutional control.
            </p>
            <Link
              href="/verify"
              className="tap mt-6 inline-flex text-sm font-semibold text-brand-800 underline-offset-4 hover:underline"
            >
              Check a document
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
                  Registry
                </p>
                <h2 className="font-display mt-1 text-2xl font-semibold text-[var(--ddvs-ink)] sm:text-3xl">
                  Approved institutions
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Only reviewed and verified organisations may issue credentials on DDVS.
                </p>
              </div>
              <Link
                href="/institutions"
                className="tap inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-900 transition-colors shrink-0"
              >
                View all approved institutions ↗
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
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-semibold text-slate-600 uppercase tracking-wide">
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
              For issuers
            </p>
            <h2 className="font-display mt-3 text-3xl font-semibold sm:text-4xl">
              Register your institution
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-white/65">
              Applications are reviewed before issuance rights are granted. Once
              approved, your organisation can issue tamper-evident documents under
              its own authority.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/register"
              className="inline-flex items-center rounded-md bg-white px-7 py-3.5 text-sm font-semibold tracking-wide text-[var(--ddvs-ink)] shadow-lg transition-all hover:bg-brand-50 hover:scale-[1.02] active:scale-[0.98]"
            >
              Begin application
            </Link>
            <Link
              href="/verify"
              className="inline-flex items-center rounded-md border border-white/35 px-7 py-3.5 text-sm font-semibold tracking-wide text-white transition-all hover:border-white hover:bg-white/10 hover:scale-[1.02] active:scale-[0.98]"
            >
              Try verification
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
                Digital Document Verification System — official credential issuance
                and public verification for Rwanda.
              </p>
            </div>
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-white/40">
                Platform
              </p>
              <div className="mt-4 space-y-2.5">
                <Link href="/verify" className="block text-sm text-white/70 hover:text-white">
                  Verify a document
                </Link>
                <Link href="/institutions" className="block text-sm text-white/70 hover:text-white">
                  Approved institutions
                </Link>
                <Link href="/trust" className="block text-sm text-white/70 hover:text-white">
                  Trust &amp; security
                </Link>
                <Link href="/register" className="block text-sm text-white/70 hover:text-white">
                  Institution application
                </Link>
                <Link href="/login" className="block text-sm text-white/70 hover:text-white">
                  Institution sign-in
                </Link>
              </div>
            </div>
            <div>
              <p className="text-[0.7rem] font-semibold uppercase tracking-[0.08em] text-white/40">
                Contact
              </p>
              <div className="mt-4 space-y-2.5 text-sm text-white/70">
                <p>{process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@ddvs.rw"}</p>
                <p>Kigali, Rwanda</p>
              </div>
            </div>
          </div>
          <div className="mt-12 border-t border-white/10 pt-6 text-xs text-white/40">
            © {new Date().getFullYear()} Digital Document Verification System · Republic of Rwanda
          </div>
        </div>
      </footer>
    </div>
  );
}

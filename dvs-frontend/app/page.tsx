"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
// auth: use resolveCurrentUser() for cookie-based sessions
import { getDefaultRouteForRole, resolveCurrentUser } from "@/lib/services/auth";
import { apiFetch } from "@/lib/api";

// ─── animated counter hook ────────────────────────────────────────────────────
function useCounter(target: number, duration = 1800, start = false) {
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

// ─── intersection observer hook ───────────────────────────────────────────────
function useInView(threshold = 0.2) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) setInView(true); },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return { ref, inView };
}

// ─── stat card ────────────────────────────────────────────────────────────────
function StatCard({ value, suffix = "", label, inView }: {
  value: number; suffix?: string; label: string; inView: boolean;
}) {
  const count = useCounter(value, 1800, inView);
  return (
    <div className="text-center">
      <p className="text-4xl font-bold text-white">
        {count.toLocaleString()}{suffix}
      </p>
      <p className="mt-1 text-sm text-white/70">{label}</p>
    </div>
  );
}

// ─── trusted institutions ─────────────────────────────────────────────────────
type LiveInstitution = {
  name: string;
  code: string;
  website: string | null;
  logo_url: string | null;
  holder_label: string;
};

// ─── who is it for ────────────────────────────────────────────────────────────
const AUDIENCES = [
  {
    title: "Institutions",
    desc: "Universities, training centers, professional bodies, government offices — register once and issue trusted documents forever.",
    cta: "Join DDVS",
    href: "/register",
  },
  {
    title: "Employers & Verifiers",
    desc: "Scan a QR code or enter an ID. Get an instant, tamper-proof result with full evidence — no calls, no emails, no waiting.",
    cta: "Verify Now",
    href: "/verify",
  },
  {
    title: "Document Holders",
    desc: "Your degree, certificate, or license is protected by a digital identity. Share the QR code with anyone, anywhere, anytime.",
    cta: "Verify a Document",
    href: "/verify",
  },
];

// ─── what dvs covers ──────────────────────────────────────────────────────────
const COVERAGE = [
  { label: "Degrees & Diplomas" },
  { label: "Training Certificates" },
  { label: "Conference Attendance" },
  { label: "Professional Licenses" },
  { label: "Membership Cards" },
  { label: "Background Clearances" },
  { label: "Course Completions" },
  { label: "Academic Transcripts" },
];

// ─── how it works steps ───────────────────────────────────────────────────────
const STEPS = [
  {
    n: "01",
    title: "Institution Joins",
    desc: "Any approved organization registers on DDVS — university, training center, government office, or professional body.",
  },
  {
    n: "02",
    title: "Document is Issued",
    desc: "The registrar adds the document. DDVS instantly generates a unique ID, QR code, and secure digital seal.",
  },
  {
    n: "03",
    title: "Anyone Verifies",
    desc: "Scan the QR or enter the ID. Get a full, trusted result in under 3 seconds. No account. No friction.",
  },
];

// ─── page ─────────────────────────────────────────────────────────────────────
export default function HomePage() {
  const [dashboardHref, setDashboardHref] = useState("/login");
  const [authChecked, setAuthChecked] = useState(false);
  const statsSection = useInView(0.3);
  const [stats, setStats] = useState({ institutions: 0, documents: 0, verifications: 0 });
  const [liveInstitutions, setLiveInstitutions] = useState<LiveInstitution[]>([]);

  useEffect(() => {
    async function init() {
      try {
        const [user, statsRes, institutionsRes] = await Promise.all([
          resolveCurrentUser().catch(() => null),
          apiFetch<{ success: boolean; data: { institutions: number; documents: number; verifications: number } }>("/verification/public/stats").catch(() => null),
          apiFetch<{ success: boolean; data: LiveInstitution[] }>("/verification/public/institutions").catch(() => null),
        ]);
        if (user) setDashboardHref(getDefaultRouteForRole(user.role));
        if (statsRes?.success) setStats(statsRes.data);
        if (institutionsRes?.success) setLiveInstitutions(institutionsRes.data);
      } finally {
        setAuthChecked(true);
      }
    }
    void init();
  }, []);

  // Hero CTA label — before auth check just show generic labels
  const loginLabel = !authChecked ? "Institution Login" : (dashboardHref === "/login" ? "Institution Login" : "Go to Dashboard");

  return (
    <div className="overflow-x-hidden">

      {/* ── HERO ─────────────────────────────────────────────────────────── */}
      <section className="relative bg-gradient-to-br from-slate-900 via-brand-900 to-slate-900 px-6 py-28 text-white overflow-hidden">
        {/* background glow blobs */}
        <div className="pointer-events-none absolute -top-32 -left-32 h-[500px] w-[500px] rounded-full bg-brand-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -right-32 h-[400px] w-[400px] rounded-full bg-brand-700/30 blur-3xl" />

        <div className="relative mx-auto max-w-3xl text-center">
          <span className="inline-flex animate-pulse rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-widest text-white/90 mb-6">
            Rwanda's National Credential Platform
          </span>

          <h1 className="text-4xl font-extrabold leading-tight sm:text-6xl">
            Every Document.<br />
            <span className="text-brand-100">Instantly Trusted.</span>
          </h1>

          <p className="mt-6 text-lg text-white/75 max-w-xl mx-auto leading-relaxed">
            Degrees, licenses, memberships, clearances — DDVS gives every document
            a secure digital identity that anyone can verify in seconds.
            No fakes. No doubt. No calls.
          </p>

          <div className="mt-10 flex flex-wrap justify-center gap-4">
            <Link
              href="/verify"
              className="group inline-flex items-center gap-2 rounded-2xl bg-white px-8 py-3.5 text-base font-bold text-brand-700 shadow-lg transition-all duration-200 hover:bg-brand-50 hover:scale-105 hover:shadow-xl active:scale-100"
            >
              <span>Verify a Document</span>
              <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
            </Link>
            <Link
              href={dashboardHref}
              className="inline-flex items-center gap-2 rounded-2xl border-2 border-white/50 px-8 py-3.5 text-base font-bold text-white transition-all duration-200 hover:bg-white/10 hover:border-white hover:scale-105 active:scale-100"
            >
              {loginLabel}
            </Link>
          </div>
        </div>
      </section>

      {/* ── STATS ────────────────────────────────────────────────────────── */}
      <section className="bg-brand-700 py-14 px-6">
        <div ref={statsSection.ref} className="mx-auto max-w-4xl grid grid-cols-2 gap-8 sm:grid-cols-4">
          <StatCard value={stats.documents} suffix="+" label="Documents Issued" inView={statsSection.inView} />
          <StatCard value={stats.institutions} suffix="+" label="Trusted Institutions" inView={statsSection.inView} />
          <StatCard value={stats.verifications} suffix="+" label="Verifications Done" inView={statsSection.inView} />
          <StatCard value={100} suffix="%" label="Tamper-Proof" inView={statsSection.inView} />
        </div>
      </section>

      {/* ── WHAT DVS COVERS ──────────────────────────────────────────────── */}
      <section className="container-page">
        <div className="text-center mb-10">
          <h2 className="text-2xl font-bold text-brand-900">Not Just Certificates</h2>
          <p className="mt-2 text-slate-500">Every type of official document. One platform.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {COVERAGE.map((item) => (
            <div
              key={item.label}
              className="group flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all duration-200 hover:border-brand-500 hover:shadow-md hover:-translate-y-0.5 cursor-default"
            >
              <span className="flex h-2 w-2 rounded-full bg-brand-500 shrink-0" />
              <span className="text-sm font-medium text-slate-700">{item.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ── WHO IS IT FOR ─────────────────────────────────────────────────── */}
      <section className="bg-slate-50 py-16 px-6">
        <div className="mx-auto max-w-5xl">
          <div className="text-center mb-10">
            <h2 className="text-2xl font-bold text-brand-900">Built for Everyone</h2>
            <p className="mt-2 text-slate-500">One platform. Three types of people. All benefit.</p>
          </div>
          <div className="grid gap-6 sm:grid-cols-3">
            {AUDIENCES.map((a) => (
              <div
                key={a.title}
                className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-brand-300"
              >
                {/* hover accent bar */}
                <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 to-brand-700 scale-x-0 transition-transform duration-300 group-hover:scale-x-100 origin-left rounded-t-2xl" />
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-700 font-bold text-lg transition-all duration-300 group-hover:bg-brand-700 group-hover:text-white">
                  {a.title.slice(0, 1)}
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">{a.title}</h3>
                <p className="mt-2 text-sm text-slate-500 leading-relaxed">{a.desc}</p>
                <Link
                  href={a.href}
                  className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 transition-all duration-200 hover:gap-2"
                >
                  {a.cta} <span>→</span>
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── HOW IT WORKS ─────────────────────────────────────────────────── */}
      <section className="container-page">
        <div className="text-center mb-12">
          <h2 className="text-2xl font-bold text-brand-900">How It Works</h2>
          <p className="mt-2 text-slate-500">Simple for everyone. Trusted by design.</p>
        </div>
        <div className="relative grid gap-6 sm:grid-cols-3">
          {/* connector line on desktop */}
          <div className="pointer-events-none absolute top-10 left-1/4 right-1/4 hidden h-px bg-gradient-to-r from-brand-200 via-brand-400 to-brand-200 sm:block" />
          {STEPS.map((step, i) => (
            <div
              key={step.n}
              className="group relative flex flex-col items-center text-center rounded-2xl border border-slate-200 bg-white p-8 shadow-sm transition-all duration-300 hover:shadow-lg hover:-translate-y-1 hover:border-brand-300"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-2xl font-extrabold text-brand-700 transition-all duration-300 group-hover:bg-brand-700 group-hover:text-white group-hover:scale-110">
                {step.n}
              </div>
              <h3 className="mt-5 text-base font-bold text-slate-900">{step.title}</h3>
              <p className="mt-2 text-sm text-slate-500 leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── TRUSTED INSTITUTIONS ─────────────────────────────────────────── */}
      {liveInstitutions.length > 0 && (
        <section className="bg-slate-50 py-16 px-6">
          <div className="mx-auto max-w-5xl">
            <div className="text-center mb-10">
              <h2 className="text-2xl font-bold text-brand-900">Trusted Institutions</h2>
              <p className="mt-2 text-slate-500">
                Every institution on DDVS is reviewed and approved before issuing documents.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {liveInstitutions.map((inst) => (
                <div
                  key={inst.code}
                  className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm transition-all duration-200 hover:border-brand-400 hover:shadow-md hover:-translate-y-0.5 cursor-default"
                >
                  {inst.logo_url ? (
                    <img
                      src={inst.logo_url}
                      alt={inst.name}
                      className="h-12 w-12 shrink-0 rounded-xl object-contain border border-slate-100"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-base font-extrabold text-brand-700 transition-all duration-200 group-hover:bg-brand-700 group-hover:text-white">
                      {inst.code.slice(0, 2)}
                    </div>
                  )}
                  <div className="min-w-0">
                    {inst.website ? (
                      <a
                        href={inst.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-bold text-brand-700 hover:underline truncate block"
                      >
                        {inst.name}
                      </a>
                    ) : (
                      <p className="text-sm font-bold text-slate-900 truncate">{inst.name}</p>
                    )}
                    <p className="font-mono text-xs text-slate-400">{inst.code}</p>
                    <span className="mt-1 inline-block rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                      {inst.holder_label === "Student" ? "University" : inst.holder_label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ── FINAL CTA ────────────────────────────────────────────────────── */}
      <section className="container-page">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 to-brand-900 px-8 py-16 text-center text-white shadow-xl">
          {/* glow */}
          <div className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -left-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />

          <div className="relative">
            <h2 className="text-3xl font-extrabold">
              Is your institution ready?
            </h2>
            <p className="mt-3 text-white/75 max-w-lg mx-auto">
              Join Rwanda's growing network of trusted institutions. Setup takes minutes.
              Your documents are protected from day one.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <Link
                href="/register"
                className="group inline-flex items-center gap-2 rounded-2xl bg-white px-8 py-3.5 text-base font-bold text-brand-700 shadow-lg transition-all duration-200 hover:bg-brand-50 hover:scale-105 active:scale-100"
              >
                Register Your Institution
                <span className="transition-transform duration-200 group-hover:translate-x-1">→</span>
              </Link>
              <Link
                href="/verify"
                className="inline-flex items-center gap-2 rounded-2xl border-2 border-white/50 px-8 py-3.5 text-base font-bold text-white transition-all duration-200 hover:bg-white/10 hover:border-white hover:scale-105 active:scale-100"
              >
                Try Verification Free
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ───────────────────────────────────────────────────────── */}
      <footer className="mt-8 border-t border-slate-200 bg-white py-10 px-6">
        <div className="mx-auto max-w-5xl">
          <div className="grid gap-8 sm:grid-cols-3">
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500 text-white text-sm font-bold">D</span>
                <span className="text-lg font-bold text-brand-900">DVS</span>
              </div>
              <p className="text-sm text-slate-500 leading-relaxed">
                Rwanda's Digital Document Verification System. Every document. Instantly trusted.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Platform</p>
              <div className="space-y-2">
                <Link href="/verify" className="block text-sm text-slate-600 hover:text-brand-700 transition-colors">Verify a Document</Link>
                <Link href="/institutions" className="block text-sm text-slate-600 hover:text-brand-700 transition-colors">Trusted Institutions</Link>
                <Link href="/register" className="block text-sm text-slate-600 hover:text-brand-700 transition-colors">Register Institution</Link>
                <Link href="/login" className="block text-sm text-slate-600 hover:text-brand-700 transition-colors">Institution Login</Link>
              </div>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Contact</p>
              <div className="space-y-2 text-sm text-slate-500">
                <p>support@ddvs.rw</p>
                <p>Kigali, Rwanda</p>
                <p className="flex items-center gap-1.5">
                  <span className="flex h-2 w-2 rounded-full bg-green-400" />
                  All systems operational
                </p>
              </div>
            </div>
          </div>
          <div className="mt-8 border-t border-slate-100 pt-6 text-center text-xs text-slate-400">
            © {new Date().getFullYear()} Digital Document Verification System · Rwanda · All rights reserved
          </div>
        </div>
      </footer>

    </div>
  );
}

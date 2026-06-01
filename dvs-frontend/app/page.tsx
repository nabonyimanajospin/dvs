"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { getDefaultRouteForRole, resolveCurrentUser } from "@/lib/services/auth";

export default function HomePage() {
  const [dashboardHref, setDashboardHref] = useState("/login");

  useEffect(() => {
    async function init() {
      if (!getAccessToken()) return;
      const user = await resolveCurrentUser();
      if (user) setDashboardHref(getDefaultRouteForRole(user.role));
    }
    void init();
  }, []);

  return (
    <div>
      {/* Hero */}
      <section className="bg-gradient-to-b from-slate-900 to-brand-900 px-6 py-24 text-white">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-white/90 mb-6">
            Built for Rwanda
          </span>
          <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
            Verify Any Document.<br />Trust the Result.
          </h1>
          <p className="mt-5 text-lg text-white/80 max-w-xl mx-auto">
            DVS gives every issued document a secure digital identity backed by cryptographic signatures.
            Scan a QR code or enter a Document ID — get an instant, trusted result with full supporting evidence.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link href="/verify" className="btn bg-white text-brand-700 hover:bg-brand-50 shadow-lg px-8 py-3 text-base">
              Verify a Document
            </Link>
            <Link href={dashboardHref} className="btn border-2 border-white/60 text-white hover:bg-white/10 px-8 py-3 text-base">
              Institution Login
            </Link>
          </div>
        </div>
      </section>

      {/* Why DVS is different */}
      <section className="container-page">
        <div className="text-center mb-10">
          <h2 className="text-2xl font-bold text-brand-900">Why DVS is Different</h2>
          <p className="mt-2 text-slate-500">Not just a QR code. A complete verification system.</p>
        </div>
        <div className="grid gap-6 sm:grid-cols-3">
          <div className="card">
            <h3 className="font-semibold text-slate-800">Cryptographic Signatures</h3>
            <p className="mt-2 text-sm text-slate-500">
              Every document is signed with the institution's private key. If anyone alters the record,
              verification immediately shows TAMPERED — not VERIFIED.
            </p>
          </div>
          <div className="card">
            <h3 className="font-semibold text-slate-800">Admin-Verified Institutions</h3>
            <p className="mt-2 text-sm text-slate-500">
              No institution can issue documents without DVS approval. Every issuer is reviewed
              before being trusted on the platform.
            </p>
          </div>
          <div className="card">
            <h3 className="font-semibold text-slate-800">Full Evidence on Verification</h3>
            <p className="mt-2 text-sm text-slate-500">
              Verification shows not just VALID or INVALID — it shows the institution, department,
              record history, and the official certificate PDF.
            </p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="container-page">
        <div className="text-center mb-10">
          <h2 className="text-2xl font-bold text-brand-900">How DVS Works</h2>
          <p className="mt-2 text-slate-500">Simple for everyone. Trusted by design.</p>
        </div>
        <div className="grid gap-6 sm:grid-cols-3">
          <div className="card text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-2xl font-bold text-brand-700">
              1
            </div>
            <h3 className="mt-4 font-semibold text-slate-800">Institution Registers</h3>
            <p className="mt-2 text-sm text-slate-500">
              Approved institutions log in and register their issued documents into DVS with full details.
            </p>
          </div>
          <div className="card text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-2xl font-bold text-brand-700">
              2
            </div>
            <h3 className="mt-4 font-semibold text-slate-800">DVS Generates Secure ID</h3>
            <p className="mt-2 text-sm text-slate-500">
              A unique Document ID, QR code, and cryptographic signature are created and attached to the record.
            </p>
          </div>
          <div className="card text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-2xl font-bold text-brand-700">
              3
            </div>
            <h3 className="mt-4 font-semibold text-slate-800">Anyone Can Verify</h3>
            <p className="mt-2 text-sm text-slate-500">
              Scan the QR or enter the ID — get an instant result with full evidence. No account needed.
            </p>
          </div>
        </div>
      </section>

      {/* For institutions CTA */}
      <section className="container-page">
        <div className="card mx-auto max-w-2xl text-center">
          <h2 className="text-xl font-bold text-slate-900">Is your institution ready to join DVS?</h2>
          <p className="mt-3 text-sm text-slate-500">
            Register your institution today. Once approved, you can start issuing verifiable documents
            that employers and partners can trust instantly.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link href="/register" className="btn btn-primary px-6">
              Register Your Institution
            </Link>
            <Link href="/verify" className="btn btn-outline px-6">
              Try Verification
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

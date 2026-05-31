"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getAccessToken } from "@/lib/auth";
import { getDefaultRouteForRole, resolveCurrentUser } from "@/lib/services/auth";

export default function HomePage() {
  const [dashboardHref, setDashboardHref] = useState("/login");

  useEffect(() => {
    async function resolveRoute() {
      if (!getAccessToken()) return;
      const user = await resolveCurrentUser();
      if (user) setDashboardHref(getDefaultRouteForRole(user.role));
    }
    void resolveRoute();
  }, []);

  return (
    <div>
      {/* Hero */}
      <section className="bg-gradient-to-b from-slate-900 to-brand-900 px-6 py-24 text-white">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-white/90 mb-6 shadow-sm">
            🇷🇼 Built for Rwanda
          </span>
          <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
            Verify Any Certificate<br />in Seconds
          </h1>
          <p className="mt-5 text-lg text-white/80 max-w-xl mx-auto">
            DVS gives every issued document a secure digital identity.
            Scan a QR code or enter a Document ID — get an instant trusted result.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link href="/verify" className="btn bg-white text-brand-700 hover:bg-brand-50 shadow-lg px-8 py-3 text-base">
              🔍 Verify a Document
            </Link>
            <Link href={dashboardHref} className="btn border-2 border-white/60 text-white hover:bg-white/10 px-8 py-3 text-base">
              Institution Login
            </Link>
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
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-3xl">🏫</div>
            <h3 className="mt-4 font-semibold text-slate-800">Institution Registers</h3>
            <p className="mt-2 text-sm text-slate-500">
              Approved institutions log in and register their issued certificates into DVS.
            </p>
          </div>
          <div className="card text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-3xl">🔐</div>
            <h3 className="mt-4 font-semibold text-slate-800">System Generates ID + QR</h3>
            <p className="mt-2 text-sm text-slate-500">
              A unique Document ID and QR code are created and attached to the certificate.
            </p>
          </div>
          <div className="card text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-3xl">✅</div>
            <h3 className="mt-4 font-semibold text-slate-800">Anyone Can Verify</h3>
            <p className="mt-2 text-sm text-slate-500">
              Scan the QR or enter the ID — get an instant result. No account needed.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

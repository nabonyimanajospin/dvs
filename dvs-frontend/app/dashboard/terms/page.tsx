"use client";

import { FormEvent, useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
// auth: use resolveCurrentUser() for cookie-based sessions
import { resolveCurrentUser } from "@/lib/services/auth";
import { CardSkeleton } from "@/components/Skeleton";
import { agreeToTerms } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

function TermsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewOnly = searchParams.get("view") === "1";

  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [alreadyAgreed, setAlreadyAgreed] = useState(false);

  useEffect(() => {
    async function check() {
      const user = await resolveCurrentUser();
      if (!user) { router.replace("/login"); return; }
      if (user.role !== "institution_admin") { router.replace("/dashboard"); return; }
      if (user.terms_agreed) {
        setAlreadyAgreed(true);
      }
      setAuthReady(true);
    }
    void check();
  }, [router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!checked) return;
    setLoading(true);
    try {
      await agreeToTerms();
      showToast("Terms accepted. Welcome to DVS.", "success");
      window.location.href = "/dashboard";
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to record agreement", "error");
      setLoading(false);
    }
  }

  if (!authReady) return (
    <div className="container-page">
      <div className="mx-auto max-w-2xl"><CardSkeleton /></div>
    </div>
  );

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-2xl">
        <div className="text-center mb-6">
          <div className="text-4xl mb-3">📋</div>
          <h1 className="text-2xl font-bold text-slate-900">DVS Institution Terms of Use</h1>
          {alreadyAgreed ? (
            <p className="mt-2 text-sm text-green-600 font-medium">✅ Your institution has already agreed to these terms.</p>
          ) : (
            <p className="mt-2 text-sm text-slate-500">
              Please read and accept these terms before accessing your institution dashboard.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-3 text-sm text-slate-700">
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">1.</span>
            <p>DVS is a document verification platform. Your institution is fully responsible for the accuracy of all documents you register. Only register documents that have been officially issued by your institution.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">2.</span>
            <p>You must not register fraudulent, forged, or inaccurate documents. Doing so may result in immediate suspension of your institution account and legal consequences.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">3.</span>
            <p>All registered documents are permanently stored and publicly verifiable. Once a document is registered, it cannot be deleted — only revoked with a mandatory reason.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">4.</span>
            <p>DVS reserves the right to suspend institutions that violate these terms, provide false information, or misuse the platform in any way.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">5.</span>
            <p>Your agreement is recorded with your IP address and timestamp for audit purposes. This record is permanent and cannot be removed.</p>
          </div>
        </div>

        {alreadyAgreed || viewOnly ? (
          <div className="mt-6 text-center">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => router.replace("/dashboard")}
            >
              Back to Dashboard
            </button>
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={onSubmit}>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                className="mt-1"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              <span className="text-sm text-slate-700">
                I have read and agree to the DVS Institution Terms of Use. I understand that my agreement is recorded permanently.
              </span>
            </label>
            <button
              type="submit"
              className="btn btn-primary w-full"
              disabled={!checked || loading}
            >
              {loading ? "Recording agreement..." : "Agree and Continue"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function TermsPage() {
  return (
    <Suspense fallback={
      <div className="container-page">
        <div className="mx-auto max-w-2xl"><CardSkeleton /></div>
      </div>
    }>
      <TermsPageContent />
    </Suspense>
  );
}

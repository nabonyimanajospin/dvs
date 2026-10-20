"use client";

import { FormEvent, useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { agreeToTerms } from "@/lib/services/institutions";
import { showToast } from "@/lib/toast";

function TermsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, refreshUser } = useDashboardAuth();
  const viewOnly = searchParams.get("view") === "1" && Boolean(user.terms_agreed);

  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user.role !== "institution_admin") {
      router.replace("/dashboard");
    }
  }, [user.role, router]);

  if (user.role !== "institution_admin") {
    return null;
  }

  const alreadyAgreed = user.terms_agreed;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!checked) return;
    setLoading(true);
    try {
      await agreeToTerms();
      const updated = await refreshUser();
      showToast("Terms accepted. Welcome to DDVS.", "success");
      if (updated?.terms_agreed) {
        router.replace("/dashboard");
        return;
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to record agreement", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100vh-120px)] items-center justify-center px-4">
      <div className="card w-full max-w-2xl">
        <div className="text-center mb-6">
          
          <h1 className="text-2xl font-bold text-slate-900">DDVS Institution Terms of Use</h1>
          {alreadyAgreed ? (
            <p className="mt-2 text-sm text-green-700 font-medium">Your institution has already agreed to these terms.</p>
          ) : (
            <p className="mt-2 text-sm text-slate-500">
              Welcome — one quick step before your dashboard. Please read and accept these terms.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 space-y-3 text-sm text-slate-700">
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">1.</span>
            <p>DDVS is a document verification platform. Your institution is fully responsible for the accuracy of all documents you register. Only register documents that have been officially issued by your institution.</p>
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
            <p>DDVS reserves the right to suspend institutions that violate these terms, provide false information, or misuse the platform in any way.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">5.</span>
            <p>Your agreement is recorded with your IP address and timestamp for audit purposes. This record is permanent and cannot be removed.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">6.</span>
            <p>Subscription plans, document limits, and feature access are defined by DDVS and may change with notice. When a trial or paid period expires, new document issuance may be restricted until a plan is activated. Existing documents remain available for verification.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">7.</span>
            <p>DDVS provides the verification platform &quot;as is&quot;. We are not liable for decisions made by third parties based on verification results, nor for institution data entry errors.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">8.</span>
            <p>Institution administrators are responsible for managing their team users, safeguarding login credentials, and ensuring only authorized staff register documents.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">9.</span>
            <p>DDVS may contact your institution by email regarding billing, compliance, security, or support. Messages sent via the in-dashboard contact feature are logged and may be used for audit purposes.</p>
          </div>
          <div className="flex gap-3">
            <span className="mt-0.5 text-brand-600 font-bold">10.</span>
            <p>Disputes, appeals, and enterprise arrangements are handled at DDVS&apos;s discretion. Continued use of the platform after policy updates constitutes acceptance of those updates.</p>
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
                I have read and agree to the DDVS Institution Terms of Use. I understand that my agreement is recorded permanently.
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

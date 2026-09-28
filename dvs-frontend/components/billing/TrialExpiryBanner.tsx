"use client";

import { useEffect, useState } from "react";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";
import PricingSelectionModal from "./PricingSelectionModal";

type InstitutionBillingState = {
  billing_status: string;
  paid_status: string;
  docs_issued_count: number;
  trial_doc_quota: number;
  selected_tier: string;
  payment_claim_reference?: string | null;
  payment_rejection_reason?: string | null;
};

export default function TrialExpiryBanner() {
  const [state, setState] = useState<InstitutionBillingState | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  async function fetchBillingState() {
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ user: { institution?: InstitutionBillingState } }>>("/auth/me");
      if (res.success && res.data.user.institution) {
        const inst = res.data.user.institution;
        
        // Detection of real-time unlock from superadmin approval
        if (state && state.billing_status !== "active_paid" && inst.billing_status === "active_paid") {
          showToast(`Payment confirmed! You are now active on the ${inst.selected_tier.toUpperCase()} plan.`, "success");
        }
        
        setState(inst);
      }
    } catch {
      // Ignore background heartbeat errors silently
    }
  }

  useEffect(() => {
    void fetchBillingState();
    // 15-second background heartbeat for real-time unlock without manual page refresh
    const interval = setInterval(() => {
      void fetchBillingState();
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  if (!state) return null;

  const isExpired = state.billing_status === "expired" || (state.billing_status === "trial" && state.docs_issued_count >= state.trial_doc_quota);
  const isClaimedPending = state.paid_status === "payment_claimed";
  const isActivePaid = state.billing_status === "active_paid" && state.paid_status === "paid";
  // Don't show banner if admin has granted a paid plan (even if charges are off)
  const isAdminGranted = state.billing_status === "active_paid" || state.paid_status === "paid";

  if (isActivePaid || isAdminGranted || (!isExpired && !isClaimedPending)) {
    return null;
  }

  return (
    <>
      <div className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-emerald-50/60 p-4 mb-6 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-full bg-amber-500/20 p-2 text-amber-900 shrink-0">
              🎉
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isClaimedPending
                  ? "Payment Notice Received — Verification Pending"
                  : "Your free trial has ended — thanks for trying DDVS!"}
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                {isClaimedPending ? (
                  <>
                    Payment reference <strong className="font-mono">{state.payment_claim_reference}</strong> was submitted and is awaiting superadmin verification. Document issuance will unblock automatically once verified.
                  </>
                ) : (
                  <>
                    You issued <strong className="text-slate-900">{state.docs_issued_count} verified documents</strong> during your trial. Past issued documents remain 100% publicly verifiable.
                  </>
                )}
              </p>
              {state.payment_rejection_reason && (
                <p className="mt-1 text-xs text-red-700 font-medium">
                  Previous notice note: {state.payment_rejection_reason}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0 flex items-center gap-2">
            <button
              onClick={() => setIsModalOpen(true)}
              className="btn btn-primary text-xs py-2 px-4 shadow-xs"
            >
              {isClaimedPending ? "Update Payment Notice" : "Choose your plan to continue →"}
            </button>
          </div>
        </div>
      </div>

      <PricingSelectionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        defaultTier={state.selected_tier || "starter"}
        docsIssuedCount={state.docs_issued_count}
        onSuccessClaim={() => void fetchBillingState()}
      />
    </>
  );
}

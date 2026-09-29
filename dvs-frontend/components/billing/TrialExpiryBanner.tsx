"use client";

import { useState } from "react";
import { useBilling } from "@/lib/billing-context";
import PricingSelectionModal from "./PricingSelectionModal";

export default function TrialExpiryBanner() {
  const { billing, refreshBilling } = useBilling();
  const [isModalOpen, setIsModalOpen] = useState(false);

  if (!billing) return null;

  const isActivePaid = billing.is_on_paid_plan;
  if (isActivePaid) return null;

  // Derive trial state from billing data (single source of truth)
  const usage = billing.usage;
  const limit = billing.plan.document_limit_monthly;
  const isQuotaExceeded = limit !== null && usage.documents_this_month >= limit;
  const isExpired = billing.subscription.status === "past_due" || isQuotaExceeded;
  const isClaimedPending = billing.subscription.comp_reason?.includes("payment_claimed") ?? false;

  if (!isExpired && !isClaimedPending) return null;

  return (
    <>
      <div className="rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 to-emerald-50/60 p-4 mb-6 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-full bg-amber-500/20 p-2 text-amber-900 shrink-0">🎉</div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {isClaimedPending
                  ? "Payment Notice Received — Verification Pending"
                  : "Your free trial has ended — thanks for trying DDVS!"}
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                {isClaimedPending ? (
                  <>Payment reference submitted and awaiting admin verification. Document issuance will unblock automatically once verified.</>
                ) : (
                  <>
                    You issued <strong className="text-slate-900">{usage.documents_total} verified documents</strong> during your trial. Past issued documents remain 100% publicly verifiable.
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="shrink-0">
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
        defaultTier={billing.plan.slug === "free" ? "starter" : billing.plan.slug}
        onSuccessClaim={() => { void refreshBilling(); }}
      />
    </>
  );
}

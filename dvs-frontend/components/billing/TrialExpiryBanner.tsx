"use client";

import { useState } from "react";
import Link from "next/link";
import { useBilling } from "@/lib/billing-context";
import { getBillingState } from "@/lib/billing-state";
import PricingSelectionModal from "./PricingSelectionModal";

export default function TrialExpiryBanner() {
  const { billing, error } = useBilling();
  const [isModalOpen, setIsModalOpen] = useState(false);
  if (!billing) return null;
  const state = getBillingState(billing);
  if (!state.expired && !state.pending && !state.rejection && !state.paused) return null;

  const title = state.pending ? "Payment notice received — awaiting verification"
    : state.rejection ? "Your payment notice needs attention"
    : state.paused ? "Your trial is paused"
    : state.isTrial ? state.quotaExceeded ? "Your trial document allowance has been used" : "Your free trial has ended"
    : "Your paid period has ended";

  return (
    <>
      <div role="status" className="mb-6 rounded-lg border border-amber-300 bg-amber-50 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            <p className="mt-1 text-xs text-slate-700">
              {state.pending ? "We will update your billing status automatically when an administrator reviews your payment. No second notice is needed."
                : state.rejection ? state.rejection
                : state.paused ? "Contact DDVS support to resume the trial clock."
                : "Choose a paid plan to continue issuing documents. Previously issued documents remain available for verification."}
            </p>
            {error && <p className="mt-1 text-xs text-amber-800">Updates are temporarily unavailable. Open billing to retry.</p>}
          </div>
          {state.pending || state.paused ? <Link href="/dashboard/billing" className="btn btn-outline shrink-0 text-xs">View billing</Link> : <button type="button" onClick={() => setIsModalOpen(true)} className="btn btn-primary shrink-0 text-xs">{state.rejection ? "Review payment details" : "Choose a plan"}</button>}
        </div>
      </div>
      <PricingSelectionModal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} defaultTier={billing.institution?.selected_tier || (billing.plan.slug === "free" ? "starter" : billing.plan.slug)} />
    </>
  );
}

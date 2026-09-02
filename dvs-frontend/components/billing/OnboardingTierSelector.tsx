"use client";

import { useEffect, useState } from "react";
import SubmitButton from "@/components/form/SubmitButton";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

export type PricingTier = {
  id: string;
  tier_key: string;
  name: string;
  description: string;
  price_rwf_monthly?: number;
  price_rwf_annual: number;
  doc_quota_monthly?: number;
  doc_quota_annual: number;
  overage_per_doc_rwf: number;
};

type Props = {
  onSuccess: () => void;
};

export default function OnboardingTierSelector({ onSuccess }: Props) {
  const [tiers, setTiers] = useState<PricingTier[]>([]);
  const [selectedTier, setSelectedTier] = useState("starter");
  const [acknowledged, setAcknowledged] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    async function loadTiers() {
      try {
        const res = await apiFetchWithAuth<ApiEnvelope<{ items: PricingTier[] }>>("/institutions/pricing-tiers");
        if (res.success && res.data.items.length > 0) {
          setTiers(res.data.items);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load pricing tiers", "error");
      } finally {
        setLoading(false);
      }
    }
    void loadTiers();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!acknowledged) {
      showToast("Please acknowledge the trial terms checkbox to continue.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/institutions/agree-terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selected_tier: selectedTier }),
      });
      if (!res.success) throw new Error(res.error?.message || "Failed to agree to terms");
      showToast("Welcome! Your institution trial is now active.", "success");
      onSuccess();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Agreement failed", "error");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-xs text-slate-500">
        Loading pricing tiers...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 rounded-2xl bg-white p-6 shadow-xl border border-slate-200">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Welcome to DDVS — Select Your Subscription Tier</h2>
        <p className="text-xs text-slate-500 mt-1">
          Select your intended plan tier. Every institution starts with a <strong>90-day or 150-document free trial</strong> before billing begins.
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        {/* Tier Cards Grid */}
        <div className="grid gap-4 sm:grid-cols-3">
          {tiers.map((tier) => {
            const isSelected = selectedTier === tier.tier_key;
            const monthlyPrice = tier.price_rwf_monthly || Math.round(tier.price_rwf_annual / 12);
            const monthlyQuota = tier.doc_quota_monthly || Math.round(tier.doc_quota_annual / 12);

            return (
              <div
                key={tier.tier_key}
                onClick={() => setSelectedTier(tier.tier_key)}
                className={`cursor-pointer flex flex-col justify-between rounded-xl border-2 p-4 transition-all ${
                  isSelected
                    ? "border-brand-600 bg-brand-50/40 shadow-sm"
                    : "border-slate-200 hover:border-slate-300 bg-white"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-slate-900">{tier.name}</h3>
                    <input
                      type="radio"
                      name="tier_choice"
                      checked={isSelected}
                      onChange={() => setSelectedTier(tier.tier_key)}
                      className="accent-brand-600"
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-600">{tier.description}</p>
                  
                  <div className="mt-4 space-y-0.5">
                    <div className="text-xl font-extrabold text-slate-900">
                      {monthlyPrice.toLocaleString()} RWF <span className="text-xs font-normal text-slate-500">/ month</span>
                    </div>
                    <div className="text-xs text-slate-500 font-medium">
                      ({tier.price_rwf_annual.toLocaleString()} RWF / year)
                    </div>
                  </div>
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-600 space-y-1 bg-slate-50/60 p-2 rounded-lg">
                  <div>Quota: <strong>{monthlyQuota.toLocaleString()} docs/mo</strong> ({tier.doc_quota_annual.toLocaleString()}/yr)</div>
                  <div>Overage: <strong>{tier.overage_per_doc_rwf} RWF / extra doc</strong></div>
                  <div className="text-[10px] text-slate-400 italic mt-1">Overage is only charged after exhausting free quota.</div>
                </div>
              </div>
            );
          })}
        </div>


        {/* Mandatory Explicit Acknowledgment Checkbox */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 rounded border-amber-300 accent-brand-600 h-4 w-4"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
            />
            <span className="text-xs text-amber-950 font-medium leading-relaxed">
              This trial includes up to <strong>150 free documents or 90 days</strong>, whichever comes first. After that, billing begins at your selected tier unless you downgrade or cancel.
            </span>
          </label>
        </div>

        <div className="flex justify-end">
          <SubmitButton
            label="Activate Trial & Continue to Dashboard →"
            loadingLabel="Activating Trial..."
            isLoading={submitting}
            disabled={!acknowledged}
          />
        </div>
      </form>
    </div>
  );
}

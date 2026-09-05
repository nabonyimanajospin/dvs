"use client";

import { useEffect, useState } from "react";
import SubmitButton from "@/components/form/SubmitButton";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

export type PricingTierItem = {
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
  isOpen: boolean;
  onClose: () => void;
  defaultTier?: string;
  docsIssuedCount?: number;
  onSuccessClaim?: () => void;
};

export default function PricingSelectionModal({
  isOpen,
  onClose,
  defaultTier = "starter",
  docsIssuedCount = 0,
  onSuccessClaim,
}: Props) {
  const [tiers, setTiers] = useState<PricingTierItem[]>([]);
  const [selectedTier, setSelectedTier] = useState(defaultTier);
  const [selectedInterval, setSelectedInterval] = useState<"monthly" | "annual">("annual");
  const [momoReference, setMomoReference] = useState("");
  const [payerName, setPayerName] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showClaimForm, setShowClaimForm] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    async function loadTiers() {
      try {
        const res = await apiFetchWithAuth<ApiEnvelope<{ items: PricingTierItem[] }>>("/institutions/pricing-tiers");
        if (res.success && res.data.items.length > 0) {
          setTiers(res.data.items);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Failed to load pricing options", "error");
      } finally {
        setLoading(false);
      }
    }
    void loadTiers();
  }, [isOpen]);

  if (!isOpen) return null;

  const currentTierObj = tiers.find((t) => t.tier_key === selectedTier) || tiers[0];
  const monthlyPrice = currentTierObj?.price_rwf_monthly || Math.round((currentTierObj?.price_rwf_annual || 150000) / 10);
  const annualPrice = currentTierObj?.price_rwf_annual || 150000;
  const calculatedAmount = selectedInterval === "annual" ? annualPrice : monthlyPrice;

  function copyToClipboard(text: string, label: string) {
    void navigator.clipboard.writeText(text);
    showToast(`Copied ${label} to clipboard!`, "success");
  }

  async function handleClaimSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!momoReference.trim()) {
      showToast("Please enter your MoMo transaction reference ID.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ message: string }>>("/institutions/claim-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selected_tier: selectedTier,
          selected_interval: selectedInterval,
          momo_reference: momoReference.trim(),
          payer_name: payerName.trim() || undefined,
          note: note.trim() || undefined,
        }),
      });

      if (!res.success) throw new Error(res.error?.message || "Failed to submit payment claim");
      showToast("Thanks — we've received your payment notice. You are safe to close this page; we will unlock your account automatically once confirmed.", "success");
      if (onSuccessClaim) onSuccessClaim();
      onClose();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Submission failed", "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-6 border border-slate-200">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Secure Checkout & Plan Selection</h2>
            <p className="text-xs text-slate-600 mt-1 font-medium">
              Don't worry, your account and issued documents are safe. Choose a plan below to resume issuing new certificates.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 text-lg font-bold p-1"
          >
            ✕
          </button>
        </div>

        {/* Interval Selector Toggle */}
        <div className="flex justify-center">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setSelectedInterval("monthly")}
              className={`rounded-lg px-4 py-2 font-semibold transition-all ${
                selectedInterval === "monthly" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setSelectedInterval("annual")}
              className={`flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold transition-all ${
                selectedInterval === "annual" ? "bg-brand-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>Annual Billing</span>
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold text-amber-950">
                2 Months FREE
              </span>
            </button>
          </div>
        </div>

        {/* Pricing Cards Grid (6 combinations) */}
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading plan options...</div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            {tiers.map((tier) => {
              const isSelected = selectedTier === tier.tier_key;
              const price = selectedInterval === "annual" ? tier.price_rwf_annual : (tier.price_rwf_monthly || Math.round(tier.price_rwf_annual / 10));
              const quota = selectedInterval === "annual" ? tier.doc_quota_annual : (tier.doc_quota_monthly || Math.round(tier.doc_quota_annual / 12));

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
                        name="plan_choice"
                        checked={isSelected}
                        onChange={() => setSelectedTier(tier.tier_key)}
                        className="accent-brand-600"
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{tier.description}</p>
                    
                    <div className="mt-4">
                      <div className="text-xl font-extrabold text-slate-900">
                        {price.toLocaleString()} RWF
                        <span className="text-xs font-normal text-slate-500"> / {selectedInterval === "annual" ? "yr" : "mo"}</span>
                      </div>
                      {selectedInterval === "annual" && (
                        <p className="text-[10px] text-brand-700 font-semibold mt-0.5">Includes 2 Months Free!</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-600 space-y-1 bg-slate-50/60 p-2 rounded-lg">
                    <div>
                      Quota:{" "}
                      <strong>
                        {(tier.doc_quota_monthly || Math.round(tier.doc_quota_annual / 12)).toLocaleString()} docs/mo
                        {" · "}
                        {tier.doc_quota_annual.toLocaleString()}/yr
                      </strong>
                    </div>
                    <div>Overage: <strong>{tier.overage_per_doc_rwf} RWF / extra doc</strong></div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Two Payment Paths */}
        <div className="border-t border-slate-200 pt-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Select Payment Method</h3>

          <div className="grid gap-4 sm:grid-cols-2">
            {/* Path A — Card Payment (Disabled Stub) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 opacity-70 relative flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Card Payment (Mastercard / Visa)</span>
                  <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                    In development — pay via MoMo below
                  </span>
                </div>
                <div className="mt-3 flex items-center gap-2 text-slate-400">
                  <span className="text-xs font-semibold border border-slate-200 rounded px-1.5 py-0.5 bg-white">VISA</span>
                  <span className="text-xs font-semibold border border-slate-200 rounded px-1.5 py-0.5 bg-white">Mastercard</span>
                </div>
              </div>
              <button
                disabled
                className="mt-4 btn btn-outline text-xs py-1.5 text-slate-400 border-slate-200 cursor-not-allowed w-full"
              >
                Pay via Card (In Development)
              </button>
            </div>

            {/* Path B — MoMo Pay (Active Path based on Screenshot Template) */}
            <div className="rounded-2xl border-2 border-emerald-500 bg-emerald-50/20 p-4 flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">Pay via MoMo Pay</span>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                    Active MoMo Method
                  </span>
                </div>

                <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">Amount to Send</span>
                    <span className="text-lg font-extrabold text-brand-700">{calculatedAmount.toLocaleString()} RWF</span>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">MoMo Pay Code</span>
                    <div className="flex items-center gap-1 font-mono font-bold text-slate-900 bg-slate-50 px-2 py-1 rounded border border-slate-200 text-xs">
                      <span>[MOMO_NUMBER_PENDING — DO NOT SEND YET]</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard("[MOMO_NUMBER_PENDING — DO NOT SEND YET]", "MoMo Pay Code")}
                        className="text-slate-400 hover:text-slate-700 ml-1 text-xs"
                        title="Copy Code"
                      >
                        📋
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">Or Number</span>
                    <div className="flex items-center gap-1 font-mono font-bold text-slate-900 bg-slate-50 px-2 py-1 rounded border border-slate-200 text-xs">
                      <span>0780000000</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard("0780000000", "MoMo Phone Number")}
                        className="text-slate-400 hover:text-slate-700 ml-1 text-xs"
                        title="Copy Phone Number"
                      >
                        📋
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-2 text-[10px] text-slate-500">
                    Merchant Name: <strong className="text-slate-800">[COMPANY_NAME_PENDING]</strong>
                  </div>
                </div>
              </div>

              {!showClaimForm ? (
                <button
                  type="button"
                  onClick={() => setShowClaimForm(true)}
                  className="btn bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2.5 w-full shadow-xs flex items-center justify-center gap-1.5"
                >
                  <span>✈</span>
                  <span>I Have Paid (Notify Admin)</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Self-Reporting Form */}
          {showClaimForm && (
            <form onSubmit={(e) => void handleClaimSubmit(e)} className="rounded-2xl border-2 border-emerald-500 bg-white p-5 space-y-3 shadow-md">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900">Report Your MoMo Payment Details</h4>
                <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                  Step 2 of 2
                </span>
              </div>
              
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    MoMo Transaction Reference / ID *
                  </label>
                  <input
                    type="text"
                    required
                    className="input text-xs font-mono w-full"
                    placeholder="e.g. TRX-9048102381"
                    value={momoReference}
                    onChange={(e) => setMomoReference(e.target.value)}
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payer Sender Name(s) *
                  </label>
                  <input
                    type="text"
                    required
                    className="input text-xs w-full"
                    placeholder="e.g. Bruno Twagiramukiza"
                    value={payerName}
                    onChange={(e) => setPayerName(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Optional Settlement Notes
                </label>
                <input
                  type="text"
                  className="input text-xs w-full"
                  placeholder="e.g. Paid via MTN MoMo by Director of Finance"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>

              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-950 font-medium">
                ℹ You are safe to close this page after submitting. We will notify you and automatically unlock your account the moment payment is verified.
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-[11px] text-slate-500 italic">
                  Or call us at <strong>+250 788 000 000</strong> to confirm directly.
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowClaimForm(false)}
                    className="btn btn-outline text-xs py-1.5"
                    disabled={submitting}
                  >
                    Back
                  </button>
                  <SubmitButton
                    label="I Have Paid (Notify Admin) →"
                    loadingLabel="Notifying Admin..."
                    isLoading={submitting}
                    className="bg-emerald-600 hover:bg-emerald-700 border-none text-xs"
                  />
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

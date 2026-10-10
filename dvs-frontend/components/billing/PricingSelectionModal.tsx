"use client";

import { useEffect, useRef, useState } from "react";
import SubmitButton from "@/components/form/SubmitButton";
import { CardSkeleton } from "@/components/Skeleton";
import { useBilling } from "@/lib/billing-context";
import { getPricingTiers, submitPaymentClaim, type PricingTier } from "@/lib/services/billing";
import { showToast } from "@/lib/toast";

export type PricingTierItem = PricingTier;

type Props = {
  isOpen: boolean;
  onClose: () => void;
  defaultTier?: string;
  onSuccessClaim?: () => void;
};

export default function PricingSelectionModal({ isOpen, onClose, defaultTier = "starter", onSuccessClaim }: Props) {
  const { billing, refreshBilling } = useBilling();
  const [tiers, setTiers] = useState<PricingTier[]>([]);
  const [selectedTier, setSelectedTier] = useState(defaultTier);
  const [selectedInterval, setSelectedInterval] = useState<"monthly" | "annual">("monthly");
  const [momoReference, setMomoReference] = useState("");
  const [payerName, setPayerName] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [showClaimForm, setShowClaimForm] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setTiers([]);
    setShowClaimForm(false);
    setSelectedTier(defaultTier);
    setMomoReference("");
    setPayerName("");
    setNote("");
    getPricingTiers(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setTiers(items);
        const initial = items.find((tier) => tier.tier_key === defaultTier) ?? items[0];
        if (!initial) { setError("No plans are available. Contact support for assistance."); return; }
        setSelectedTier(initial.tier_key);
        setSelectedInterval(initial.price_rwf_monthly == null ? "annual" : "monthly");
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load plans.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [isOpen, defaultTier, attempt]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [isOpen]);

  if (!isOpen) return null;

  const selected = tiers.find((tier) => tier.tier_key === selectedTier);
  const amount = selectedInterval === "annual" ? selected?.price_rwf_annual : selected?.price_rwf_monthly;
  const pending = billing?.institution?.paid_status === "payment_claimed";
  const paymentReady = Boolean(billing?.manual_payments_ready && selected && amount !== undefined && amount > 0 && !loading && !pending);

  async function copyToClipboard(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      showToast("Payment details copied.", "success");
    } catch {
      showToast("Unable to copy. Please select and copy the payment details.", "error");
    }
  }

  async function handleClaimSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submittingRef.current || !paymentReady) return;
    if (momoReference.trim().length < 2 || !payerName.trim()) {
      setError("Enter the transaction reference and the payer's name.");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await submitPaymentClaim({
        selected_tier: selectedTier,
        selected_interval: selectedInterval,
        momo_reference: momoReference.trim(),
        payer_name: payerName.trim(),
        note: note.trim() || undefined,
      });
      showToast("Payment notice received. Your billing status will update after administrator verification.", "success");
      await refreshBilling();
      onSuccessClaim?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit payment notice.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="payment-dialog-title"
      className="m-auto w-[calc(100%-2rem)] max-w-3xl max-h-[90vh] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/50"
      onCancel={(event) => { event.preventDefault(); if (!submitting) onClose(); }}
    >
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 id="payment-dialog-title" className="text-xl font-bold text-slate-900">Choose a plan and report payment</h2>
            <p className="mt-1 text-sm text-slate-600">Review the exact plan and billing period before sending payment.</p>
          </div>
          <button type="button" aria-label="Close payment dialog" disabled={submitting} onClick={onClose} className="btn btn-outline shrink-0 px-3">×</button>
        </div>

        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}{!tiers.length && <button type="button" onClick={() => setAttempt((value) => value + 1)} className="ml-3 underline">Retry</button>}</div>}
        {pending && <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Your payment notice is awaiting verification. Reference: <strong>{billing?.institution?.payment_claim_reference}</strong>. There is no need to submit it again.</div>}

        {loading ? <div role="status" aria-label="Loading plan options"><CardSkeleton /></div> : tiers.length > 0 && (
          <fieldset disabled={submitting || pending} className="space-y-4 disabled:opacity-70">
            <legend className="sr-only">Plan and billing period</legend>
            <div className="flex justify-center gap-2">
              {(["monthly", "annual"] as const).map((interval) => (
                <button key={interval} type="button" aria-pressed={selectedInterval === interval} onClick={() => setSelectedInterval(interval)} className={`rounded-lg border px-4 py-2 text-sm font-semibold ${selectedInterval === interval ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 text-slate-600"}`}>
                  {interval === "annual" ? "Annual" : "Monthly"}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {tiers.map((tier) => {
                const price = selectedInterval === "annual" ? tier.price_rwf_annual : tier.price_rwf_monthly;
                const quota = selectedInterval === "annual" ? tier.doc_quota_annual : tier.doc_quota_monthly;
                return (
                  <label key={tier.tier_key} className={`cursor-pointer rounded-xl border-2 p-4 ${selectedTier === tier.tier_key ? "border-brand-600 bg-brand-50/40" : "border-slate-200"}`}>
                    <span className="flex items-center justify-between gap-2 font-bold text-slate-900">{tier.name}<input type="radio" name="payment-plan" value={tier.tier_key} checked={selectedTier === tier.tier_key} disabled={price === undefined} onChange={() => setSelectedTier(tier.tier_key)} className="accent-brand-600" /></span>
                    <span className="mt-2 block text-xs text-slate-600">{tier.description}</span>
                    <span className="mt-4 block text-lg font-bold text-slate-900">{price === undefined ? "Unavailable" : `${price.toLocaleString()} RWF`}</span>
                    <span className="block text-xs text-slate-500">per {selectedInterval === "annual" ? "year" : "month"}</span>
                    {quota !== undefined && <span className="mt-3 block text-xs text-slate-600">{quota.toLocaleString()} documents / {selectedInterval === "annual" ? "year" : "month"}</span>}
                    <span className="mt-1 block text-xs text-slate-500">{tier.overage_per_doc_rwf.toLocaleString()} RWF per extra document</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {!loading && tiers.length > 0 && !pending && (
          <div className="space-y-4 border-t border-slate-200 pt-4">
            {!billing?.manual_payments_ready ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Payment instructions are not available yet. Please contact support to request payment details before sending money.</div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold text-slate-900">Payment details</h3><strong className="text-lg text-brand-700">{amount === undefined ? "Select an available billing period" : `${amount.toLocaleString()} RWF`}</strong></div>
                <p className="text-xs text-slate-600">{selected?.name} · {selectedInterval === "annual" ? "Annual payment" : "Monthly payment"}</p>
                {billing.manual_payment_recipient && <p className="text-sm text-slate-700">Recipient: <strong>{billing.manual_payment_recipient}</strong></p>}
                {[["Mobile money", billing.manual_payment_number], ["Bank account", billing.manual_payment_bank_account]].map(([label, value]) => value ? <div key={label} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm"><span>{label}: <strong className="font-mono">{value}</strong></span><button type="button" onClick={() => void copyToClipboard(value)} className="font-semibold text-brand-700 underline" aria-label={`Copy ${label}`}>Copy</button></div> : null)}
                {billing.manual_payment_instructions && <p className="whitespace-pre-line text-sm text-slate-700">{billing.manual_payment_instructions}</p>}
                {!showClaimForm && <button type="button" disabled={!paymentReady} onClick={() => setShowClaimForm(true)} className="btn btn-primary w-full text-sm">I have paid — submit payment notice</button>}
              </div>
            )}

            {showClaimForm && paymentReady && (
              <form onSubmit={(event) => void handleClaimSubmit(event)} className="rounded-xl border border-slate-200 p-4 space-y-4">
                <h3 className="font-bold text-slate-900">Report your completed payment</h3>
                <fieldset disabled={submitting} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs font-semibold text-slate-700">Transaction reference <input autoFocus required minLength={2} maxLength={100} value={momoReference} onChange={(event) => setMomoReference(event.target.value)} className="input mt-1 w-full font-mono" /></label>
                    <label className="block text-xs font-semibold text-slate-700">Payer name <input required maxLength={150} value={payerName} onChange={(event) => setPayerName(event.target.value)} className="input mt-1 w-full" /></label>
                  </div>
                  <label className="block text-xs font-semibold text-slate-700">Notes (optional) <textarea maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} className="input mt-1 w-full" rows={2} /></label>
                </fieldset>
                <p className="text-xs text-slate-600">An administrator verifies the transaction before activating your paid period. This page checks for updates automatically.</p>
                <div className="flex justify-end gap-2"><button type="button" disabled={submitting} onClick={() => setShowClaimForm(false)} className="btn btn-outline text-xs">Back</button><SubmitButton label="Submit payment notice" loadingLabel="Submitting..." isLoading={submitting} className="text-xs" /></div>
              </form>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}

"use client";

import { useEffect, useState } from "react";
import PageHeader from "@/components/PageHeader";
import AssignPlanModal from "@/components/admin/AssignPlanModal";
import PaymentSetupNotice from "@/components/admin/PaymentSetupNotice";
import PlanCatalogEditor from "@/components/admin/PlanCatalogEditor";
import { TableSkeleton } from "@/components/Skeleton";
import {
  confirmAdminPayment,
  listAdminInstitutionPayments,
  pauseAdminTrial,
  resumeAdminTrial,
  type AdminPaymentInstitutionItem,
} from "@/lib/services/admin";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";
import { showToast } from "@/lib/toast";

export type AdminPaymentInstitutionWithClaim = AdminPaymentInstitutionItem & {
  payment_claim_reference?: string | null;
  payment_claim_note?: string | null;
  payment_claim_submitted_at?: string | null;
  payment_rejection_reason?: string | null;
};

export default function AdminBillingTab() {
  const [institutions, setInstitutions] = useState<AdminPaymentInstitutionWithClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");

  const [confirmModal, setConfirmModal] = useState<{
    institution: AdminPaymentInstitutionWithClaim;
    momoReference: string;
    paymentMethod: string;
    notes: string;
  } | null>(null);

  const [rejectModal, setRejectModal] = useState<{
    institution: AdminPaymentInstitutionWithClaim;
    reason: string;
  } | null>(null);

  const [extendModal, setExtendModal] = useState<{
    institution: AdminPaymentInstitutionWithClaim;
    extraDays: number;
    reason: string;
  } | null>(null);

  async function handleExtendTrialSubmit() {
    if (!extendModal || submitting) return;
    if (extendModal.extraDays <= 0 || extendModal.extraDays > 365) {
      showToast("Please enter a valid number of days between 1 and 365.", "error");
      return;
    }
    if (!extendModal.reason.trim()) {
      showToast("Please enter a mandatory justification reason for the extension.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const { extendAdminTrial } = await import("@/lib/services/admin");
      await extendAdminTrial(extendModal.institution.id, extendModal.extraDays, extendModal.reason.trim());
      showToast(
        `Successfully added ${extendModal.extraDays} day${extendModal.extraDays > 1 ? "s" : ""} to ${extendModal.institution.name}'s free trial. The extension has been added on top of remaining days.`,
        "success"
      );
      setExtendModal(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to extend trial. Please verify the entered days.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  const [submitting, setSubmitting] = useState(false);
  const [assignFor, setAssignFor] = useState<AdminPaymentInstitutionWithClaim | null>(null);

  async function loadData() {
    setLoading(true);
    setLoadError("");
    try {
      const items = await listAdminInstitutionPayments();
      setInstitutions(items as AdminPaymentInstitutionWithClaim[]);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load payment records");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  async function handleConfirmPayment() {
    if (!confirmModal || submitting) return;
    if (!confirmModal.momoReference.trim()) {
      showToast("Please enter a MoMo transaction reference ID.", "error");
      return;
    }
    setSubmitting(true);
    try {
      await confirmAdminPayment({
        institution_id: confirmModal.institution.id,
        momo_transaction_reference: confirmModal.momoReference.trim(),
        payment_method: confirmModal.paymentMethod,
        notes: confirmModal.notes.trim() || undefined,
      });
      showToast(`Payment confirmed for ${confirmModal.institution.name}. Account is now Active Paid!`, "success");
      setConfirmModal(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to confirm payment", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRejectClaim() {
    if (!rejectModal || submitting) return;
    if (!rejectModal.reason.trim()) {
      showToast("Please provide a rejection reason.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<unknown>>("/admin/payments/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institution_id: rejectModal.institution.id,
          rejection_reason: rejectModal.reason.trim(),
        }),
      });
      if (!res.success) throw new Error(res.error?.message || "Rejection failed");
      showToast(`Claim rejected for ${rejectModal.institution.name}.`, "info");
      setRejectModal(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to reject claim", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTogglePause(inst: AdminPaymentInstitutionWithClaim) {
    if (submitting) return;
    setSubmitting(true);
    try {
      if (inst.trial_paused) {
        await resumeAdminTrial(inst.id);
        showToast(`Trial resumed for ${inst.name}.`, "success");
      } else {
        await pauseAdminTrial(inst.id);
        showToast(`Trial paused for ${inst.name}.`, "info");
      }
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to toggle trial pause state", "error");
    } finally {
      setSubmitting(false);
    }
  }

  const pendingClaims = institutions.filter((inst) => inst.paid_status === "payment_claimed");
  
  const filtered = institutions.filter((inst) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      inst.name.toLowerCase().includes(q) ||
      inst.code.toLowerCase().includes(q) ||
      inst.official_email.toLowerCase().includes(q) ||
      (inst.momo_transaction_reference || "").toLowerCase().includes(q) ||
      (inst.payment_claim_reference || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-8">
      <PageHeader as="h2"
        title="Payment & Trial Administration Console"
        subtitle="Verify self-reported MoMo payments, manage trial quotas, and review billing invoices."
      />
      <PaymentSetupNotice />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {loadError && <p role="alert" className="text-sm text-red-700">{loadError}</p>}
        <button type="button" className="btn btn-outline text-xs" disabled={loading || submitting} onClick={() => void loadData()}>{loading ? "Refreshing…" : "Refresh payments"}</button>
      </div>

      {/* Metric Summary Overview */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Institutions</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{institutions.length}</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs font-semibold text-amber-700 uppercase tracking-wider">Claims Pending Verification</p>
          <p className="mt-1 text-2xl font-bold text-amber-900">{pendingClaims.length}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Active Paid</p>
          <p className="mt-1 text-2xl font-bold text-emerald-900">
            {institutions.filter((i) => i.billing_status === "active_paid").length}
          </p>
        </div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
          <p className="text-xs font-semibold text-blue-700 uppercase tracking-wider">Trial / Expired</p>
          <p className="mt-1 text-2xl font-bold text-blue-900">
            {institutions.filter((i) => i.billing_status === "trial" || i.billing_status === "expired").length}
          </p>
        </div>
      </div>

      <PlanCatalogEditor />

      {/* Awaiting Verification Queue Section */}
      {pendingClaims.length > 0 && (
        <div className="rounded-lg border-2 border-amber-400 bg-amber-50/40 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-3 w-3 rounded-full bg-amber-500 animate-ping" />
              <h3 className="text-base font-bold text-amber-950">
                Payment Claims Awaiting Admin Verification ({pendingClaims.length})
              </h3>
            </div>
            <span className="text-xs text-amber-800 font-medium">Verify MoMo reference before confirming unlock</span>
          </div>

          <div className="space-y-3">
            {pendingClaims.map((inst) => (
              <div key={inst.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-amber-200 bg-white p-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-sm">{inst.name}</span>
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-bold text-brand-800 uppercase">
                      {inst.selected_tier} Tier
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 space-x-3">
                    <span>Self-reported MoMo Ref: <strong className="font-mono text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">{inst.payment_claim_reference || "N/A"}</strong></span>
                    {inst.payment_claim_payer_name && (
                      <span>Payer Name: <strong className="text-brand-900">{inst.payment_claim_payer_name}</strong></span>
                    )}
                    {inst.payment_claim_submitted_at && (
                      <span className="text-slate-400">
                        Submitted {new Date(inst.payment_claim_submitted_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {inst.payment_claim_note && (
                    <p className="text-xs text-slate-500 italic">Note: "{inst.payment_claim_note}"</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    className="btn btn-primary text-xs py-1.5 px-3"
                    onClick={() =>
                      setConfirmModal({
                        institution: inst,
                        momoReference: inst.payment_claim_reference || "",
                        paymentMethod: "momo_personal",
                        notes: inst.payment_claim_note || "",
                      })
                    }
                  >
                    Confirm Payment & Unlock →
                  </button>
                  <button
                    className="btn btn-outline text-xs py-1.5 text-red-600 border-red-200 hover:bg-red-50"
                    onClick={() => setRejectModal({ institution: inst, reason: "" })}
                  >
                    Reject Claim
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Institutions Table */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="text"
            className="input max-w-sm text-xs"
            placeholder="Search by name, code, email, or MoMo reference..."
            aria-label="Search payments"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-xs text-slate-500">
            Showing {filtered.length} of {institutions.length} institutions
          </span>
        </div>

        {loading ? (
          <TableSkeleton rows={5} />
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
            No institution billing records found.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-xs">
            <table className="table-stack min-w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                <tr>
                  <th className="py-3 px-3">Institution</th>
                  <th className="py-3 px-3">Selected Tier</th>
                  <th className="py-3 px-3">Trial Usage / Quota</th>
                  <th className="py-3 px-3">Billing Status</th>
                  <th className="py-3 px-3">Paid Status</th>
                  <th className="py-3 px-3">MoMo Reference</th>
                  <th className="py-3 px-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((inst) => (
                  <tr key={inst.id} className="hover:bg-slate-50/60 transition-colors">
                    <td data-label="Institution" className="py-3 px-3">
                      <p className="font-bold text-slate-900">{inst.name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{inst.code}</p>
                      <p className="break-all font-mono text-[11px] text-slate-500">{inst.official_email}</p>
                    </td>
                    <td data-label="Selected tier" className="py-3 px-3 font-semibold uppercase text-brand-700">{inst.selected_tier}</td>
                    <td data-label="Trial usage" className="py-3 px-3">
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span>{inst.docs_issued_count} / {inst.trial_doc_quota} docs</span>
                          <span>{inst.days_remaining !== null ? `${inst.days_remaining} days left` : "Ended"}</span>
                        </div>
                        <div className="h-1.5 w-32 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              inst.docs_issued_count >= inst.trial_doc_quota ? "bg-red-500" : "bg-brand-600"
                            }`}
                            style={{
                              width: `${Math.min(100, (inst.docs_issued_count / (inst.trial_doc_quota || 150)) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td data-label="Billing status" className="py-3 px-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          inst.billing_status === "active_paid"
                            ? "bg-emerald-100 text-emerald-800"
                            : inst.billing_status === "paused"
                            ? "bg-amber-100 text-amber-800"
                            : inst.billing_status === "expired"
                            ? "bg-red-100 text-red-800"
                            : "bg-blue-100 text-blue-800"
                        }`}
                      >
                        {inst.billing_status.toUpperCase()}
                      </span>
                    </td>
                    <td data-label="Paid status" className="py-3 px-3 font-semibold">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          inst.paid_status === "paid"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : inst.paid_status === "payment_claimed"
                            ? "bg-amber-100 text-amber-900 border border-amber-300"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {inst.paid_status.toUpperCase()}
                      </span>
                    </td>
                    <td data-label="MoMo reference" className="py-3 px-3 font-mono font-medium text-slate-700">
                      {inst.momo_transaction_reference || inst.payment_claim_reference || (
                        <span className="text-slate-400 font-sans italic">—</span>
                      )}
                    </td>
                    <td data-label="" className="py-3 px-3 align-top">
                      {/* One clear main action, then the rest in an even grid, so nothing wraps into a staircase. */}
                      <div className="flex w-full flex-col gap-2 md:min-w-[15rem]">
                        <button
                          className={`btn w-full whitespace-nowrap px-3 py-2 text-xs ${
                            inst.paid_status === "paid" ? "btn-outline" : "btn-primary"
                          }`}
                          onClick={() =>
                            setConfirmModal({
                              institution: inst,
                              momoReference: inst.momo_transaction_reference || inst.payment_claim_reference || "",
                              paymentMethod: inst.payment_method || "momo_personal",
                              notes: inst.payment_claim_note || "",
                            })
                          }
                        >
                          {inst.paid_status === "payment_claimed"
                            ? "Verify & confirm payment"
                            : inst.paid_status === "paid"
                            ? "Update payment"
                            : "Mark as paid"}
                        </button>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            className="btn btn-outline whitespace-nowrap px-2 py-1.5 text-xs text-slate-700"
                            disabled={submitting || inst.billing_status === "active_paid"}
                            onClick={() => void handleTogglePause(inst)}
                          >
                            {inst.trial_paused ? "Resume" : "Pause"}
                          </button>
                          <button
                            className="btn btn-outline whitespace-nowrap px-2 py-1.5 text-xs text-brand-700"
                            disabled={submitting || inst.billing_status === "active_paid"}
                            onClick={() => setExtendModal({ institution: inst, extraDays: 14, reason: "" })}
                          >
                            Extend trial
                          </button>
                          <button
                            className="btn btn-outline whitespace-nowrap px-2 py-1.5 text-xs text-slate-700"
                            disabled={submitting}
                            onClick={() => setAssignFor(inst)}
                          >
                            Change plan
                          </button>
                          <a
                            href={`/api/v1/admin/payments/institutions/${inst.id}/invoice`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-outline whitespace-nowrap px-2 py-1.5 text-xs text-slate-700"
                          >
                            Invoice ↗
                          </a>
                        </div>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {assignFor && (
        <AssignPlanModal
          institution={assignFor}
          onClose={() => setAssignFor(null)}
          onDone={() => {
            setAssignFor(null);
            void loadData();
          }}
        />
      )}

      {/* Confirm Payment Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Confirm Payment — {confirmModal.institution.name}
            </h3>
            <p className="text-xs text-slate-600">
              Entering the confirmed MTN MoMo Pay reference ID will set status to <strong>Active Paid</strong> and <strong>immediately unblock document issuance</strong>.
            </p>

            <div className="space-y-3">
              <div>
                <label htmlFor="field-payment-method" className="block text-xs font-semibold text-slate-700 mb-1">Payment Method</label>
                <select id="field-payment-method"
                  className="input text-xs w-full"
                  value={confirmModal.paymentMethod}
                  onChange={(e) => setConfirmModal({ ...confirmModal, paymentMethod: e.target.value })}
                >
                  <option value="momo_personal">Personal MoMo Pay</option>
                  <option value="bank_transfer">Direct Bank Transfer</option>
                  <option value="other">Other Settlement / RTB Order</option>
                </select>
              </div>

              <div>
                <label htmlFor="field-momo-transaction-reference-id" className="block text-xs font-semibold text-slate-700 mb-1">
                  MoMo Transaction Reference ID *
                </label>
                <input id="field-momo-transaction-reference-id"
                  type="text"
                  className="input text-xs w-full font-mono"
                  placeholder="e.g. TRX-9048102381"
                  value={confirmModal.momoReference}
                  onChange={(e) => setConfirmModal({ ...confirmModal, momoReference: e.target.value })}
                />
              </div>

              <div>
                <label htmlFor="field-verification-notes" className="block text-xs font-semibold text-slate-700 mb-1">Verification Notes</label>
                <textarea id="field-verification-notes"
                  className="input text-xs w-full h-16"
                  placeholder="e.g. MoMo statement verified on Sept 1..."
                  value={confirmModal.notes}
                  onChange={(e) => setConfirmModal({ ...confirmModal, notes: e.target.value })}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                className="btn btn-outline text-xs"
                disabled={submitting}
                onClick={() => setConfirmModal(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary text-xs"
                disabled={submitting}
                onClick={() => void handleConfirmPayment()}
              >
                {submitting ? "Confirming..." : "Confirm & Unlock Account"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Payment Claim Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg space-y-4 border border-red-200">
            <h3 className="text-base font-bold text-red-950">
              Reject Payment Claim — {rejectModal.institution.name}
            </h3>
            <p className="text-xs text-slate-600">
              Provide a reason for rejection (e.g. reference not found in MoMo statement). Status will return to <strong>unpaid</strong> and the institution will be notified.
            </p>

            <div>
              <label htmlFor="field-rejection-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                Rejection Reason *
              </label>
              <textarea id="field-rejection-reason"
                required
                className="input text-xs w-full h-20"
                placeholder="e.g. MoMo transaction reference TRX-9048102381 was not found in statement..."
                value={rejectModal.reason}
                onChange={(e) => setRejectModal({ ...rejectModal, reason: e.target.value })}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                className="btn btn-outline text-xs"
                disabled={submitting}
                onClick={() => setRejectModal(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary bg-red-600 hover:bg-red-700 text-xs border-none"
                disabled={submitting}
                onClick={() => void handleRejectClaim()}
              >
                {submitting ? "Rejecting..." : "Reject Claim"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Discretionary Trial Extension Modal */}
      {extendModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-lg space-y-4 border border-brand-200">
            <h3 className="text-base font-bold text-brand-950">
              Extend Free Trial — {extendModal.institution.name}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Grant a discretionary trial extension for a specified number of days with a mandatory audit reason.
              {extendModal.institution.trial_end_date ? (
                <span className="block mt-1.5 rounded-lg bg-emerald-50 p-2 text-emerald-800 border border-emerald-200">
                  Current trial end date: <strong>{new Date(extendModal.institution.trial_end_date).toLocaleDateString()}</strong>. The extra days you enter will be added directly on top of the remaining days.
                </span>
              ) : (
                <span className="block mt-1.5 text-slate-500">
                  The institution currently has no active trial end date. The extra days will start from today.
                </span>
              )}
            </p>

            <div className="space-y-3">
              <div>
                <label htmlFor="field-extra-days-to-add-1-365" className="block text-xs font-semibold text-slate-700 mb-1">
                  Extra Days to Add (1 - 365) *
                </label>
                <input id="field-extra-days-to-add-1-365"
                  type="number"
                  min={1}
                  max={365}
                  className="input text-xs w-full"
                  value={extendModal.extraDays}
                  onChange={(e) => setExtendModal({ ...extendModal, extraDays: parseInt(e.target.value) || 0 })}
                />
              </div>

              <div>
                <label htmlFor="field-justification-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                  Justification Reason *
                </label>
                <textarea id="field-justification-reason"
                  required
                  className="input text-xs w-full h-20"
                  placeholder="e.g. Granted 14 extra trial days as goodwill while MINEDUC accreditation verification is finalized..."
                  value={extendModal.reason}
                  onChange={(e) => setExtendModal({ ...extendModal, reason: e.target.value })}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                className="btn btn-outline text-xs"
                disabled={submitting}
                onClick={() => setExtendModal(null)}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary text-xs"
                disabled={submitting}
                onClick={() => void handleExtendTrialSubmit()}
              >
                {submitting ? "Extending..." : "Grant Extension"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { adminAssignPlan } from "@/lib/services/billing";
import { showToast } from "@/lib/toast";

type AssignPlanModalProps = {
  institution: { id: string; name: string };
  onClose: () => void;
  onDone: () => void;
};

/** Put an institution on any plan by hand: free (with a reason) or as if it had paid. */
export default function AssignPlanModal({ institution, onClose, onDone }: AssignPlanModalProps) {
  const [plan, setPlan] = useState("starter");
  const [free, setFree] = useState(true);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (free && !reason.trim()) {
      showToast("Say why this plan is free, so the record is clear later.", "error");
      return;
    }
    setBusy(true);
    try {
      await adminAssignPlan(institution.id, { plan_slug: plan, is_comped: free, comp_reason: free ? reason.trim() : undefined });
      showToast(`${institution.name} is now on the ${plan} plan.`, "success");
      onDone();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not change the plan.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <h3 className="text-base font-bold text-slate-900">Change plan: {institution.name}</h3>
        <label className="block text-xs font-semibold text-slate-700">
          Plan
          <select className="input mt-1 w-full text-sm" value={plan} onChange={(e) => setPlan(e.target.value)}>
            <option value="starter">Starter</option>
            <option value="growth">Growth</option>
            <option value="institutional">Institutional</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={free} onChange={(e) => setFree(e.target.checked)} />
          Give it free (no payment, never expires)
        </label>
        {free ? (
          <label className="block text-xs font-semibold text-slate-700">
            Reason (recorded)
            <textarea className="input mt-1 h-20 w-full text-sm" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Pilot partner for 2026" />
          </label>
        ) : (
          <p className="text-xs text-slate-500">
            The plan starts now for 30 days and then ends by itself, the same as a confirmed payment. Use &quot;Mark Paid&quot; instead if you have a payment reference.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-outline text-xs" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary text-xs" disabled={busy} onClick={() => void submit()}>{busy ? "Saving…" : "Change plan"}</button>
        </div>
      </div>
    </div>
  );
}

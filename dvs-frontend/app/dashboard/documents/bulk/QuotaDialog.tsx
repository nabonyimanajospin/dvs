"use client";

import Link from "next/link";
import type { DocumentAllowance } from "@/lib/services/documents";
import BulkDialog from "./BulkDialog";

type QuotaDialogProps = {
  allowance: DocumentAllowance;
  needed: number;
  canManageBilling: boolean;
  onKeepFirst: (count: number) => void;
  onBackToMatching: () => void;
  onClose: () => void;
};

/**
 * Shown when "Generate" is pressed for more documents than the plan or trial allows. Nothing has been
 * issued; the batch, the matches and the preview are all still here.
 */
export default function QuotaDialog({ allowance, needed, canManageBilling, onKeepFirst, onBackToMatching, onClose }: QuotaDialogProps) {
  const remaining = allowance.remaining ?? 0;
  const over = Math.max(needed - remaining, 0);
  const planName = allowance.plan_name || (allowance.kind === "trial" ? "Free trial" : "plan");

  return (
    <BulkDialog
      title={allowance.blocked ? "You can't issue documents right now" : "Not enough documents left for this batch"}
      onClose={onClose}
      actions={<button type="button" className="btn btn-outline" onClick={onClose}>Close</button>}
    >
      <div className="space-y-4 text-sm text-slate-700">
        <p>
          This batch has <strong className="text-slate-900">{needed} document{needed === 1 ? "" : "s"}</strong>
          {allowance.limit !== null ? (
            <>
              , but your <strong className="text-slate-900">{planName}</strong> has{" "}
              <strong className="text-slate-900">{remaining} left</strong> ({allowance.used} of {allowance.limit} used
              {typeof allowance.days_left === "number" ? `, ${allowance.days_left} day${allowance.days_left === 1 ? "" : "s"} until it ends` : ""}).
            </>
          ) : (
            "."
          )}
        </p>
        {allowance.blocked && allowance.blocked_reason && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">{allowance.blocked_reason}</p>
        )}
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-900">
          Nothing has been issued, and your matches and preview are kept. Verification of documents you already issued is not affected.
        </p>

        <div className="space-y-2">
          <p className="font-semibold text-slate-900">What you can do</p>
          {!allowance.blocked && remaining > 0 && (
            <button type="button" className="btn btn-primary w-full justify-start text-left" onClick={() => onKeepFirst(remaining)}>
              Issue the first {remaining} now, and leave out the other {over}
              <span className="ml-1 text-xs font-normal opacity-80">(you can put them back later)</span>
            </button>
          )}
          <button type="button" className="btn btn-outline w-full justify-start text-left" onClick={onBackToMatching}>
            Go back and choose which documents to leave out
          </button>
          {canManageBilling ? (
            <Link href="/dashboard/billing" className="btn btn-outline w-full justify-start text-left">
              See plans and upgrade, then come back to finish this batch
            </Link>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              Ask your institution administrator to upgrade the plan. As a registrar you can still submit these for approval once there is room.
            </p>
          )}
        </div>
      </div>
    </BulkDialog>
  );
}

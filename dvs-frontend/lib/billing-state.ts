import type { InstitutionBilling } from "@/lib/services/billing";

/** Display the institution's access and payment review states independently. */
export function getBillingState(billing: InstitutionBilling) {
  const institution = billing.institution;
  const isTrial = billing.plan.slug === "free";
  const trialUsed = institution?.docs_issued_count ?? billing.usage.documents_total;
  const trialLimit = institution?.trial_doc_quota ?? billing.plan.document_limit_monthly;
  const quotaExceeded = isTrial && trialLimit !== null && trialUsed >= trialLimit;
  const paused = institution?.trial_paused === true || institution?.billing_status === "paused";
  const periodEnded = billing.subscription.expires && billing.subscription.days_remaining === 0;
  const expired = !paused && (
    institution?.billing_status === "expired" ||
    ["past_due", "cancelled", "expired"].includes(billing.subscription.status) ||
    periodEnded || quotaExceeded
  );
  const pending = institution?.paid_status === "payment_claimed";
  const rejection = pending ? null : institution?.payment_rejection_reason || null;
  const activePaid = billing.is_on_paid_plan && !expired && !paused;
  const label = paused ? "Trial paused" : expired ? "Expired" : billing.is_comped_paid ? "Granted" : activePaid ? "Active" : "Trial";

  return { isTrial, trialUsed, trialLimit, quotaExceeded, paused, expired, pending, rejection, activePaid, label };
}

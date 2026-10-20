"use client";

import { useEffect, useState } from "react";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

type Setup = {
  manual_payments_ready: boolean;
  card_payments_ready: boolean;
  invoices_ready: boolean;
  missing: { setting: string; what: string }[];
};

/**
 * Institutions only ever see "payment instructions are not available yet". This tells the platform administrator why,
 * in the server's own words (setting names, never values), so it can be fixed in the server's .env file.
 */
export default function PaymentSetupNotice() {
  const [setup, setSetup] = useState<Setup | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetchWithAuth<ApiEnvelope<Setup>>("/admin/billing/payment-setup")
      .then((res) => { if (!cancelled && res.success) setSetup(res.data); })
      .catch(() => { /* the rest of the tab still works */ });
    return () => { cancelled = true; };
  }, []);

  if (!setup) return null;
  if (setup.missing.length === 0) {
    return (
      <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        Payments are set up: institutions can see how to pay{setup.card_payments_ready ? ", including by card" : ""}, and invoices are on.
      </p>
    );
  }
  return (
    <section aria-label="Payment setup" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <h3 className="font-bold">
        {setup.manual_payments_ready ? "Payments work; one more thing is needed for invoices" : "Institutions cannot be shown how to pay yet"}
      </h3>
      <p className="mt-1">
        Add the following to the server&apos;s <code className="rounded bg-white/70 px-1">.env</code> file (in the backend folder), then restart the backend:
      </p>
      <ul className="mt-2 space-y-1">
        {setup.missing.map((item) => (
          <li key={item.setting}>
            <code className="rounded bg-white/70 px-1 font-semibold">{item.setting}</code> — {item.what}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-amber-900/80">
        Example: <code className="rounded bg-white/70 px-1">BILLING_COMPANY_NAME=Your Company Ltd</code>. Until this is done, an institution that tries to upgrade sees
        &ldquo;Payment instructions are not available yet&rdquo; and cannot pay.
      </p>
    </section>
  );
}

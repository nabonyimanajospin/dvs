"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getInstitutionBilling, type InstitutionBilling } from "@/lib/services/billing";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";

type BillingContextValue = {
  billing: InstitutionBilling | null;
  loading: boolean;
  error: string | null;
  refreshBilling: () => Promise<void>;
};

const BillingContext = createContext<BillingContextValue | null>(null);

export function BillingProvider({ children }: { children: ReactNode }) {
  const { user } = useDashboardAuth();
  const enabled = getEffectiveRole(user) === "institution_admin" && user.terms_agreed && !user.must_change_password;
  const owner = enabled ? `${user.id}:${user.institution_id}` : null;
  const [snapshot, setSnapshot] = useState<{ owner: string; billing: InstitutionBilling } | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef<{ owner: string; controller: AbortController; promise: Promise<void> } | null>(null);

  const refreshBilling = useCallback((): Promise<void> => {
    if (!owner) return Promise.resolve();
    if (requestRef.current?.owner === owner) return requestRef.current.promise;
    requestRef.current?.controller.abort();
    const controller = new AbortController();
    setLoading(true);
    const promise = getInstitutionBilling(controller.signal)
      .then((billing) => {
        if (controller.signal.aborted) return;
        setSnapshot({ owner, billing });
        setError(null);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load billing.");
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        requestRef.current = null;
        setLoading(false);
      });
    requestRef.current = { owner, controller, promise };
    return promise;
  }, [owner]);

  useEffect(() => {
    setError(null);
    setLoading(Boolean(owner));
    void refreshBilling();
    return () => {
      requestRef.current?.controller.abort();
      requestRef.current = null;
    };
  }, [owner, refreshBilling]);

  const billing = snapshot?.owner === owner ? snapshot.billing : null;
  const pending = billing?.institution?.paid_status === "payment_claimed";
  useEffect(() => {
    if (!owner) return;
    const refreshVisible = () => {
      if (document.visibilityState === "visible") void refreshBilling();
    };
    document.addEventListener("visibilitychange", refreshVisible);
    window.addEventListener("focus", refreshVisible);
    window.addEventListener("online", refreshVisible);
    // Refresh pending notices promptly when an administrator confirms or rejects them.
    const timer = window.setInterval(refreshVisible, pending ? 15_000 : 60_000);
    return () => {
      document.removeEventListener("visibilitychange", refreshVisible);
      window.removeEventListener("focus", refreshVisible);
      window.removeEventListener("online", refreshVisible);
      window.clearInterval(timer);
    };
  }, [owner, pending, refreshBilling]);

  return <BillingContext.Provider value={{ billing, loading, error, refreshBilling }}>{children}</BillingContext.Provider>;
}

export function useBilling(): BillingContextValue {
  const ctx = useContext(BillingContext);
  if (!ctx) throw new Error("useBilling must be used within BillingProvider");
  return ctx;
}

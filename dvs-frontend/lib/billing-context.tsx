"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getInstitutionBilling, type InstitutionBilling } from "@/lib/services/billing";
import { useDashboardAuth } from "@/lib/dashboard-auth";

type BillingContextValue = {
  billing: InstitutionBilling | null;
  loading: boolean;
  refreshBilling: () => Promise<void>;
};

const BillingContext = createContext<BillingContextValue | null>(null);

export function BillingProvider({ children }: { children: ReactNode }) {
  const { user } = useDashboardAuth();
  const [billing, setBilling] = useState<InstitutionBilling | null>(null);
  const [loading, setLoading] = useState(false);
  const fetchedRef = useRef(false);

  const refreshBilling = useCallback(async () => {
    if (user.role !== "institution_admin") return;
    setLoading(true);
    try {
      const data = await getInstitutionBilling();
      setBilling(data);
    } catch {
      // Ignore — individual consumers show their own error states
    } finally {
      setLoading(false);
    }
  }, [user.role]);

  useEffect(() => {
    if (user.role !== "institution_admin" || fetchedRef.current) return;
    fetchedRef.current = true;
    void refreshBilling();
  }, [user.role, refreshBilling]);

  // Refresh on tab focus — catches superadmin plan changes without polling
  useEffect(() => {
    if (user.role !== "institution_admin") return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshBilling();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [user.role, refreshBilling]);

  return (
    <BillingContext.Provider value={{ billing, loading, refreshBilling }}>
      {children}
    </BillingContext.Provider>
  );
}

export function useBilling(): BillingContextValue {
  const ctx = useContext(BillingContext);
  if (!ctx) throw new Error("useBilling must be used within BillingProvider");
  return ctx;
}

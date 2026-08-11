"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";

import { CardSkeleton } from "@/components/Skeleton";
import { subscribeToAuthState } from "@/lib/auth";
import { isSuperAdmin, fetchCurrentUserFresh, refreshCurrentUser, resolveCurrentUser, type CurrentUser } from "@/lib/services/auth";

type AdminAuthContextValue = {
  user: CurrentUser;
  refreshUser: () => Promise<CurrentUser | null>;
};

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

function AdminAuthShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const current = await refreshCurrentUser();
    setUser(current);
    return current;
  }, []);

  useEffect(() => {
    async function gate() {
      setLoading(true);
      const current = await resolveCurrentUser();
      if (!current) {
        router.replace(`/dvs-admin?next=${encodeURIComponent(pathname)}`);
        setLoading(false);
        return;
      }
      if (!isSuperAdmin(current.role)) {
        router.replace("/dashboard");
        setLoading(false);
        return;
      }
      setUser(current);
      setLoading(false);
    }
    void gate();
  }, [pathname, router]);

  useEffect(() => {
    if (loading) return;

    return subscribeToAuthState(() => {
      void (async () => {
        const current = await fetchCurrentUserFresh();
        setUser(current);
      })();
    });
  }, [loading, refreshUser]);

  const value = useMemo(
    () => (user ? { user, refreshUser } : null),
    [user, refreshUser],
  );

  if (loading || !value) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-4xl space-y-4 py-8">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  return <AdminAuthShell>{children}</AdminAuthShell>;
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error("useAdminAuth must be used within AdminAuthProvider");
  return ctx;
}

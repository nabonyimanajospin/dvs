"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";

import { CardSkeleton } from "@/components/Skeleton";
import SessionRecovery from "@/components/auth/SessionRecovery";
import { isSuperAdmin, type CurrentUser } from "@/lib/services/auth";
import { useSessionUser } from "@/lib/session-user";

type AdminAuthContextValue = {
  user: CurrentUser;
  refreshUser: () => Promise<CurrentUser | null>;
};

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

function AdminAuthShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const { user, ready, sessionError, refreshUser } = useSessionUser();

  useEffect(() => {
    if (!ready || sessionError) return;
    if (!user) {
      router.replace(`/dvs-admin?next=${encodeURIComponent(pathnameRef.current)}`);
      return;
    }
    if (!isSuperAdmin(user.role)) {
      router.replace("/dashboard");
    }
  }, [user, ready, sessionError, router]);

  const value = useMemo(
    () => (user ? { user, refreshUser } : null),
    [user, refreshUser],
  );

  if (sessionError) return <SessionRecovery message={sessionError} />;

  if (!ready || !value || !isSuperAdmin(value.user.role)) {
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

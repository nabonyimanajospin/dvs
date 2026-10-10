"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";

import { CardSkeleton } from "@/components/Skeleton";
import SessionRecovery from "@/components/auth/SessionRecovery";
import { getDefaultRouteForRole, type CurrentUser } from "@/lib/services/auth";
import { useSessionUser } from "@/lib/session-user";

const INSTITUTION_ROLES = new Set<CurrentUser["role"]>([
  "institution_admin",
  "registrar",
  "auditor",
]);

type DashboardAuthContextValue = {
  user: CurrentUser;
  refreshUser: () => Promise<CurrentUser | null>;
};

const DashboardAuthContext = createContext<DashboardAuthContextValue | null>(null);

function isPasswordChangeExemptPath(pathname: string): boolean {
  return pathname.startsWith("/dashboard/change-password");
}

function isTermsExemptPath(pathname: string): boolean {
  return (
    pathname.startsWith("/dashboard/terms") ||
    pathname.startsWith("/dashboard/change-password")
  );
}

function applyGateRedirects(
  current: CurrentUser,
  pathname: string,
  router: ReturnType<typeof useRouter>,
): boolean {
  if (current.role === "super_admin") {
    router.replace("/admin");
    return false;
  }

  if (!INSTITUTION_ROLES.has(current.role)) {
    router.replace(getDefaultRouteForRole(current.role));
    return false;
  }

  if (current.must_change_password && !isPasswordChangeExemptPath(pathname)) {
    router.replace("/dashboard/change-password");
    return false;
  }

  if (
    current.role === "institution_admin" &&
    !current.terms_agreed &&
    !isTermsExemptPath(pathname)
  ) {
    router.replace("/dashboard/terms");
    return false;
  }

  return true;
}

function DashboardAuthShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const { user, ready, sessionError, refreshUser: refreshSession } = useSessionUser();

  useEffect(() => {
    if (!ready || sessionError) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(pathnameRef.current)}`);
      return;
    }
    applyGateRedirects(user, pathname, router);
  }, [user, ready, sessionError, pathname, router]);

  const refreshUser = useCallback(async (): Promise<CurrentUser | null> => {
    const current = await refreshSession();
    if (!current) {
      router.replace(`/login?next=${encodeURIComponent(pathnameRef.current)}`);
      return null;
    }
    return current;
  }, [refreshSession, router]);

  const value = useMemo(
    () => (user ? { user, refreshUser } : null),
    [user, refreshUser],
  );

  if (sessionError) return <SessionRecovery message={sessionError} />;

  if (!ready || !value || !INSTITUTION_ROLES.has(value.user.role)) {
    return (
      <div className="container-page py-10">
        <div className="mx-auto max-w-2xl space-y-4">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  return (
    <DashboardAuthContext.Provider value={value}>
      {children}
    </DashboardAuthContext.Provider>
  );
}

export function DashboardAuthProvider({ children }: { children: ReactNode }) {
  return <DashboardAuthShell>{children}</DashboardAuthShell>;
}

export function useDashboardAuth(): DashboardAuthContextValue {
  const ctx = useContext(DashboardAuthContext);
  if (!ctx) {
    throw new Error("useDashboardAuth must be used within the dashboard layout.");
  }
  return ctx;
}

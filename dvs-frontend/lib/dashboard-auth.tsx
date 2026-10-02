"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";

import { CardSkeleton } from "@/components/Skeleton";
import SessionRecovery from "@/components/auth/SessionRecovery";
import { subscribeToAuthState } from "@/lib/auth";
import {
  clearAuthCache,
  getCachedUser,
  getDefaultRouteForRole,
  refreshCurrentUser,
  resolveCurrentUser,
  type CurrentUser,
} from "@/lib/services/auth";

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

  const [user, setUser] = useState<CurrentUser | null>(() => getCachedUser());
  const [bootstrapping, setBootstrapping] = useState(() => getCachedUser() === null);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const seeded = getCachedUser();
      if (seeded) {
        setUser(seeded);
        setBootstrapping(false);
        // Validate in background without blocking the UI
        resolveCurrentUser()
          .then((current) => {
            if (cancelled) return;
            if (!current) {
              const next = encodeURIComponent(pathnameRef.current);
              router.replace(`/login?next=${next}`);
              return;
            }
            setUser(current);
          })
          .catch(() => {
            // Ignore network errors on background probe; cookie will be validated by the backend on next API call
          });
        return;
      }

      const current = await resolveCurrentUser();
      if (cancelled) return;

      if (!current) {
        setBootstrapping(false);
        const next = encodeURIComponent(pathnameRef.current);
        router.replace(`/login?next=${next}`);
        return;
      }

      setUser(current);
      setBootstrapping(false);
    }

    void bootstrap().catch((error) => {
      if (!cancelled) { setSessionError(error instanceof Error ? error.message : "Connection unavailable."); setBootstrapping(false); }
    });

    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (!user || bootstrapping) return;
    applyGateRedirects(user, pathname, router);
  }, [user, pathname, router, bootstrapping]);

  useEffect(() => {
    if (bootstrapping) return;

    return subscribeToAuthState(() => {
      const cached = getCachedUser();
      if (cached) {
        setUser(cached);
        setBootstrapping(false);
        return;
      }
      clearAuthCache();
      setUser(null);
      setBootstrapping(true);

      void (async () => {
        const current = await resolveCurrentUser({ force: true });
        if (!current) {
          router.replace(`/login?next=${encodeURIComponent(pathnameRef.current)}`);
          return;
        }
        setUser(current);
        setBootstrapping(false);
      })().catch((error) => { setSessionError(error instanceof Error ? error.message : "Connection unavailable."); setBootstrapping(false); });
    });
  }, [bootstrapping, router]);

  const refreshUser = useCallback(async (): Promise<CurrentUser | null> => {
    const current = await refreshCurrentUser();
    if (!current) {
      const next = encodeURIComponent(pathnameRef.current);
      router.replace(`/login?next=${next}`);
      return null;
    }
    setUser(current);
    setBootstrapping(false);
    return current;
  }, [router]);

  const value = useMemo(
    () => (user ? { user, refreshUser } : null),
    [user, refreshUser],
  );

  if (sessionError) return <SessionRecovery message={sessionError} />;

  if (bootstrapping || !value || !INSTITUTION_ROLES.has(value.user.role)) {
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

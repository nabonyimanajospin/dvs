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
  isSuperAdmin,
  refreshCurrentUser,
  resolveCurrentUser,
  type CurrentUser,
} from "@/lib/services/auth";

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

  const [user, setUser] = useState<CurrentUser | null>(() => getCachedUser());
  const [loading, setLoading] = useState(() => getCachedUser() === null);
  const [sessionError, setSessionError] = useState("");

  const refreshUser = useCallback(async () => {
    const current = await refreshCurrentUser();
    setUser(current);
    return current;
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const seeded = getCachedUser();
      if (seeded) {
        setUser(seeded);
        setLoading(false);
        // Still verify in background that the cached user is still valid,
        // but don't block the UI on it.
        resolveCurrentUser()
          .then((current) => {
            if (cancelled) return;
            if (!current) {
              router.replace(`/dvs-admin?next=${encodeURIComponent(pathnameRef.current)}`);
              return;
            }
            if (!isSuperAdmin(current.role)) {
              router.replace("/dashboard");
              return;
            }
            setUser(current);
          })
          .catch(() => {
            // Ignore network errors on background probe; the backend enforces RBAC on every API call
          });
        return;
      }

      const current = await resolveCurrentUser();
      if (cancelled) return;

      if (!current) {
        router.replace(`/dvs-admin?next=${encodeURIComponent(pathnameRef.current)}`);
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

    void bootstrap().catch((error) => {
      if (!cancelled) { setSessionError(error instanceof Error ? error.message : "Connection unavailable."); setLoading(false); }
    });

    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (loading) return;

    return subscribeToAuthState(() => {
      const cached = getCachedUser();
      if (cached && isSuperAdmin(cached.role)) {
        setUser(cached);
        setLoading(false);
        return;
      }
      clearAuthCache();
      setUser(null);
      setLoading(true);

      void (async () => {
        const current = await resolveCurrentUser({ force: true });
        if (!current || !isSuperAdmin(current.role)) {
          router.replace("/dvs-admin");
          return;
        }
        setUser(current);
        setLoading(false);
      })().catch((error) => { setSessionError(error instanceof Error ? error.message : "Connection unavailable."); setLoading(false); });
    });
  }, [loading, router]);

  const value = useMemo(
    () => (user ? { user, refreshUser } : null),
    [user, refreshUser],
  );

  if (sessionError) return <SessionRecovery message={sessionError} />;

  if (loading || !value || !isSuperAdmin(value.user.role)) {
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

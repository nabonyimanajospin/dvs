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

import { subscribeToAuthState } from "@/lib/auth";
import {
  clearAuthCache,
  getCachedUser,
  refreshCurrentUser,
  resolveCurrentUser,
  type CurrentUser,
} from "@/lib/services/auth";

type SessionUserContextValue = {
  user: CurrentUser | null;
  ready: boolean;
  sessionError: string;
  refreshUser: () => Promise<CurrentUser | null>;
  clearLocalUser: () => void;
};

const SessionUserContext = createContext<SessionUserContextValue | null>(null);

export function SessionUserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(() => getCachedUser());
  const [ready, setReady] = useState(() => getCachedUser() !== null);
  const [sessionError, setSessionError] = useState("");

  useEffect(() => {
    let cancelled = false;

    resolveCurrentUser()
      .then((current) => {
        if (cancelled) return;
        setUser(current);
        setReady(true);
        setSessionError("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setReady(true);
        if (!getCachedUser()) {
          setUser(null);
          setSessionError(error instanceof Error ? error.message : "Connection unavailable.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return subscribeToAuthState(() => {
      const cached = getCachedUser();
      setSessionError("");
      if (cached) {
        setUser(cached);
        setReady(true);
      }

      // The event means the session may have changed (for example it expired), so always
      // confirm with the server. A confirmed "signed out" removes the user; a network
      // problem keeps what is already on screen.
      void resolveCurrentUser({ force: true })
        .then((current) => {
          setUser(current);
          setReady(true);
        })
        .catch((error: unknown) => {
          setReady(true);
          if (!getCachedUser()) {
            setUser(null);
            setSessionError(error instanceof Error ? error.message : "Connection unavailable.");
          }
        });
    });
  }, []);

  const refreshUser = useCallback(async (): Promise<CurrentUser | null> => {
    try {
      const current = await refreshCurrentUser();
      setUser(current);
      setReady(true);
      setSessionError("");
      return current;
    } catch (error: unknown) {
      setReady(true);
      setSessionError(error instanceof Error ? error.message : "Connection unavailable.");
      return null;
    }
  }, []);

  const clearLocalUser = useCallback(() => {
    clearAuthCache();
    setUser(null);
    setReady(true);
    setSessionError("");
  }, []);

  const value = useMemo(
    () => ({ user, ready, sessionError, refreshUser, clearLocalUser }),
    [user, ready, sessionError, refreshUser, clearLocalUser],
  );

  return <SessionUserContext.Provider value={value}>{children}</SessionUserContext.Provider>;
}

export function useSessionUser(): SessionUserContextValue {
  const ctx = useContext(SessionUserContext);
  if (!ctx) {
    throw new Error("useSessionUser must be used within SessionUserProvider.");
  }
  return ctx;
}

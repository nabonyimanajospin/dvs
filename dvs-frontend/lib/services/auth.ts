import { apiFetch, apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import { clearAccessToken, notifyAuthStateChanged } from "@/lib/auth";
import type { ApiEnvelope } from "@/lib/api-types";
import { hasPermission } from "@/lib/permissions";

type LoginResult = {
  access_token?: string;
  refresh_token?: string;
  token_type: string;
  user?: {
    id: string;
    email: string;
    role: UserRole;
    institution_id: string | null;
    terms_agreed: boolean;
    must_change_password: boolean;
  };
};

export type UserRole = "super_admin" | "institution_admin" | "registrar" | "auditor";

export type CurrentUser = {
  id: string;
  email: string;
  role: UserRole;
  institution_id: string | null;
  terms_agreed: boolean;
  must_change_password: boolean;
};

let userCache: { user: CurrentUser | null; timestamp: number } | null = null;
let activeUserPromise: Promise<CurrentUser | null> | null = null;
/** Fresh cache — no network needed during navigation. */
const CACHE_TTL = 600_000; // 10 minutes
/** Stale-while-revalidate window — show cached user, refresh in background. */
const STALE_TTL = 1_200_000; // 20 minutes
const ANONYMOUS_CACHE_TTL = 300_000;

export function getCachedUser(): CurrentUser | null {
  if (!userCache) return null;
  const ttl = userCache.user ? CACHE_TTL : ANONYMOUS_CACHE_TTL;
  if (Date.now() - userCache.timestamp < ttl) {
    return userCache.user;
  }
  return null;
}

/** Lightweight session check — one request, no token-refresh chain on 401. */
async function probeSessionUser(): Promise<CurrentUser | null> {
  const controller = new AbortController();
  // 1.5 s is enough even on slow local networks; the 4 s default made the UI
  // feel sluggish after every cache expiry.
  const timeoutId = setTimeout(() => controller.abort(), 1_500);
  try {
    const res = await fetch(`${resolveApiBase()}/auth/me`, {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    });
    if (res.status === 401) {
      return null;
    }
    if (!res.ok) {
      return null;
    }
    const body = (await res.json()) as ApiEnvelope<CurrentUser>;
    if (!body.success) return null;
    return body.data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Drop cached /auth/me data. Call after login, logout, or any auth/profile mutation. */
export function clearAuthCache() {
  userCache = null;
  activeUserPromise = null;
}

/** Replace cache with a user object returned from login or a mutation endpoint. */
export function seedAuthCache(user: CurrentUser) {
  userCache = { user, timestamp: Date.now() };
}

/**
 * Fetch fresh /auth/me (clears cache). Does not broadcast auth-state events.
 * Use inside auth providers listening to those events to avoid refresh loops.
 */
export async function fetchCurrentUserFresh(): Promise<CurrentUser | null> {
  clearAuthCache();
  return resolveCurrentUser({ force: true });
}

/**
 * After password change, terms acceptance, role changes, etc.: fetch fresh /auth/me
 * and notify header/nav listeners. Prefer this in mutation handlers.
 */
export async function refreshCurrentUser(): Promise<CurrentUser | null> {
  const user = await fetchCurrentUserFresh();
  notifyAuthStateChanged();
  return user;
}

export function canRegisterDocuments(role: UserRole): boolean {
  return hasPermission(role, "register_documents");
}

export function isSuperAdmin(role: UserRole): boolean {
  return role === "super_admin";
}

export function getDefaultRouteForRole(role: UserRole): string {
  if (isSuperAdmin(role)) {
    return "/admin";
  }
  if (role === "institution_admin" || role === "registrar" || role === "auditor") {
    return "/dashboard";
  }
  return "/verify";
}

export async function loginUser(email: string, password: string): Promise<LoginResult> {
  const res = await apiFetch<ApiEnvelope<LoginResult>>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  if (!res.success) {
    throw new Error(res.error?.message || "Login failed");
  }

  // Tokens are set as httpOnly cookies by the backend — nothing to store in JS.
  // Seed the cache with the user already in the login response so that the very
  // first resolveCurrentUser() call (dashboard load, NavLinks mount) is instant.
  if (res.data.user) {
    seedAuthCache(res.data.user as CurrentUser);
  } else {
    clearAuthCache();
  }

  return res.data;
}

export async function loginWithGoogle(idToken: string): Promise<LoginResult> {
  const res = await apiFetch<ApiEnvelope<LoginResult>>("/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id_token: idToken }),
  });

  if (!res.success) {
    throw new Error(res.error?.message || "Google sign-in failed");
  }

  if (res.data.user) {
    seedAuthCache(res.data.user as CurrentUser);
  } else {
    clearAuthCache();
  }

  return res.data;
}

export async function getCurrentUser(): Promise<CurrentUser> {
  const res = await apiFetchWithAuth<ApiEnvelope<CurrentUser>>("/auth/me");

  if (!res.success) {
    throw new Error(res.error?.message || "Failed to load current user");
  }

  // Keep the cache warm whenever we actually hit /auth/me.
  userCache = { user: res.data, timestamp: Date.now() };
  return res.data;
}

export async function resolveCurrentUser(options?: { force?: boolean }): Promise<CurrentUser | null> {
  const force = options?.force ?? false;
  const now = Date.now();
  if (!force && userCache) {
    const age = now - userCache.timestamp;
    const ttl = userCache.user ? CACHE_TTL : ANONYMOUS_CACHE_TTL;
    if (age < ttl) {
      return userCache.user;
    }
    // Stale-while-revalidate: instant UI, background session check (server still enforces RBAC).
    if (userCache.user && age < STALE_TTL) {
      revalidateSessionInBackground();
      return userCache.user;
    }
  }

  if (force) {
    activeUserPromise = null;
  }

  if (activeUserPromise) {
    return activeUserPromise;
  }

  activeUserPromise = (async () => {
    try {
      const user = force ? await getCurrentUser() : await probeSessionUser();
      userCache = { user, timestamp: Date.now() };
      return user;
    } catch {
      clearAccessToken(undefined, false);
      userCache = { user: null, timestamp: Date.now() };
      return null;
    } finally {
      activeUserPromise = null;
    }
  })();

  return activeUserPromise;
}

function revalidateSessionInBackground() {
  if (activeUserPromise) return;
  activeUserPromise = (async () => {
    try {
      const user = await probeSessionUser();
      userCache = { user, timestamp: Date.now() };
      return user;
    } catch {
      return userCache?.user ?? null;
    } finally {
      activeUserPromise = null;
    }
  })();
}

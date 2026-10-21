import { ApiError, apiFetch, apiFetchWithAuth } from "@/lib/api";
import { notifyAuthStateChanged } from "@/lib/auth";
import type { ApiEnvelope } from "@/lib/api-types";
import { hasPermission } from "@/lib/permissions";

type LoginResult = {
  mfa_required?: boolean;
  mfa_challenge_token?: string;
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
    must_enroll_mfa?: boolean;
  };
};

export type UserRole = "super_admin" | "institution_admin" | "registrar" | "auditor";

export type CurrentUser = {
  id: string;
  email: string;
  role: UserRole;
  /** Authz role for the current session (includes active admin delegation). */
  effective_role?: UserRole;
  is_primary_admin?: boolean;
  delegation?: {
    id: string;
    expires_at: string;
    grantor_user_id: string;
  } | null;
  institution_id: string | null;
  plan_slug?: string | null;
  plan_name?: string | null;
  terms_agreed: boolean;
  must_change_password: boolean;
  mfa_enabled?: boolean;
  /** A platform administrator who must set up two-step sign-in before anything else (when the operator requires it). */
  must_enroll_mfa?: boolean;
};

/** Role used for dashboard nav and permission gates (delegation-aware). */
export function getEffectiveRole(user: Pick<CurrentUser, "role" | "effective_role">): UserRole {
  return user.effective_role ?? user.role;
}

let userCache: { user: CurrentUser | null; timestamp: number } | null = null;
let activeUserPromise: Promise<CurrentUser | null> | null = null;
let authGeneration = 0;
/** Fresh cache — no network needed during navigation. */
const CACHE_TTL = 600_000; // 10 minutes
/** Stale-while-revalidate window — show cached user, refresh in background. */
const STALE_TTL = 1_200_000; // 20 minutes
const ANONYMOUS_CACHE_TTL = 5_000;

export function getCachedUser(): CurrentUser | null {
  if (!userCache) return null;
  const ttl = userCache.user ? CACHE_TTL : ANONYMOUS_CACHE_TTL;
  if (Date.now() - userCache.timestamp < ttl) {
    return userCache.user;
  }
  return null;
}

/** Session checks share normal timeout and refresh handling with API requests. */
async function probeSessionUser(): Promise<CurrentUser | null> {
  try {
    return await getCurrentUser();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** Drop cached /auth/me data. Call after login, logout, or any auth/profile mutation. */
export function clearAuthCache() {
  authGeneration += 1;
  userCache = null;
  activeUserPromise = null;
}

/** Replace cache with a user object returned from login or a mutation endpoint. */
export function seedAuthCache(user: CurrentUser) {
  authGeneration += 1;
  activeUserPromise = null;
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

export async function verifyMfaLogin(challenge: string, code: string): Promise<CurrentUser> {
  const res = await apiFetch<ApiEnvelope<LoginResult>>("/auth/mfa/verify", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mfa_challenge_token: challenge, code: code.trim() }),
  });
  if (!res.success || !res.data.user) throw new Error(res.error?.message || "Could not verify your code.");
  seedAuthCache(res.data.user);
  return res.data.user;
}

export async function getCurrentUser(): Promise<CurrentUser> {
  const res = await apiFetchWithAuth<ApiEnvelope<CurrentUser>>("/auth/me");

  if (!res.success) {
    throw new Error(res.error?.message || "Failed to load current user");
  }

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

  if (activeUserPromise) {
    return activeUserPromise;
  }

  const generation = authGeneration;
  const pending = (async () => {
    try {
      const user = await probeSessionUser();
      if (generation !== authGeneration) return userCache?.user ?? null;
      userCache = { user, timestamp: Date.now() };
      return user;
    } finally {
      if (generation === authGeneration) activeUserPromise = null;
    }
  })();
  activeUserPromise = pending;
  return pending;
}

function revalidateSessionInBackground() {
  if (activeUserPromise) return;
  const generation = authGeneration;
  activeUserPromise = (async () => {
    try {
      const user = await probeSessionUser();
      if (generation === authGeneration) {
        userCache = { user, timestamp: Date.now() };
        if (!user) {
          // A confirmed 401 is different from a timeout/5xx: stop rendering the
          // stale identity and let auth providers send protected pages to login.
          notifyAuthStateChanged();
        }
      }
      return user;
    } catch {
      return userCache?.user ?? null;
    } finally {
      if (generation === authGeneration) activeUserPromise = null;
    }
  })();
}

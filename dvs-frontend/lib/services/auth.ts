import { apiFetch, apiFetchWithAuth } from "@/lib/api";
import { clearAccessToken, notifyAuthStateChanged } from "@/lib/auth";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
  request_id?: string | null;
};

type LoginResult = {
  access_token: string;
  refresh_token: string;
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
const CACHE_TTL = 60000;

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
  return role === "institution_admin" || role === "registrar";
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
  if (!force && userCache && now - userCache.timestamp < CACHE_TTL) {
    return userCache.user;
  }

  if (force) {
    activeUserPromise = null;
  }

  if (activeUserPromise) {
    return activeUserPromise;
  }

  activeUserPromise = (async () => {
    try {
      const user = await getCurrentUser();
      userCache = { user, timestamp: Date.now() };
      return user;
    } catch {
      clearAccessToken();
      userCache = { user: null, timestamp: Date.now() };
      return null;
    } finally {
      activeUserPromise = null;
    }
  })();

  return activeUserPromise;
}

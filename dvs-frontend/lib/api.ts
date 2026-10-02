import { clearAccessToken } from "@/lib/auth";
import {
  BACKEND_UNAVAILABLE_MESSAGE,
  httpStatusUserMessage,
  NETWORK_UNAVAILABLE_MESSAGE,
  REQUEST_TIMEOUT_MESSAGE,
} from "@/lib/user-facing-errors";

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000/api/v1";

/**
 * In the browser, call same-origin `/api/v1` (Next.js rewrites to the backend).
 * Auth cookies then stay on the page host, so middleware can see them after login
 * (fixes localhost vs 127.0.0.1 bounce back to the sign-in form).
 */
export function resolveApiBase(): string {
  if (typeof window !== "undefined") {
    return `${window.location.origin}/api/v1`;
  }
  return DEFAULT_API_BASE;
}

/** Origin for backend-hosted files (logos, QR images). Not the Next.js page origin. */
export function resolveBackendOrigin(): string {
  try {
    const url = new URL(DEFAULT_API_BASE);
    if (typeof window !== "undefined") {
      const pageHost = window.location.hostname;
      if (pageHost === "localhost" || pageHost === "127.0.0.1") {
        url.hostname = pageHost;
      } else if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
        url.hostname = pageHost;
      }
    }
    return url.origin;
  } catch {
    return DEFAULT_API_BASE.replace(/\/api\/v\d+$/, "");
  }
}

/** Static default for SSR and build-time references; client fetches should use resolveApiBase(). */
export const API_BASE = DEFAULT_API_BASE;
export const BACKEND_ORIGIN = DEFAULT_API_BASE.replace(/\/api\/v\d+$/, "");

const REQUEST_TIMEOUT_MS = 25_000;

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onAbort = () => controller.abort();

  if (init?.signal) {
    if (init.signal.aborted) {
      controller.abort();
    } else {
      init.signal.addEventListener("abort", onAbort, { once: true });
    }
  }

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      if (init?.signal?.aborted) throw err;
      throw new Error(REQUEST_TIMEOUT_MESSAGE);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
    init?.signal?.removeEventListener("abort", onAbort);
  }
}

function getCsrfToken(path: string): string | null {
  if (typeof document === "undefined") return null;
  // R07: Prefer holder CSRF token for student portal requests, otherwise staff token
  const isStudent = path.startsWith("/student-portal/");
  if (isStudent) {
    const mHolder = document.cookie.match(/(?:^|; )csrf_token_holder=([^;]*)/);
    return mHolder ? decodeURIComponent(mHolder[1]) : null;
  }
  const m = document.cookie.match(/(?:^|; )csrf_token=([^;]*)/);
  if (m) return decodeURIComponent(m[1]);
  return null;
}

async function _parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    const code = data?.error?.code;
    const apiMessage = data?.error?.message || data?.detail;
    if (code === "CSRF_INVALID") {
      return "Your session expired. Please refresh the page and try again.";
    }
    if (typeof apiMessage === "string" && apiMessage.trim()) {
      return apiMessage.trim();
    }
    if (Array.isArray(apiMessage)) {
      const msgs = apiMessage
        .map((x: unknown) => {
          if (typeof x === "string") return x;
          if (typeof x === "object" && x !== null) {
            const obj = x as Record<string, unknown>;
            const msgStr = typeof obj.msg === "string" ? obj.msg : typeof obj.message === "string" ? obj.message : null;
            if (Array.isArray(obj.loc) && obj.loc.length > 0 && msgStr) {
              return `${obj.loc.join(".")}: ${msgStr}`;
            }
            return msgStr;
          }
          return null;
        })
        .filter(Boolean);
      if (msgs.length > 0) return msgs.join("; ");
    }
    if (typeof apiMessage === "object" && apiMessage !== null) {
      if (typeof apiMessage.message === "string" && apiMessage.message.trim()) {
        return apiMessage.message.trim();
      }
      if (typeof apiMessage.detail === "string" && apiMessage.detail.trim()) {
        return apiMessage.detail.trim();
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function _throwApiError(res: Response, fallback: string): Promise<never> {
  const message = await _parseErrorMessage(res, fallback);
  throw new ApiError(message, res.status);
}

function _buildHeaders(init: RequestInit | undefined, method: string, path: string): Headers {
  const csrf = getCsrfToken(path);
  const headers = new Headers(init?.headers);
  if (method !== "GET" && method !== "HEAD" && csrf) headers.set("X-CSRF-Token", csrf);
  return headers;
}

function rethrowFetchError(err: unknown): never {
  if (err instanceof Error && err.name === "AbortError") throw err;
  if (err instanceof Error && err.message === REQUEST_TIMEOUT_MESSAGE) {
    throw err;
  }
  if (typeof window !== "undefined") {
    throw new Error(BACKEND_UNAVAILABLE_MESSAGE);
  }
  throw new Error(NETWORK_UNAVAILABLE_MESSAGE);
}

// All requests include credentials (cookies) so the backend receives the
// httpOnly access_token and refresh_token automatically.
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  let res: Response;
  try {
    res = await fetchWithTimeout(`${resolveApiBase()}${path}`, {
      ...init,
      headers: _buildHeaders(init, method, path),
      cache: "no-store",
      credentials: "include",
    });
  } catch (err) {
    rethrowFetchError(err);
  }

  if (!res.ok) {
    await _throwApiError(res, httpStatusUserMessage(res.status));
  }

  return res.json() as Promise<T>;
}

let refreshInFlight: Promise<boolean> | null = null;

function tryRefreshViaCookie(): Promise<boolean> {
  // Parallel dashboard requests must not reuse the same rotating refresh token.
  if (!refreshInFlight) {
    refreshInFlight = refreshViaCookie().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function refreshViaCookie(): Promise<boolean> {
  let res: Response;
  try {
    const csrf = getCsrfToken("/auth/refresh");
    res = await fetchWithTimeout(`${resolveApiBase()}/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: JSON.stringify({ refresh_token: "" }),
      cache: "no-store",
      credentials: "include",
    });
  } catch (err) {
    rethrowFetchError(err);
  }
  if (res.status === 401) return false;
  if (!res.ok) await _throwApiError(res, httpStatusUserMessage(res.status));
  return true;
}

// Authenticated requests — token comes from httpOnly cookie automatically.
// On 401, attempts a silent cookie-based token refresh once before giving up.
export async function apiFetchWithAuth<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();

  let res: Response;
  try {
    res = await fetchWithTimeout(`${resolveApiBase()}${path}`, {
      ...init,
      headers: _buildHeaders(init, method, path),
      cache: "no-store",
      credentials: "include",
    });
  } catch (err) {
    rethrowFetchError(err);
  }

  if (res.status === 401) {
    // A03: Read X-Session-Type header to route the 401 correctly.
    // Staff (institution_admin, registrar, auditor) → /login
    // Holders (students, institution users) → /student/login
    const sessionType = res.headers.get("X-Session-Type");
    const isHolder = path.startsWith("/student-portal/") || sessionType === "holder" || sessionType === "student";

    if (isHolder) {
      const isProtectedStudentRoute =
        typeof window !== "undefined" && window.location.pathname.startsWith("/student/dashboard");
      clearAccessToken("holder", isProtectedStudentRoute);
      throw new Error("Session expired. Please sign in again with a verification code.");
    }
    const refreshed = await tryRefreshViaCookie();
    if (!refreshed) {
      const isProtectedStaffRoute =
        typeof window !== "undefined" &&
        (window.location.pathname.startsWith("/dashboard") || window.location.pathname.startsWith("/admin"));
      if (path !== "/auth/me") clearAccessToken(sessionType ?? undefined, isProtectedStaffRoute);
      throw new ApiError("Session expired. Please sign in again.", 401);
    }
    let retryRes: Response;
    try {
      retryRes = await fetchWithTimeout(`${resolveApiBase()}${path}`, {
        ...init,
        headers: _buildHeaders(init, method, path),
        cache: "no-store",
        credentials: "include",
      });
    } catch (err) {
      rethrowFetchError(err);
    }
    if (!retryRes.ok) {
      await _throwApiError(retryRes, httpStatusUserMessage(retryRes.status));
    }
    return retryRes.json() as Promise<T>;
  }

  if (!res.ok) {
    await _throwApiError(res, httpStatusUserMessage(res.status));
  }

  return res.json() as Promise<T>;
}

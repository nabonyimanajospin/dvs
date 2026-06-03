import { clearAccessToken } from "@/lib/auth";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
export const BACKEND_ORIGIN = API_BASE.replace(/\/api\/v\d+$/, "");

function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|; )csrf_token=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// All requests include credentials (cookies) so the backend receives the
// httpOnly access_token and refresh_token automatically.
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const csrf = getCsrfToken();
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> || {}),
    ...(method !== "GET" && method !== "HEAD" && csrf ? { "X-CSRF-Token": csrf } : {}),
  };
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    credentials: "include",
  });

  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      message = data?.error?.message || data?.detail || message;
    } catch {
      // keep default
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

async function tryRefreshViaCookie(): Promise<boolean> {
  try {
    const csrf = getCsrfToken();
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      // Send an empty body — backend reads refresh token from cookie
      body: JSON.stringify({ refresh_token: "" }),
      cache: "no-store",
      credentials: "include",
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Authenticated requests — token comes from httpOnly cookie automatically.
// On 401, attempts a silent cookie-based token refresh once before giving up.
export async function apiFetchWithAuth<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const csrf = getCsrfToken();
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> || {}),
    ...(method !== "GET" && method !== "HEAD" && csrf ? { "X-CSRF-Token": csrf } : {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    credentials: "include",
  });

  if (res.status === 401) {
    const refreshed = await tryRefreshViaCookie();
    if (!refreshed) {
      clearAccessToken();
      throw new Error("Session expired. Please login again.");
    }
    const csrf2 = getCsrfToken();
    const retryHeaders: Record<string, string> = {
      ...(init?.headers as Record<string, string> || {}),
      ...(method !== "GET" && method !== "HEAD" && csrf2 ? { "X-CSRF-Token": csrf2 } : {}),
    };
    const retryRes = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: retryHeaders,
      cache: "no-store",
      credentials: "include",
    });
    if (!retryRes.ok) {
      let message = `Request failed: ${retryRes.status}`;
      try {
        const data = await retryRes.json();
        message = data?.error?.message || data?.detail || message;
      } catch { /* keep default */ }
      throw new Error(message);
    }
    return retryRes.json() as Promise<T>;
  }

  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      message = data?.error?.message || data?.detail || message;
    } catch {
      // keep default
    }
    throw new Error(message);
  }

  return res.json() as Promise<T>;
}

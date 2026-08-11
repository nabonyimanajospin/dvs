import { clearAccessToken } from "@/lib/auth";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
export const BACKEND_ORIGIN = API_BASE.replace(/\/api\/v\d+$/, "");

function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(/(?:^|; )csrf_token=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function _parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    return data?.error?.message || data?.detail || fallback;
  } catch {
    return fallback;
  }
}

function _buildHeaders(init: RequestInit | undefined, method: string): Record<string, string> {
  const csrf = getCsrfToken();
  return {
    ...(init?.headers as Record<string, string> || {}),
    ...(method !== "GET" && method !== "HEAD" && csrf ? { "X-CSRF-Token": csrf } : {}),
  };
}

// All requests include credentials (cookies) so the backend receives the
// httpOnly access_token and refresh_token automatically.
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: _buildHeaders(init, method),
      cache: "no-store",
      credentials: "include",
    });
  } catch (err) {
    throw new Error("Unable to connect to backend server. Please make sure run-dev.bat is running.");
  }

  if (!res.ok) {
    throw new Error(await _parseErrorMessage(res, `Request failed: ${res.status}`));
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

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: _buildHeaders(init, method),
      cache: "no-store",
      credentials: "include",
    });
  } catch {
    throw new Error("Unable to connect to backend server. Please make sure run-dev.bat is running.");
  }

  if (res.status === 401) {
    const refreshed = await tryRefreshViaCookie();
    if (!refreshed) {
      clearAccessToken();
      throw new Error("Session expired. Please login again.");
    }
    let retryRes: Response;
    try {
      retryRes = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: _buildHeaders(init, method),
        cache: "no-store",
        credentials: "include",
      });
    } catch {
      throw new Error("Unable to connect to backend server. Please make sure run-dev.bat is running.");
    }
    if (!retryRes.ok) {
      throw new Error(await _parseErrorMessage(retryRes, `Request failed: ${retryRes.status}`));
    }
    return retryRes.json() as Promise<T>;
  }

  if (!res.ok) {
    throw new Error(await _parseErrorMessage(res, `Request failed: ${res.status}`));
  }

  return res.json() as Promise<T>;
}

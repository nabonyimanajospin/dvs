import { getAccessToken, getRefreshToken, setAccessToken, clearAccessToken } from "@/lib/auth";

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api/v1";
export const BACKEND_ORIGIN = API_BASE.replace(/\/api\/v\d+$/, "");

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.headers || {}),
    },
    cache: "no-store",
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

async function tryRefreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.data?.access_token) {
      setAccessToken(data.data.access_token);
      return data.data.access_token;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetchWithAuth<T>(path: string, init?: RequestInit): Promise<T> {
  let token = getAccessToken();
  if (!token) {
    throw new Error("Please login first. No access token found.");
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
  });

  // If 401, try to refresh token silently and retry once
  if (res.status === 401) {
    const newToken = await tryRefreshAccessToken();
    if (!newToken) {
      clearAccessToken();
      throw new Error("Session expired. Please login again.");
    }
    const retryRes = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        Authorization: `Bearer ${newToken}`,
      },
      cache: "no-store",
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

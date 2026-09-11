// Tokens are stored in httpOnly cookies set by the backend — NOT in localStorage.
// This file only manages the auth-state event so the UI can react to login/logout.

const AUTH_STATE_EVENT = "dvs-auth-state-changed";

export function notifyAuthStateChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(AUTH_STATE_EVENT));
}

// No-op — kept for call-sites that haven't been updated yet.
export function getAccessToken(): string | null {
  return null;
}

// No-op — tokens are set as httpOnly cookies by the backend.
export function setAccessToken(_token: string): void {}

// No-op — refresh token is in httpOnly cookie.
export function getRefreshToken(): string | null {
  return null;
}

// No-op — refresh token is in httpOnly cookie.
export function setRefreshToken(_token: string): void {}

// Clears any legacy localStorage tokens and fires the auth-state event.
// A03: sessionType from the X-Session-Type response header drives redirect routing.
// "holder" → /student/login, anything else (staff/undefined) → /auth/login
export function clearAccessToken(sessionType?: string): void {
  if (typeof window === "undefined") return;
  // Clean up any old localStorage tokens from previous versions
  try {
    localStorage.removeItem("dvs_access_token");
    localStorage.removeItem("dvs_refresh_token");
  } catch {
    // ignore
  }

  // Route 401 logout events by session type (staff vs holder)
  const isHolder =
    sessionType === "holder" ||
    window.location.pathname.startsWith("/student") ||
    window.location.pathname.startsWith("/verify");

  if (isHolder) {
    window.dispatchEvent(new Event("student-auth-changed"));
  } else {
    notifyAuthStateChanged();
  }
}

export function subscribeToAuthState(listener: () => void | Promise<void>): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener(AUTH_STATE_EVENT, listener);
  return () => {
    window.removeEventListener(AUTH_STATE_EVENT, listener);
  };
}

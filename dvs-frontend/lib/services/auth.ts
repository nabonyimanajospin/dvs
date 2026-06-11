import { apiFetch, apiFetchWithAuth } from "@/lib/api";
import { clearAccessToken } from "@/lib/auth";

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
  };
};

export type UserRole = "super_admin" | "institution_admin" | "registrar" | "auditor";

export type CurrentUser = {
  id: string;
  email: string;
  role: UserRole;
  institution_id: string | null;
  terms_agreed: boolean;
};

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
  return res.data;
}

export async function getCurrentUser(): Promise<CurrentUser> {
  const res = await apiFetchWithAuth<ApiEnvelope<CurrentUser>>("/auth/me");

  if (!res.success) {
    throw new Error(res.error?.message || "Failed to load current user");
  }

  return res.data;
}

export async function resolveCurrentUser(): Promise<CurrentUser | null> {
  try {
    return await getCurrentUser();
  } catch {
    clearAccessToken();
    return null;
  }
}

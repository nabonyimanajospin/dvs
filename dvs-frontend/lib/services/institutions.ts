import { apiFetch, apiFetchWithAuth } from "@/lib/api";

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message: string; code: string } | null;
};

type InstitutionRequestResult = {
  id: string;
  name: string;
  code: string;
  official_email: string;
  status: string;
};

export async function requestInstitution(payload: {
  name: string;
  code: string;
  official_email: string;
  password: string;
}): Promise<InstitutionRequestResult> {
  const res = await apiFetch<ApiEnvelope<InstitutionRequestResult>>("/institutions/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Registration failed");
  return res.data;
}

export async function agreeToTerms(): Promise<void> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>("/institutions/agree-terms", {
    method: "POST",
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to record agreement");
}

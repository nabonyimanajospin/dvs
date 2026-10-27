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

export type InstitutionSettings = {
  id: string;
  name: string;
  code: string;
  official_email: string;
  has_students: boolean;
  has_courses: boolean;
  has_grades: boolean;
  holder_label: string;
  default_evidence_type: string;
  default_qr_position?: string;
  logo_url: string | null;
  website: string | null;
  allow_public_pdf: boolean;
};

export type InstitutionSettingsUpdate = {
  has_students?: boolean;
  has_courses?: boolean;
  has_grades?: boolean;
  holder_label?: string;
  default_evidence_type?: string;
  default_qr_position?: string;
  logo_url?: string | null;
  website?: string | null;
  allow_public_pdf?: boolean;
};

export async function requestInstitution(payload: {
  name: string;
  code: string;
  official_email: string;
  password: string;
  institution_type: string;
  accreditation_body: string;
  website?: string;
  registration_number: string;
  phone_number: string;
  physical_address: string;
  applicant_name: string;
  applicant_role?: string;
}): Promise<InstitutionRequestResult> {
  const res = await apiFetch<ApiEnvelope<InstitutionRequestResult>>("/institutions/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.success) throw new Error(res.error?.message || "Registration failed");
  return res.data;
}

import type { CurrentUser } from "@/lib/services/auth";

/** Attach the accreditation document to a just-submitted application. */
export async function uploadAccreditationFile(applicationId: string, file: File): Promise<void> {
  const body = new FormData();
  body.append("file", file);
  const res = await apiFetch<ApiEnvelope<{ attached: boolean }>>(
    `/institutions/request/${encodeURIComponent(applicationId)}/accreditation-file`,
    { method: "POST", body },
  );
  if (!res.success) throw new Error(res.error?.message || "The document could not be uploaded");
}

export async function agreeToTerms(): Promise<{ status: string; user?: CurrentUser }> {
  const res = await apiFetchWithAuth<ApiEnvelope<{ status: string; user?: CurrentUser }>>(
    "/institutions/agree-terms",
    { method: "POST" },
  );
  if (!res.success) throw new Error(res.error?.message || "Failed to record agreement");
  return res.data;
}

export async function getInstitutionSettings(): Promise<InstitutionSettings> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionSettings>>("/institutions/settings");
  if (!res.success) throw new Error(res.error?.message || "Failed to load settings");
  return res.data;
}

export async function updateInstitutionSettings(update: InstitutionSettingsUpdate): Promise<InstitutionSettings> {
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionSettings>>("/institutions/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(update),
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to update settings");
  return res.data;
}

export async function uploadInstitutionLogo(file: File): Promise<InstitutionSettings> {
  const form = new FormData();
  form.append("logo_file", file);
  const res = await apiFetchWithAuth<ApiEnvelope<InstitutionSettings>>("/institutions/settings/logo", {
    method: "POST",
    body: form,
  });
  if (!res.success) throw new Error(res.error?.message || "Failed to upload logo");
  return res.data;
}

export type SigningInfo = {
  algorithm: string;
  file_fingerprint_algorithm: string;
  key: {
    state: "active" | "retired" | "revoked" | string;
    created_at: string | null;
    retired_at: string | null;
    fingerprint: string | null;
    public_key_pem: string | null;
  };
  earlier_keys: string[];
  documents_signed: number;
};

/** The public side of how this institution's documents are signed (never the private key). */
export async function getSigningInfo(): Promise<SigningInfo> {
  const res = await apiFetchWithAuth<ApiEnvelope<SigningInfo>>("/institutions/signing-info");
  if (!res.success) throw new Error(res.error?.message || "Could not load the signing details");
  return res.data;
}

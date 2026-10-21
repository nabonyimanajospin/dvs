"use client";

import { Suspense, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import { CardSkeleton } from "@/components/Skeleton";
import { isSuperAdmin, resolveCurrentUser } from "@/lib/services/auth";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";
import InstitutionSupportView from "@/components/admin/InstitutionSupportView";

type InstitutionDetail = {
  id: string;
  name: string;
  code: string;
  official_email: string;
  status: "pending" | "needs_info" | "approved" | "suspended" | "archived";
  website: string | null;
  logo_url: string | null;
  holder_label: string;
  terms_agreed_at: string | null;
  signing_key_created_at: string | null;
  created_at: string;
  registration_number?: string | null;
  phone_number?: string | null;
  physical_address?: string | null;
  applicant_name?: string | null;
  applicant_role?: string | null;
  institution_type?: string | null;
  accreditation_body?: string | null;
  has_accreditation_file?: boolean;
  accreditation_file_name?: string | null;
  stats: {
    documents: number;
    active_documents: number;
    revoked_documents: number;
    disputed_documents: number;
    students: number;
    users: number;
  };
  users: {
    id: string;
    email: string;
    role: string;
    is_active: boolean;
    created_at: string;
  }[];
};

type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

function roleBadgeClass(role: string): string {
  if (role === "super_admin") return "badge badge-purple";
  if (role === "institution_admin") return "badge badge-blue";
  if (role === "registrar") return "badge badge-slate";
  if (role === "auditor") return "badge badge-amber";
  return "badge badge-slate";
}

function roleLabel(role: string): string {
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function avatarHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return Math.abs(hash) % 360;
}

function InstitutionDetailPageContent({ params }: { params: Promise<{ institutionId: string }> }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("from");
  const fromTab = requestedTab && ["pending", "approved", "suspended", "archived"].includes(requestedTab) ? requestedTab : "approved";
  const backHref = `/admin?tab=${fromTab}`;
  const { institutionId } = use(params);
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const user = await resolveCurrentUser();
      if (!user || !isSuperAdmin(user.role)) {
        router.replace("/admin");
        return;
      }
      const res = await apiFetchWithAuth<ApiEnvelope<InstitutionDetail>>(`/admin/institutions/${institutionId}`);
      if (!res.success) throw new Error(res.error?.message || "Could not load institution.");
      setDetail(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load institution.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [institutionId]);

  async function handleToggleUser(userId: string, email: string, isActive: boolean) {
    setTogglingId(userId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/users/${userId}/toggle`, {
        method: "POST",
      });
      if (res.success) {
        showToast(isActive ? `${email} disabled.` : `${email} enabled.`, "success");
        await load();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to toggle user status.", "error");
    } finally {
      setTogglingId(null);
    }
  }

  if (loading) {
    return (
      <div className="container-page">
        <div className="mx-auto max-w-4xl space-y-6">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="container-page">
        <div className="card mx-auto max-w-md text-center">
          <p role="alert" className="text-sm font-semibold text-red-700">{error || "Institution not found."}</p>
          <button type="button" className="btn btn-outline mt-4 text-xs" onClick={() => void load()}>Retry</button>
          <Link href="/admin" className="btn btn-outline mt-4 text-xs">
            Back to Admin Console
          </Link>
        </div>
      </div>
    );
  }

  const hue = avatarHue(detail.name);

  return (
    <div className="container-page">
      <div className="mx-auto max-w-4xl space-y-5">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-brand-700 transition-colors"
        >
          <span>←</span> Back to Admin Console ({fromTab})
        </Link>

        {/* Header Card */}
        <div className="card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-white font-bold text-base shadow-sm"
                style={{ backgroundColor: `hsl(${hue}, 55%, 42%)` }}
                aria-hidden
              >
                {initials(detail.name)}
              </div>
              <div className="min-w-0">
                <PageHeader title={detail.name} subtitle={`${detail.code} · ${detail.official_email}`} />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="badge badge-slate capitalize">{detail.status.replaceAll("_", " ")}</span>
                  {detail.website && (
                    <a
                      href={detail.website}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-brand-700 underline hover:text-brand-900"
                    >
                      {detail.website} ↗
                    </a>
                  )}
                </div>
              </div>
            </div>
            <Link href={backHref} className="btn btn-outline text-xs shrink-0">
              Back
            </Link>
          </div>

          {/* Details Grid */}
          <div className="mt-6 grid grid-cols-2 gap-4 rounded-lg border border-slate-100 bg-slate-50 p-4 text-xs sm:grid-cols-4">
            <div>
              <p className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">Holder Label</p>
              <p className="mt-1 font-semibold text-slate-800">{detail.holder_label}</p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">Registered</p>
              <p className="mt-1 font-semibold text-slate-800">{new Date(detail.created_at).toLocaleDateString()}</p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">Terms Agreed</p>
              <p className="mt-1 font-semibold text-slate-800">
                {detail.terms_agreed_at ? (
                  <span className="text-emerald-700">{new Date(detail.terms_agreed_at).toLocaleDateString()}</span>
                ) : (
                  <span className="text-red-600">Not agreed</span>
                )}
              </p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">Signing Key</p>
              <p className="mt-1 font-semibold text-slate-800">
                {detail.signing_key_created_at ? (
                  <span className="text-emerald-700">Generated</span>
                ) : (
                  <span className="text-amber-600">Pending initial key</span>
                )}
              </p>
            </div>
          </div>

          {/* Original registration details (as submitted by the applicant) */}
          <div className="mt-4 grid grid-cols-2 gap-4 rounded-lg border border-slate-100 bg-slate-50 p-4 text-xs sm:grid-cols-3">
            {(
              [
                ["Institution Type", detail.institution_type],
                ["Registration No.", detail.registration_number],
                ["Accreditation Body", detail.accreditation_body],
                ["Institution Phone", detail.phone_number],
                ["Physical Address", detail.physical_address],
                ["Applicant", detail.applicant_name],
                ["Applicant Role", detail.applicant_role],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <p className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">{label}</p>
                <p className="mt-1 font-semibold text-slate-800 break-words">
                  {value ? value : <span className="font-normal italic text-slate-400">Not provided</span>}
                </p>
              </div>
            ))}
            <div>
              <p className="font-semibold uppercase tracking-wider text-[11px] text-slate-500">Accreditation Document</p>
              <p className="mt-1 font-semibold text-slate-800 break-words">
                {detail.has_accreditation_file ? (
                  <a
                    href={`/api/v1/admin/institutions/${detail.id}/accreditation-file`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-brand-700 underline"
                  >
                    View {detail.accreditation_file_name || "document"} ↗
                  </a>
                ) : (
                  <span className="font-normal italic text-amber-700">Not uploaded. Ask the applicant before approving.</span>
                )}
              </p>
            </div>
          </div>
        </div>

        <InstitutionSupportView key={institutionId} institutionId={institutionId} />

        {/* Stats */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="stat-card">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-slate-500">Total Documents</p>
            <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{detail.stats.documents}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <span className="text-emerald-700 font-semibold">{detail.stats.active_documents} active</span>
              {detail.stats.revoked_documents > 0 && (
                <span className="text-red-600 font-semibold">{detail.stats.revoked_documents} revoked</span>
              )}
              {detail.stats.disputed_documents > 0 && (
                <span className="text-orange-600 font-semibold">{detail.stats.disputed_documents} disputed</span>
              )}
            </div>
          </div>
          <div className="stat-card">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-slate-500">Holders / Profiles</p>
            <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{detail.stats.students}</p>
            <p className="mt-1 text-xs text-slate-400">registered in system</p>
          </div>
          <div className="stat-card">
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.06em] text-slate-500">User Accounts</p>
            <p className="mt-2 text-3xl font-bold text-slate-900 tabular-nums">{detail.stats.users}</p>
            <p className="mt-1 text-xs text-slate-400">staff access credentials</p>
          </div>
        </div>

        {/* Users */}
        <div className="card">
          <PageHeader title="Institution Users" subtitle="User accounts assigned to manage this institution." />

          {detail.users.length === 0 ? (
            <div className="flex flex-col items-center py-10 text-center">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"
                aria-hidden
              >
                <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0zM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632z"
                  />
                </svg>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-700">No user accounts yet</p>
              <p className="mt-1 text-xs text-slate-400">
                Approving this institution will allow provisioning staff accounts from the Admin Console.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile card stack (< sm) */}
              <div className="mt-4 space-y-3 sm:hidden">
                {detail.users.map((u) => (
                  <div key={u.id} className="mobile-card">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 text-sm truncate">{u.email}</p>
                        <div className="mt-1 flex items-center gap-2">
                          <span className={roleBadgeClass(u.role)}>{roleLabel(u.role)}</span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                              u.is_active
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                : "bg-red-50 text-red-700 ring-1 ring-red-200"
                            }`}
                          >
                            {u.is_active ? "Active" : "Disabled"}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                          u.is_active
                            ? "border-red-300 text-red-600 hover:bg-red-50"
                            : "border-emerald-300 text-emerald-600 hover:bg-emerald-50"
                        }`}
                        disabled={togglingId === u.id}
                        onClick={() => void handleToggleUser(u.id, u.email, u.is_active)}
                      >
                        {togglingId === u.id ? "…" : u.is_active ? "Disable" : "Enable"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table (sm+) */}
              <div className="mt-4 hidden overflow-x-auto sm:block">
                <table className="table-stack min-w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Joined</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.users.map((u) => (
                      <tr key={u.id}>
                        <td data-label="Email" className="font-medium text-slate-800 max-w-[240px] truncate" title={u.email}>
                          {u.email}
                        </td>
                        <td data-label="Role">
                          <span className={roleBadgeClass(u.role)}>{roleLabel(u.role)}</span>
                        </td>
                        <td data-label="Status">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                              u.is_active
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                : "bg-red-50 text-red-700 ring-1 ring-red-200"
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${u.is_active ? "bg-emerald-500" : "bg-red-400"}`}
                              aria-hidden
                            />
                            {u.is_active ? "Active" : "Disabled"}
                          </span>
                        </td>
                        <td data-label="Joined" className="text-slate-500 text-xs whitespace-nowrap">
                          {new Date(u.created_at).toLocaleDateString()}
                        </td>
                        <td data-label="">
                          {togglingId === u.id ? (
                            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                              <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                                <circle
                                  className="opacity-25"
                                  cx="12"
                                  cy="12"
                                  r="10"
                                  stroke="currentColor"
                                  strokeWidth="4"
                                />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                              </svg>
                              Updating…
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                u.is_active
                                  ? "border-red-300 text-red-600 hover:bg-red-50"
                                  : "border-emerald-300 text-emerald-600 hover:bg-emerald-50"
                              }`}
                              onClick={() => void handleToggleUser(u.id, u.email, u.is_active)}
                            >
                              {u.is_active ? "Disable" : "Enable"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function InstitutionDetailFallback() {
  return (
    <div className="container-page py-8">
      <CardSkeleton />
    </div>
  );
}

export default function InstitutionDetailPage({ params }: { params: Promise<{ institutionId: string }> }) {
  return (
    <Suspense fallback={<InstitutionDetailFallback />}>
      <InstitutionDetailPageContent params={params} />
    </Suspense>
  );
}

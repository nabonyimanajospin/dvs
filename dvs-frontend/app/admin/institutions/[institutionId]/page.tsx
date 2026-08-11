"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import { CardSkeleton } from "@/components/Skeleton";
import { isSuperAdmin, resolveCurrentUser } from "@/lib/services/auth";
import { apiFetchWithAuth } from "@/lib/api";
import { showToast } from "@/lib/toast";

type InstitutionDetail = {
  id: string;
  name: string;
  code: string;
  official_email: string;
  status: "pending" | "approved" | "suspended";
  website: string | null;
  logo_url: string | null;
  holder_label: string;
  terms_agreed_at: string | null;
  signing_key_created_at: string | null;
  created_at: string;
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

const STATUS_BADGE: Record<string, "VALID" | "REVOKED" | "DISPUTED"> = {
  approved: "VALID",
  suspended: "REVOKED",
  pending: "DISPUTED",
};

function InstitutionDetailPageContent({ params }: { params: { institutionId: string } }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromTab = searchParams.get("from") ?? "approved";
  const backHref = `/admin?tab=${fromTab}`;
  const { institutionId } = params;
  const [detail, setDetail] = useState<InstitutionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuNotice, setMenuNotice] = useState<string | null>(null);

  function handleMenuAction(label: string) {
    setMenuOpen(false);
    setMenuNotice(`${label} is not yet available. This feature is coming soon.`);
  }

  async function load() {
    setLoading(true);
    const user = await resolveCurrentUser();
    if (!user || !isSuperAdmin(user.role)) { router.replace("/admin"); return; }
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<InstitutionDetail>>(`/admin/institutions/${institutionId}`);
      if (res.success) setDetail(res.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load institution.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [institutionId]);

  async function handleToggleUser(userId: string, email: string, isActive: boolean) {
    setTogglingId(userId);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<{ status: string }>>(`/admin/users/${userId}/toggle`, { method: "POST" });
      if (res.success) {
        showToast(isActive ? `${email} disabled.` : `${email} enabled.`, "success");
        await load();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed.", "error");
    } finally {
      setTogglingId(null);
    }
  }

  const ROLE_COLORS: Record<string, string> = {
    institution_admin: "bg-brand-100 text-brand-800",
    registrar: "bg-blue-100 text-blue-800",
    auditor: "bg-purple-100 text-purple-800",
  };

  const HamburgerMenu = (
    <div className="fixed top-4 right-4 z-30">
      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        onBlur={() => setTimeout(() => setMenuOpen(false), 150)}
        className="flex h-9 w-9 flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white shadow-md hover:bg-slate-50 transition-colors"
        aria-label="Institution menu"
      >
        <span className="block h-0.5 w-4 rounded bg-slate-600" />
        <span className="block h-0.5 w-4 rounded bg-slate-600" />
        <span className="block h-0.5 w-4 rounded bg-slate-600" />
      </button>
      {menuOpen && (
        <div className="absolute right-0 mt-2 w-52 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-100">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Institution</p>
          </div>
          {([
            { icon: "⚙️", label: "Settings" },
            { icon: "💳", label: "Payments" },
          ] as const).map(({ icon, label }) => (
            <button
              key={label}
              type="button"
              onMouseDown={() => handleMenuAction(label)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>{icon}</span>
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (loading) return (
    <div className="container-page">
      <div className="mx-auto max-w-4xl space-y-6">
        <CardSkeleton /><CardSkeleton />
      </div>
    </div>
  );

  if (!detail) return (
    <div className="container-page">
      <div className="card mx-auto max-w-md text-center">
        <p className="text-sm text-red-700">Institution not found.</p>
        <Link href="/admin" className="btn btn-outline mt-4">Back to Admin</Link>
      </div>
    </div>
  );

  return (
    <div className="container-page">
      {HamburgerMenu}
      {menuNotice && (
        <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-lg text-sm text-slate-700 flex items-center gap-3">
          <span>🔒</span>
          <span>{menuNotice}</span>
          <button type="button" onClick={() => setMenuNotice(null)} className="ml-2 text-slate-400 hover:text-slate-700 text-base leading-none">✕</button>
        </div>
      )}
      <div className="mx-auto max-w-4xl space-y-4">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-brand-700 transition-colors">
          <span>←</span> Back to Admin Console
        </Link>

        {/* Header */}
        <div className="card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <PageHeader
                title={detail.name}
                subtitle={`${detail.code} · ${detail.official_email}`}
              />
              <div className="mt-2 flex items-center gap-3">
                <StatusBadge status={STATUS_BADGE[detail.status] ?? "DISPUTED"} />
                {detail.website && (
                  <a href={detail.website} target="_blank" rel="noreferrer" className="text-xs text-brand-700 underline">{detail.website}</a>
                )}
              </div>
            </div>
            <Link href={backHref} className="btn btn-outline text-sm">← Back to Admin</Link>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-500 sm:grid-cols-4">
            <div>
              <span className="font-medium text-slate-700">Holder Label:</span> {detail.holder_label}
            </div>
            <div>
              <span className="font-medium text-slate-700">Registered:</span> {new Date(detail.created_at).toLocaleDateString()}
            </div>
            <div>
              <span className="font-medium text-slate-700">Terms Agreed:</span>{" "}
              {detail.terms_agreed_at ? new Date(detail.terms_agreed_at).toLocaleDateString() : <span className="text-red-500">Not agreed</span>}
            </div>
            <div>
              <span className="font-medium text-slate-700">Signing Key:</span>{" "}
              {detail.signing_key_created_at ? "✅ Generated" : <span className="text-red-500">Not set</span>}
            </div>
          </div>
        </div>

        {/* Stats */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="card text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Total Documents</p>
            <p className="mt-2 text-3xl font-bold text-brand-900">{detail.stats.documents}</p>
            <div className="mt-1 flex justify-center gap-3 text-xs">
              <span className="text-green-600">{detail.stats.active_documents} active</span>
              <span className="text-red-600">{detail.stats.revoked_documents} revoked</span>
              {detail.stats.disputed_documents > 0 && (
                <span className="text-orange-600">{detail.stats.disputed_documents} disputed</span>
              )}
            </div>
          </div>
          <div className="card text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Students / Participants</p>
            <p className="mt-2 text-3xl font-bold text-brand-900">{detail.stats.students}</p>
          </div>
          <div className="card text-center">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">User Accounts</p>
            <p className="mt-2 text-3xl font-bold text-brand-900">{detail.stats.users}</p>
          </div>
        </div>

        {/* Users */}
        <div className="card">
          <PageHeader
            title="Institution Users"
            subtitle="All user accounts belonging to this institution."
          />
          {detail.users.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No users yet. Approve the institution first to auto-create the admin account.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-3 pr-4 font-medium">Email</th>
                    <th className="py-3 pr-4 font-medium">Role</th>
                    <th className="py-3 pr-4 font-medium">Status</th>
                    <th className="py-3 pr-4 font-medium">Joined</th>
                    <th className="py-3 pr-4 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.users.map((u) => (
                    <tr key={u.id} className="border-b border-slate-100 last:border-b-0">
                      <td className="py-3 pr-4 text-slate-800">{u.email}</td>
                      <td className="py-3 pr-4">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ROLE_COLORS[u.role] ?? "bg-slate-100 text-slate-700"}`}>
                          {u.role.replace("_", " ")}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${u.is_active ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                          {u.is_active ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-slate-500">{new Date(u.created_at).toLocaleDateString()}</td>
                      <td className="py-3 pr-4">
                        <button
                          type="button"
                          className={`btn text-xs ${u.is_active ? "btn-outline border-red-300 text-red-600 hover:bg-red-50" : "btn-outline border-green-300 text-green-600 hover:bg-green-50"}`}
                          disabled={togglingId === u.id}
                          onClick={() => void handleToggleUser(u.id, u.email, u.is_active)}
                        >
                          {togglingId === u.id ? "..." : u.is_active ? "Disable" : "Enable"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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

export default function InstitutionDetailPage({ params }: { params: { institutionId: string } }) {
  return (
    <Suspense fallback={<InstitutionDetailFallback />}>
      <InstitutionDetailPageContent params={params} />
    </Suspense>
  );
}

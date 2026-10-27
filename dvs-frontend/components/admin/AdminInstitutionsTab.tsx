"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Phone, Search, UserRound } from "lucide-react";

import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import type { InstitutionRecord } from "@/lib/services/admin";
import { downloadServerFile } from "@/lib/services/reports";
import { showToast } from "@/lib/toast";

export type InstitutionTabVariant = "pending" | "approved" | "suspended" | "archived";

type InlineActionType = "suspend" | "archive" | "reactivate" | "delete" | "reject" | "request_info" | "restore";

type AdminInstitutionsTabProps = {
  variant: InstitutionTabVariant;
  institutions: InstitutionRecord[];
  onApprove: (id: string) => void;
  onSelectAction: (action: {
    type: InlineActionType;
    institutionId: string;
    institutionName: string;
  }) => void;
};

const COPY: Record<InstitutionTabVariant, { title: string; subtitle: string; emptyTitle: string; emptyDesc: string; emptyIcon: string }> = {
  pending: {
    title: "Pending Institutions",
    subtitle: "Institutions waiting for your review. Approve or reject each application.",
    emptyTitle: "All caught up",
    emptyDesc: "There are no pending institution applications at this time.",
    emptyIcon: "check",
  },
  approved: {
    title: "Approved Institutions",
    subtitle:
      "Trusted to issue documents. Suspend means under investigation: public verification fails. Archive means closed in good standing: credentials stay authentic as issued and cannot be confirmed as current.",
    emptyTitle: "No institutions yet",
    emptyDesc: "Once you approve an institution, it will appear here.",
    emptyIcon: "building",
  },
  suspended: {
    title: "Suspended Institutions",
    subtitle:
      "Under investigation. Public verification fails until you reactivate. This is not an archive (closed in good standing).",
    emptyTitle: "No suspended institutions",
    emptyDesc: "All institutions are in good standing.",
    emptyIcon: "check",
  },
  archived: {
    title: "Archived Institutions",
    subtitle:
      "Closed in good standing. Verifiers see credentials as authentic as issued, not as current. Revoke the signing key if the institution was fraudulent — a revoked key overrides the archived result. Restore returns the institution to Suspended.",
    emptyTitle: "No archived institutions",
    emptyDesc: "Institutions you archive will appear here.",
    emptyIcon: "building",
  },
};

// Generate deterministic initials from institution name
function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

// Deterministic hue from institution name for avatar background
function avatarHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return Math.abs(hash) % 360;
}

function EmptyState({ variant }: { variant: InstitutionTabVariant }) {
  const copy = COPY[variant];
  const isGood = variant !== "approved";

  return (
    <div className="flex flex-col items-center py-14 text-center">
      <div
        className={`flex h-14 w-14 items-center justify-center rounded-full ${
          isGood ? "bg-emerald-50 text-emerald-500" : "bg-slate-100 text-slate-400"
        }`}
        aria-hidden
      >
        {copy.emptyIcon === "check" ? (
          <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
          </svg>
        ) : (
          <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
          </svg>
        )}
      </div>
      <p className="mt-3 text-sm font-semibold text-slate-700">{copy.emptyTitle}</p>
      <p className="mt-1 max-w-xs text-xs text-slate-400">{copy.emptyDesc}</p>
    </div>
  );
}

function InstitutionAvatar({ name }: { name: string }) {
  const hue = avatarHue(name);
  return (
    <div
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white text-xs font-bold shadow-sm"
      style={{ backgroundColor: `hsl(${hue}, 55%, 42%)` }}
      aria-hidden
    >
      {initials(name)}
    </div>
  );
}

export default function AdminInstitutionsTab({
  variant,
  institutions,
  onApprove,
  onSelectAction,
}: AdminInstitutionsTabProps) {
  const copy = COPY[variant];
  const from = variant;
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return institutions;
    return institutions.filter((item) =>
      [item.name, item.code, item.official_email, item.applicant_name, item.registration_number]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [institutions, query]);

  async function exportList(format: "xlsx" | "csv") {
    setExporting(true);
    try {
      await downloadServerFile(`/admin/institutions/export?status=${variant}&format=${format}`, `ddvs-institutions-${variant}.${format}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "The download failed.", "error");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={copy.title} subtitle={copy.subtitle} />
        {institutions.length > 0 && (
          <span className="badge badge-slate shrink-0">{shown.length === institutions.length ? institutions.length : `${shown.length} of ${institutions.length}`}</span>
        )}
      </div>

      {institutions.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="relative min-w-[14rem] flex-1">
            <span className="sr-only">Search institutions</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              className="input w-full pl-9"
              placeholder="Search by name, code or email"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="flex items-center gap-2" role="group" aria-label="Download this list">
            <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
              <Download className="h-4 w-4" aria-hidden="true" />
              {exporting ? "Preparing..." : "Download"}
            </span>
            <button type="button" className="btn btn-outline px-3 py-2 text-xs" disabled={exporting} onClick={() => void exportList("xlsx")}>
              Excel
            </button>
            <button type="button" className="btn btn-outline px-3 py-2 text-xs" disabled={exporting} onClick={() => void exportList("csv")}>
              CSV
            </button>
          </div>
        </div>
      )}

      {institutions.length === 0 ? (
        <EmptyState variant={variant} />
      ) : shown.length === 0 ? (
        <p className="mt-6 text-sm text-slate-600" role="status">
          No institution matches &ldquo;{query.trim()}&rdquo;. Try part of the name, the code or the email.
        </p>
      ) : (
        <div className="mt-4">
          <table className="table-stack min-w-full text-left text-sm">
            <thead>
              <tr>
                <th className="pl-1">Institution</th>
                <th>Contact</th>
                {variant !== "suspended" && <th>{variant === "pending" ? "Applied" : "Status"}</th>}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => (
                <tr key={item.id}>
                  {/* Avatar + name */}
                  <td data-label="Institution" className="pl-1">
                    <div className="flex items-center gap-3">
                      <InstitutionAvatar name={item.name} />
                      <div className="min-w-0">
                        <Link
                          href={`/admin/institutions/${item.id}?from=${from}`}
                          className="tap font-semibold text-brand-700 hover:text-brand-900 hover:underline"
                        >
                          {item.name}
                        </Link>
                        <div className="font-mono text-[11px] text-slate-400">{item.code}</div>
                      </div>
                    </div>
                  </td>

                  {/* Contact email & applicant details */}
                  <td data-label="Contact" className="text-slate-600 text-xs">
                    <div>{item.official_email}</div>
                    {item.phone_number && (
                      <div className="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-slate-500"><Phone className="h-3 w-3 shrink-0" aria-hidden="true" />{item.phone_number}</div>
                    )}
                    {item.applicant_name && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-600">
                        <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {item.applicant_name} {item.applicant_role ? `(${item.applicant_role})` : ""}
                      </div>
                    )}
                  </td>

                  {/* Registration No. & Date */}
                  {variant === "pending" && (
                    <td data-label="Applied" className="text-slate-600 text-xs">
                      {item.registration_number ? (
                        <div className="font-mono text-[11px] bg-slate-100 text-slate-800 px-1.5 py-0.5 rounded inline-block font-semibold">
                          {item.registration_number}
                        </div>
                      ) : (
                        <div className="text-slate-400 italic text-[11px]">Legacy / Unspecified</div>
                      )}
                      {item.institution_type && (
                        <div className="text-[11px] text-slate-600 mt-1">{item.institution_type}{item.accreditation_body ? ` · ${item.accreditation_body}` : ""}</div>
                      )}
                      <div className={`text-[11px] mt-1 font-semibold ${item.has_accreditation_file ? "text-emerald-700" : "text-amber-700"}`}>
                        {item.has_accreditation_file ? "Accreditation document attached" : "No accreditation document"}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        Submitted: {new Date(item.created_at).toLocaleDateString()}
                      </div>
                    </td>
                  )}
                  {variant === "approved" && (
                    <td data-label="Status">
                      <StatusBadge status="VALID" />
                    </td>
                  )}

                  {/* Action buttons */}
                  <td data-label="">
                    <div className="flex flex-wrap gap-2">
                      <Link href={`/admin/institutions/${item.id}?from=${from}`} className="btn btn-outline text-xs py-1.5 px-3">
                        View details
                      </Link>
                      {variant === "pending" && (
                        <>
                          <button
                            className="btn btn-primary text-xs py-1.5 px-3"
                            type="button"
                            onClick={() => onApprove(item.id)}
                          >
                            Approve
                          </button>
                          <button
                            className="btn btn-outline text-xs py-1.5 px-3 border-amber-300 text-amber-900 bg-amber-50 hover:bg-amber-100"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "request_info" as InlineActionType,
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Request Info
                          </button>
                          <button
                            className="btn-danger-outline text-xs py-1.5 px-3"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "reject",
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {variant === "approved" && (
                        <>
                          <button
                            className="btn-danger-outline text-xs py-1.5 px-3"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "suspend",
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Suspend
                          </button>
                          <button
                            className="btn-danger-outline text-xs py-1.5 px-3"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "archive",
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Archive
                          </button>
                        </>
                      )}

                      {variant === "suspended" && (
                        <>
                          <button
                            className="btn btn-primary text-xs py-1.5 px-3"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "reactivate",
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Reactivate
                          </button>
                          <button
                            className="btn-danger-outline text-xs py-1.5 px-3"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "delete",
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Delete
                          </button>
                          <button
                            className="btn-danger-outline text-xs py-1.5 px-3"
                            type="button"
                            onClick={() =>
                              onSelectAction({
                                type: "archive",
                                institutionId: item.id,
                                institutionName: item.name,
                              })
                            }
                          >
                            Archive
                          </button>
                        </>
                      )}

                      {variant === "archived" && (
                        <button
                          className="btn btn-primary text-xs py-1.5 px-3"
                          type="button"
                          onClick={() =>
                            onSelectAction({
                              type: "restore",
                              institutionId: item.id,
                              institutionName: item.name,
                            })
                          }
                        >
                          Restore
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";

import AdminOverflowMenu from "@/components/admin/AdminOverflowMenu";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import type { InstitutionRecord } from "@/lib/services/admin";

export type InstitutionTabVariant = "pending" | "approved" | "suspended";

type InlineActionType = "suspend" | "reactivate" | "delete" | "reject";

type AdminInstitutionsTabProps = {
  variant: InstitutionTabVariant;
  institutions: InstitutionRecord[];
  onApprove: (id: string) => void;
  onSelectAction: (action: {
    type: InlineActionType;
    institutionId: string;
    institutionName: string;
  }) => void;
  onOpenBilling: () => void;
};

const COPY: Record<
  InstitutionTabVariant,
  { title: string; subtitle: string; empty: string }
> = {
  pending: {
    title: "Pending Institutions",
    subtitle: "Institutions waiting for your approval.",
    empty: "No pending institutions right now.",
  },
  approved: {
    title: "Approved Institutions",
    subtitle: "Institutions currently trusted to issue verified documents.",
    empty: "No approved institutions yet.",
  },
  suspended: {
    title: "Suspended Institutions",
    subtitle: "Suspended institutions. Reactivate or permanently delete them.",
    empty: "No suspended institutions.",
  },
};

export default function AdminInstitutionsTab({
  variant,
  institutions,
  onApprove,
  onSelectAction,
  onOpenBilling,
}: AdminInstitutionsTabProps) {
  const copy = COPY[variant];
  const from = variant === "pending" ? "pending" : variant;

  return (
    <div className="card">
      <PageHeader title={copy.title} subtitle={copy.subtitle} />
      {institutions.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">{copy.empty}</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-3 pr-4 font-medium">Institution</th>
                <th className="py-3 pr-4 font-medium">Email</th>
                {variant !== "suspended" && (
                  <th className="py-3 pr-4 font-medium">
                    {variant === "pending" ? "Created" : "Status"}
                  </th>
                )}
                <th className="py-3 pr-4 font-medium">Action</th>
                <th className="py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {institutions.map((item) => (
                <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                  <td className="py-3 pr-4">
                    <Link
                      href={`/admin/institutions/${item.id}?from=${from}`}
                      className="font-medium text-brand-700 underline hover:text-brand-900"
                    >
                      {item.name}
                    </Link>
                    <div className="font-mono text-xs text-slate-400">{item.code}</div>
                  </td>
                  <td className="py-3 pr-4 text-slate-700">{item.official_email}</td>
                  {variant === "pending" && (
                    <td className="py-3 pr-4 text-slate-500">
                      {new Date(item.created_at).toLocaleDateString()}
                    </td>
                  )}
                  {variant === "approved" && (
                    <td className="py-3 pr-4">
                      <StatusBadge status="VALID" />
                    </td>
                  )}
                  <td className="py-3 pr-4">
                    {variant === "pending" && (
                      <div className="flex gap-2">
                        <button
                          className="btn btn-primary text-sm"
                          type="button"
                          onClick={() => onApprove(item.id)}
                        >
                          Approve
                        </button>
                        <button
                          className="btn btn-outline text-sm"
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
                      </div>
                    )}
                    {variant === "approved" && (
                      <div className="flex gap-2">
                        <Link
                          href={`/admin/institutions/${item.id}?from=approved`}
                          className="btn btn-outline text-sm"
                        >
                          View
                        </Link>
                        <button
                          className="btn btn-outline text-sm"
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
                      </div>
                    )}
                    {variant === "suspended" && (
                      <div className="flex gap-2">
                        <button
                          className="btn btn-primary text-sm"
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
                          className="btn btn-outline border-red-300 text-sm text-red-600 hover:bg-red-50"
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
                      </div>
                    )}
                  </td>
                  <td className="py-3">
                    <AdminOverflowMenu
                      compact
                      billingLabel="View in Billing"
                      onSelectBilling={onOpenBilling}
                    />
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

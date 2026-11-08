"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import ActivityChart from "@/components/charts/ActivityChart";
import { CardSkeleton } from "@/components/Skeleton";
import { getInstitutionAnalytics, type InstitutionAnalytics } from "@/lib/services/admin";
import { useSessionUser } from "@/lib/session-user";

const FIRST_ROWS = 12;

function localDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Every institution at a glance, and how much the whole platform is being used. Super administrator only. */
export default function InstitutionActivity() {
  const [data, setData] = useState<InstitutionAnalytics | null>(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  // Like the rest of the console, ask for nothing until the administrator is fully cleared: no pending password change and,
  // where the operator requires it, two-step sign-in already set up.
  const { user } = useSessionUser();
  const cleared = Boolean(user) && !user?.must_enroll_mfa && !user?.must_change_password;

  useEffect(() => {
    if (!cleared) return;
    let cancelled = false;
    getInstitutionAnalytics()
      .then((result) => !cancelled && setData(result))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [cleared]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = query.trim().toLowerCase();
    return [...(data.institutions ?? [])]
      .filter((row) => !needle || row.name.toLowerCase().includes(needle) || row.code.toLowerCase().includes(needle))
      .sort((a, b) => b.total_documents - a.total_documents || a.name.localeCompare(b.name));
  }, [data, query]);

  if (failed || !cleared) return null; // the rest of the overview still works
  if (!data) return <CardSkeleton />;

  const visible = showAll || query ? rows : rows.slice(0, FIRST_ROWS);
  const issued = data.trends.issuance_30d.map((item) => ({ day: item.date, count: item.count }));
  const checked = data.trends.verifications_30d.map((item) => ({ day: item.date, count: item.count }));

  return (
    <section className="space-y-4" aria-labelledby="institution-activity-heading">
      <h2 id="institution-activity-heading" className="text-lg font-semibold text-slate-900">
        Institution activity
      </h2>

      <div className="card min-w-0">
        <h3 className="text-sm font-semibold text-slate-900">Whole platform, last 30 days</h3>
        <div className="mt-3">
          <ActivityChart from={localDay(29)} to={localDay(0)} issued={issued} checked={checked} />
        </div>
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Documents by institution <span className="font-normal text-slate-500">({data.total_institutions})</span>
          </h3>
          {(data.institutions?.length ?? 0) > FIRST_ROWS && (
            <label className="min-w-[12rem]">
              <span className="sr-only">Search institutions</span>
              <input type="search" className="input w-full" placeholder="Search by name or code" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="mt-4 text-sm text-slate-600">{query ? "No institution matches that search." : "No institutions yet."}</p>
        ) : (
          <div className="mt-3">
            <table className="table-stack min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Institution</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 text-right font-medium">Documents</th>
                  <th className="py-2 pr-3 text-right font-medium">Active</th>
                  <th className="py-2 pr-3 text-right font-medium">Revoked</th>
                  <th className="py-2 pr-3 text-right font-medium">Disputed</th>
                  <th className="py-2 pr-3 text-right font-medium">Holders</th>
                  <th className="py-2 text-right font-medium">Staff</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.institution_id} className="border-b border-slate-100 last:border-b-0">
                    <td data-label="Institution" className="py-2.5 pr-3">
                      <Link href={`/admin/institutions/${row.institution_id}?from=${row.status === "approved" ? "approved" : row.status}`} className="tap font-semibold text-brand-700 hover:text-brand-900 hover:underline">
                        {row.name}
                      </Link>
                      <span className="block font-mono text-[11px] text-slate-400">{row.code}</span>
                    </td>
                    <td data-label="Status" className="py-2.5 pr-3 capitalize text-slate-700">{row.status}</td>
                    <td data-label="Documents" className="py-2.5 pr-3 text-right font-semibold tabular-nums text-slate-900">{row.total_documents.toLocaleString()}</td>
                    <td data-label="Active" className="py-2.5 pr-3 text-right tabular-nums">{row.active_documents.toLocaleString()}</td>
                    <td data-label="Revoked" className={`py-2.5 pr-3 text-right tabular-nums ${row.revoked_documents ? "font-semibold text-rose-700" : ""}`}>{row.revoked_documents.toLocaleString()}</td>
                    <td data-label="Disputed" className={`py-2.5 pr-3 text-right tabular-nums ${row.disputed_documents ? "font-semibold text-amber-700" : ""}`}>{row.disputed_documents.toLocaleString()}</td>
                    <td data-label="Holders" className="py-2.5 pr-3 text-right tabular-nums">{row.total_students.toLocaleString()}</td>
                    <td data-label="Staff" className="py-2.5 text-right tabular-nums">{row.total_staff.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!showAll && !query && rows.length > FIRST_ROWS && (
              <button type="button" className="tap mt-3 text-sm font-semibold text-brand-700 hover:text-brand-900" onClick={() => setShowAll(true)}>
                Show all {rows.length} institutions
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

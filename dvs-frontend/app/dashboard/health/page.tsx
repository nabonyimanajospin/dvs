"use client";

import { useEffect, useState } from "react";
import { resolveApiBase } from "@/lib/api";
import { CardSkeleton } from "@/components/Skeleton";

type HealthDetails = {
  status: "ok" | "degraded" | "error";
  checks: {
    app?: string;
    database?: string;
    storage?: string;
    redis?: string;
  };
  app?: string;
};

export default function SystemHealthPage() {
  const [data, setData] = useState<HealthDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(null);

  const fetchHealth = async () => {
    setLoading(true);
    setError(null);
    try {
      const apiBase = resolveApiBase();
      const res = await fetch(`${apiBase}/system/health`, { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`HTTP error ${res.status}`);
      }
      const json = (await res.json()) as { success: boolean; data: HealthDetails };
      setData(json.data);
      setLastChecked(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch health status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 15000); // refresh every 15s
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="container-page">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">System Health & Infrastructure</h1>
            <p className="text-sm text-slate-500">
              Real-time status monitoring for DDVS database, object storage, and Redis cache.
            </p>
          </div>
          <button
            onClick={fetchHealth}
            disabled={loading}
            className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? "Refreshing..." : "Refresh Status"}
          </button>
        </div>

        {lastChecked && (
          <p className="text-xs text-slate-400">
            Last checked: <span className="font-mono text-slate-600">{lastChecked}</span> (Auto-refreshes every 15s)
          </p>
        )}

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-semibold">Unable to connect to system health service</p>
            <p className="mt-1 text-xs">{error}</p>
          </div>
        )}

        {loading && !data && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading system health">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        )}

        {data && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Overall System</span>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    data.status === "ok"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {data.status.toUpperCase()}
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">{data.status === "ok" ? "Operational" : "Degraded"}</p>
              <p className="mt-1 text-xs text-slate-500">Application service status</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">PostgreSQL DB</span>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    data.checks.database === "ok"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {(data.checks.database || "unknown").toUpperCase()}
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {data.checks.database === "ok" ? "Connected" : "Error"}
              </p>
              <p className="mt-1 text-xs text-slate-500">Primary SQL database engine</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">File Storage</span>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    data.checks.storage === "ok"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {(data.checks.storage || "unknown").toUpperCase()}
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {data.checks.storage === "ok" ? "Available" : "Unavailable"}
              </p>
              <p className="mt-1 text-xs text-slate-500">PDF document store</p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Redis Cache</span>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    data.checks.redis === "ok"
                      ? "bg-emerald-100 text-emerald-800"
                      : data.checks.redis === "not_configured"
                      ? "bg-slate-100 text-slate-600"
                      : "bg-red-100 text-red-800"
                  }`}
                >
                  {(data.checks.redis || "unknown").toUpperCase()}
                </span>
              </div>
              <p className="mt-3 text-2xl font-bold text-slate-900">
                {data.checks.redis === "ok"
                  ? "Active"
                  : data.checks.redis === "not_configured"
                  ? "In-Memory Fallback"
                  : "Error"}
              </p>
              <p className="mt-1 text-xs text-slate-500">Rate limiting & verification cache</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

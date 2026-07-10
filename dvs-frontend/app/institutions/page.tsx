"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

type Institution = {
  name: string;
  code: string;
  website: string | null;
  logo_url: string | null;
  holder_label: string;
};

type ApiEnvelope<T> = { success: boolean; data: T };

export default function InstitutionsDirectoryPage() {
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const res = await apiFetch<ApiEnvelope<Institution[]>>("/verification/public/institutions");
        if (res.success) setInstitutions(res.data);
      } catch {
        // silently ignore
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  const filtered = search.trim()
    ? institutions.filter(
        (i) =>
          i.name.toLowerCase().includes(search.toLowerCase()) ||
          i.code.toLowerCase().includes(search.toLowerCase())
      )
    : institutions;

  return (
    <div className="container-page">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="mb-2">
          <Link href="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-brand-700 transition-colors">
            ← Back to Home
          </Link>
        </div>

        <div className="text-center">
          <h1 className="text-3xl font-extrabold text-brand-900">Trusted Institutions</h1>
          <p className="mt-2 text-slate-500 max-w-xl mx-auto">
            Every institution listed here has been reviewed and approved by the DDVS admin team.
            Their documents carry a verified digital seal.
          </p>
        </div>

        <div className="relative">
          <input
            type="text"
            className="input pl-10 w-full"
            placeholder="Search by name or code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">🔍</span>
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-20 rounded-2xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="card text-center text-slate-500 py-12">
            {search.trim()
              ? `No institutions found matching "${search}".`
              : "No approved institutions yet."}
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <>
            <p className="text-xs text-slate-400">{filtered.length} institution{filtered.length !== 1 ? "s" : ""} listed</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {filtered.map((inst) => (
                <div
                  key={inst.code}
                  className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm transition-all duration-200 hover:border-brand-400 hover:shadow-md hover:-translate-y-0.5"
                >
                  {inst.logo_url ? (
                    <img
                      src={inst.logo_url}
                      alt={inst.name}
                      className="h-14 w-14 shrink-0 rounded-xl object-contain border border-slate-100 bg-slate-50"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-lg font-extrabold text-brand-700 transition-all duration-200 group-hover:bg-brand-700 group-hover:text-white">
                      {inst.code.slice(0, 2)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    {inst.website ? (
                      <a
                        href={inst.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-bold text-brand-700 hover:underline truncate block"
                      >
                        {inst.name}
                      </a>
                    ) : (
                      <p className="text-sm font-bold text-slate-900 truncate">{inst.name}</p>
                    )}
                    <p className="font-mono text-xs text-slate-400 mt-0.5">{inst.code}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      <span className="inline-block rounded-full bg-green-50 border border-green-200 px-2 py-0.5 text-[10px] font-semibold text-green-700">
                        ✓ Verified
                      </span>
                      <span className="inline-block rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                        {inst.holder_label === "Student" ? "University" : inst.holder_label}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="text-center pt-4">
          <Link href="/register" className="btn btn-primary">
            Register Your Institution
          </Link>
        </div>
      </div>
    </div>
  );
}

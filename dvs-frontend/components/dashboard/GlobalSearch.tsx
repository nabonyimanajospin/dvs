"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDebounce } from "use-debounce";
import { apiFetchWithAuth } from "@/lib/api";
import type { ApiEnvelope } from "@/lib/api-types";

type SearchResultStudent = {
  id: string;
  student_number: string;
  full_name: string;
  program: string | null;
};

type SearchResultDocument = {
  id: string;
  public_document_id: string;
  document_type: string;
  holder_name: string | null;
};

type SearchResponse = {
  students: SearchResultStudent[];
  documents: SearchResultDocument[];
};

export default function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [debouncedQuery] = useDebounce(query, 300);
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const router = useRouter();
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!debouncedQuery.trim()) {
      setResults(null);
      return;
    }
    let ignore = false;
    async function search() {
      setLoading(true);
      try {
        const res = await apiFetchWithAuth<ApiEnvelope<SearchResponse>>(`/search?q=${encodeURIComponent(debouncedQuery)}`);
        if (!ignore && res.success) {
          setResults(res.data);
          setIsOpen(true);
        }
      } catch (e) {
        console.error("Search failed", e);
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    void search();
    return () => { ignore = true; };
  }, [debouncedQuery]);

  return (
    <div className="relative w-full max-w-md" ref={dropdownRef}>
      <input
        type="text"
        placeholder="Search students or credentials..."
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!e.target.value) setIsOpen(false);
        }}
        onFocus={() => { if (results) setIsOpen(true); }}
        className="w-full rounded-md border border-slate-300 px-4 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
      />
      {loading && <div className="absolute right-3 top-2.5 text-xs text-slate-400">...</div>}
      
      {isOpen && results && (
        <div className="absolute top-full mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg z-50 max-h-96 overflow-y-auto">
          {results.students.length === 0 && results.documents.length === 0 ? (
            <div className="p-3 text-sm text-slate-500">No results found.</div>
          ) : (
            <div className="py-2">
              {results.students.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-400 bg-slate-50">
                    Students
                  </div>
                  {results.students.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => {
                        setIsOpen(false);
                        router.push(`/dashboard/students/${s.id}`);
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 focus:bg-slate-50"
                    >
                      <div className="font-semibold text-slate-900">{s.full_name}</div>
                      <div className="text-xs text-slate-500">{s.student_number} • {s.program || "No program"}</div>
                    </button>
                  ))}
                </div>
              )}
              {results.documents.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-400 bg-slate-50">
                    Credentials
                  </div>
                  {results.documents.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => {
                        setIsOpen(false);
                        window.open(`/verify?id=${d.public_document_id}`, '_blank');
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 focus:bg-slate-50"
                    >
                      <div className="font-semibold text-slate-900">{d.holder_name || "Unknown"}</div>
                      <div className="text-xs text-slate-500">{d.document_type} • {d.public_document_id}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

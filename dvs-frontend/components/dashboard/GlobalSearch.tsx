"use client";

import { useState, useEffect, useId, useRef } from "react";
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
  // The search appears in the desktop header and in the phone layout, so its element ids must be unique per copy.
  const uid = useId();
  const inputId = `${uid}-input`;
  const listboxId = `${uid}-listbox`;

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
      {/* U03: combobox ARIA pattern for accessible search */}
      <div role="combobox" aria-expanded={isOpen} aria-haspopup="listbox" aria-owns={listboxId}>
        <label htmlFor={inputId} className="sr-only">
          Search students or credentials
        </label>
        <input
          id={inputId}
          type="search"
          role="searchbox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-label="Search students or credentials"
          placeholder="Search students or credentials..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!e.target.value) setIsOpen(false);
          }}
          onFocus={() => { if (results) setIsOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { setIsOpen(false); setQuery(""); }
          }}
          className="min-h-[44px] w-full rounded-md border border-slate-300 py-2 pl-4 pr-9 text-base focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 lg:min-h-0 lg:text-sm"
        />
        {/* U04: Accessible loading indicator */}
        {loading && (
          <div className="absolute right-3 top-3 lg:top-2.5" aria-live="polite" aria-label="Searching...">
            <svg className="animate-spin h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" aria-hidden="true">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
            </svg>
          </div>
        )}
      </div>

      {/* U03: sr-only live region for screen-reader result announcements */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {!loading && results && isOpen
          ? `${results.students.length + results.documents.length} results found`
          : ""}
      </div>

      {isOpen && results && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Search results"
          className="absolute top-full mt-1 w-full rounded-md border border-slate-200 bg-white shadow-lg z-50 max-h-96 overflow-y-auto"
        >
          {results.students.length === 0 && results.documents.length === 0 ? (
            <li role="option" aria-selected="false" className="p-3 text-sm text-slate-500">
              No results found for &ldquo;{query}&rdquo;
            </li>
          ) : (
            <div className="py-2">
              {results.students.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-slate-500 bg-slate-50" aria-hidden="true">
                    Students
                  </div>
                  {results.students.map((s) => (
                    <li
                      key={s.id}
                      role="option"
                      aria-selected="false"
                    >
                      <button
                        onClick={() => {
                          setIsOpen(false);
                          router.push(`/dashboard/students/${s.id}`);
                        }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 focus:bg-slate-100 focus:outline-none rounded"
                        aria-label={`Student: ${s.full_name}, ${s.student_number}`}
                      >
                        <div className="font-semibold text-slate-900">{s.full_name}</div>
                        <div className="text-xs text-slate-500">{s.student_number} • {s.program || "No program"}</div>
                      </button>
                    </li>
                  ))}
                </div>
              )}
              {results.documents.length > 0 && (
                <div>
                  <div className="px-3 py-1 text-xs font-semibold uppercase tracking-wider text-slate-500 bg-slate-50" aria-hidden="true">
                    Credentials
                  </div>
                  {results.documents.map((d) => (
                    <li
                      key={d.id}
                      role="option"
                      aria-selected="false"
                    >
                      <button
                        onClick={() => {
                          setIsOpen(false);
                          window.open(`/verify?id=${d.public_document_id}`, "_blank", "noopener noreferrer");
                        }}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-slate-50 focus:bg-slate-100 focus:outline-none rounded"
                        aria-label={`Credential for ${d.holder_name || "Unknown"}: ${d.document_type}, ID ${d.public_document_id}`}
                      >
                        <div className="font-semibold text-slate-900">{d.holder_name || "Unknown"}</div>
                        <div className="text-xs text-slate-500">{d.document_type} • {d.public_document_id}</div>
                      </button>
                    </li>
                  ))}
                </div>
              )}
            </div>
          )}
        </ul>
      )}
    </div>
  );
}

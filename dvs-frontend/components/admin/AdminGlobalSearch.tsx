"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Building2, FileText, Loader2, Search, UserRound, X } from "lucide-react";
import { useDebounce } from "use-debounce";

import { apiFetchWithAuth } from "@/lib/api";

type Results = {
  institutions: Array<{ id: string; name: string; code: string; status: string }>;
  users: Array<{ id: string; email: string; role: string; is_active: boolean; institution_name: string | null }>;
  documents: Array<{ public_document_id: string; holder_name: string | null; document_type: string; status: string; institution_name: string | null }>;
};
type Hit = { key: string; group: "Institutions" | "Users" | "Documents"; title: string; detail: string; href: string };
type ApiEnvelope<T> = { success: boolean; data: T; error?: { message: string } | null };

const EMPTY: Results = { institutions: [], users: [], documents: [] };
const words = (value: string) => value.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Every result as one list, in the order shown, so the arrow keys move through all groups. */
function toHits(results: Results): Hit[] {
  return [
    ...results.institutions.map((item) => ({
      key: `i-${item.id}`,
      group: "Institutions" as const,
      title: item.name,
      detail: `${item.code} · ${words(item.status)}`,
      href: `/admin/institutions/${item.id}`,
    })),
    ...results.users.map((item) => ({
      key: `u-${item.id}`,
      group: "Users" as const,
      title: item.email,
      detail: [words(item.role), item.institution_name, item.is_active ? null : "Deactivated"].filter(Boolean).join(" · "),
      href: `/admin?tab=manage_users&q=${encodeURIComponent(item.email)}`,
    })),
    ...results.documents.map((item) => ({
      key: `d-${item.public_document_id}`,
      group: "Documents" as const,
      title: item.public_document_id,
      detail: [item.holder_name, item.institution_name, words(item.status)].filter(Boolean).join(" · "),
      href: `/admin?tab=documents&q=${encodeURIComponent(item.public_document_id)}`,
    })),
  ];
}

const GROUP_ICONS = { Institutions: Building2, Users: UserRound, Documents: FileText };

/**
 * The platform administrator's search: a round button that opens into a search field when the pointer rests on it,
 * when it is tapped, or with Ctrl+K. One box finds institutions, users and documents and goes straight to them.
 */
export default function AdminGlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced] = useDebounce(query.trim(), 250);
  const [results, setResults] = useState<Results>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const latest = useRef(0);
  const listId = useId();
  const hits = useMemo(() => toHits(results), [results]);
  const showPanel = open && debounced.length >= 2;

  useEffect(() => {
    if (debounced.length < 2) {
      setResults(EMPTY);
      setFailed(false);
      return;
    }
    const request = ++latest.current;
    setLoading(true);
    apiFetchWithAuth<ApiEnvelope<Results>>(`/admin/search?q=${encodeURIComponent(debounced)}`)
      .then((res) => {
        if (request !== latest.current) return;
        if (!res.success) throw new Error(res.error?.message || "Search failed");
        setResults(res.data);
        setFailed(false);
        setActive(0);
      })
      .catch(() => {
        if (request === latest.current) {
          setResults(EMPTY);
          setFailed(true);
        }
      })
      .finally(() => {
        if (request === latest.current) setLoading(false);
      });
  }, [debounced]);

  // Ctrl+K (or Cmd+K) opens the search from anywhere in the console.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => inputRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function openSearch() {
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  function close() {
    setOpen(false);
    setQuery("");
    setResults(EMPTY);
  }
  function go(hit: Hit) {
    close();
    router.push(hit.href);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      close();
      return;
    }
    if (!hits.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (index + 1) % hits.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (index - 1 + hits.length) % hits.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(hits[active] ?? hits[0]);
    }
  }

  // An empty, unfocused search folds back into the circle when the pointer leaves it.
  function onPointerLeave(event: React.PointerEvent) {
    if (event.pointerType === "mouse" && !query && document.activeElement !== inputRef.current) setOpen(false);
  }

  return (
    <div
      ref={rootRef}
      className="relative print:hidden"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setOpen(true);
      }}
      onPointerLeave={onPointerLeave}
    >
      <div
        className={`flex h-11 items-center overflow-hidden rounded-full border bg-white shadow-sm transition-[width,border-color,box-shadow] duration-300 ease-out ${
          open ? "w-[min(22rem,calc(100vw-2rem))] border-brand-300 ring-4 ring-brand-50" : "w-11 border-slate-200 hover:border-brand-300"
        }`}
      >
        <button
          type="button"
          onClick={openSearch}
          aria-label="Search the platform"
          title="Search the platform (Ctrl+K)"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          tabIndex={open ? -1 : 0}
        >
          {loading ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : <Search className="h-[18px] w-[18px]" aria-hidden="true" />}
        </button>
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPanel && hits[active] ? `${listId}-${active}` : undefined}
          aria-label="Search institutions, users and documents"
          placeholder="Institutions, users, documents…"
          tabIndex={open ? 0 : -1}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className={`h-full min-w-0 flex-1 bg-transparent pr-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden ${
            open ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />
        {open && query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="mr-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {showPanel && (
        <div
          id={listId}
          role="listbox"
          aria-label="Search results"
          className="absolute right-0 z-50 mt-2 max-h-[70vh] w-[min(26rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white py-2 shadow-xl"
        >
          {failed ? (
            <p className="px-4 py-3 text-sm text-slate-600">Search is not available right now. Please try again.</p>
          ) : hits.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-600">{loading ? "Searching…" : `Nothing matches “${debounced}”.`}</p>
          ) : (
            (["Institutions", "Users", "Documents"] as const).map((group) => {
              const inGroup = hits.map((hit, index) => ({ hit, index })).filter(({ hit }) => hit.group === group);
              if (!inGroup.length) return null;
              const Icon = GROUP_ICONS[group];
              return (
                <div key={group} role="group" aria-label={group} className="py-1">
                  <p className="px-4 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">{group}</p>
                  {inGroup.map(({ hit, index }) => (
                    <div
                      key={hit.key}
                      id={`${listId}-${index}`}
                      role="option"
                      aria-selected={index === active}
                      onPointerEnter={() => setActive(index)}
                      onPointerDown={(event) => event.preventDefault()}
                      onClick={() => go(hit)}
                      className={`mx-2 flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 ${index === active ? "bg-brand-50" : ""}`}
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden="true">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className={`block truncate text-sm font-medium text-slate-900 ${group === "Documents" ? "font-mono" : ""}`}>{hit.title}</span>
                        {hit.detail && <span className="block truncate text-xs text-slate-500">{hit.detail}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

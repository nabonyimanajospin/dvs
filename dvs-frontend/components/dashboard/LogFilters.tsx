"use client";

import { Search, X } from "lucide-react";
import { dateRangeProblem, EMPTY_LOG_FILTERS, hasActiveFilters, type LogFilterValues } from "@/lib/log-filters";

type LogFiltersProps = {
  value: LogFilterValues;
  onChange: (next: LogFilterValues) => void;
  searchLabel: string;
  searchPlaceholder: string;
  /** Pass a list to show an outcome picker. Leave out to hide it. */
  outcomes?: { value: string; label: string }[];
};

/** A search box, optional outcome picker and a date range. Works on a phone: it wraps. */
export default function LogFilters({ value, onChange, searchLabel, searchPlaceholder, outcomes }: LogFiltersProps) {
  const set = (patch: Partial<LogFilterValues>) => onChange({ ...value, ...patch });
  const problem = dateRangeProblem(value);

  return (
    <div className="space-y-2" role="search" aria-label={searchLabel}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="relative min-w-[14rem] flex-1">
          <span className="sr-only">{searchLabel}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="search"
            className="input !pl-9"
            placeholder={searchPlaceholder}
            value={value.search}
            onChange={(event) => set({ search: event.target.value })}
          />
        </label>

        {outcomes && (
          <label className="text-xs font-medium text-slate-500">
            Result
            <select className="input mt-1" value={value.outcome} onChange={(event) => set({ outcome: event.target.value })}>
              <option value="">All results</option>
              {outcomes.map((outcome) => (
                <option key={outcome.value} value={outcome.value}>
                  {outcome.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="text-xs font-medium text-slate-500">
          From
          <input
            type="date"
            className="input mt-1"
            value={value.dateFrom}
            max={value.dateTo || undefined}
            onChange={(event) => set({ dateFrom: event.target.value })}
          />
        </label>
        <label className="text-xs font-medium text-slate-500">
          To
          <input
            type="date"
            className="input mt-1"
            value={value.dateTo}
            min={value.dateFrom || undefined}
            onChange={(event) => set({ dateTo: event.target.value })}
          />
        </label>

        {hasActiveFilters(value) && (
          <button type="button" className="btn btn-outline gap-1 text-xs" onClick={() => onChange(EMPTY_LOG_FILTERS)}>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        )}
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
    </div>
  );
}

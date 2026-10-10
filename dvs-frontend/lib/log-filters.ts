/** Filters shared by the institution's verification and audit-log pages. */
export type LogFilterValues = {
  search: string;
  /** Only used by the verification list. */
  outcome: string;
  /** Days as YYYY-MM-DD, the same format the API expects. */
  dateFrom: string;
  dateTo: string;
};

export const EMPTY_LOG_FILTERS: LogFilterValues = { search: "", outcome: "", dateFrom: "", dateTo: "" };

export function hasActiveFilters(values: LogFilterValues): boolean {
  return Boolean(values.search.trim() || values.outcome || values.dateFrom || values.dateTo);
}

/** Query-string parts for the filters that are set. Empty filters are left out. */
export function logFilterParams(values: LogFilterValues): URLSearchParams {
  const params = new URLSearchParams();
  if (values.search.trim()) params.set("search", values.search.trim());
  if (values.outcome) params.set("outcome", values.outcome);
  if (values.dateFrom) params.set("date_from", values.dateFrom);
  if (values.dateTo) params.set("date_to", values.dateTo);
  return params;
}

/** A reason to show next to the dates when they cannot work, or null. */
export function dateRangeProblem(values: LogFilterValues): string | null {
  if (values.dateFrom && values.dateTo && values.dateTo < values.dateFrom) {
    return "The end date is before the start date.";
  }
  return null;
}

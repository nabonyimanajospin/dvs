"use client";

import { usePathname } from "next/navigation";

import GlobalSearch from "@/components/dashboard/GlobalSearch";

/** Lists with their own search: on a phone they show only that one, so there are never two search boxes on screen. */
const PAGES_WITH_OWN_SEARCH = [
  "/dashboard/documents",
  "/dashboard/documents/pending",
  "/dashboard/documents/new",
  "/dashboard/documents/bulk",
  "/dashboard/students",
  "/dashboard/verifications",
  "/dashboard/audit-logs",
];

/** The search across students and credentials, under the header on phones (the desktop header has its own). */
export default function PhoneGlobalSearch() {
  const pathname = usePathname() ?? "";
  if (PAGES_WITH_OWN_SEARCH.includes(pathname)) return null;
  return (
    <div className="border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
      <GlobalSearch />
    </div>
  );
}

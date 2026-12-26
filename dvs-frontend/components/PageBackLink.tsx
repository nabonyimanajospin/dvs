"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

const LABELS: Record<string, string> = {
  documents: "documents",
  students: "students",
  institutions: "institutions",
  batches: "batches",
  templates: "templates",
  reports: "reports",
  billing: "billing",
};

function nice(segment: string) {
  return LABELS[segment] ?? segment.replace(/-/g, " ");
}

const INSTITUTION_LISTS = ["pending", "approved", "suspended", "archived"];

/** An institution's page has no list page above it: the lists are tabs of the admin console, and "from" says which one. */
function parentHref(parent: string, from: string | null) {
  if (parent !== "/admin/institutions") return parent;
  return `/admin?tab=${from && INSTITUTION_LISTS.includes(from) ? from : "approved"}`;
}

type Props = {
  root: string;
  rootLabel: string;
  /** Pages reachable from the phone tab bar: their back link is shown only on larger screens. */
  hideOnPhoneFor?: string[];
};

/**
 * The one "back" link on every screen that is not the section's front page.
 * It goes to the page one level up (not to wherever the browser happened to be before),
 * so it always lands somewhere that makes sense, even after a refresh or a pasted link.
 */
export default function PageBackLink(props: Props) {
  // Reading the address's query needs a boundary, so that pages can still be prepared in advance.
  return (
    <Suspense fallback={null}>
      <BackLink {...props} />
    </Suspense>
  );
}

function BackLink({ root, rootLabel, hideOnPhoneFor = [] }: Props) {
  const pathname = usePathname() ?? "";
  const from = useSearchParams().get("from");
  const parts = pathname.split("/").filter(Boolean);
  const rootParts = root.split("/").filter(Boolean);
  if (parts.length <= rootParts.length) return null;
  // Steps a person must finish before using the portal have nothing sensible to go back to.
  if (pathname.startsWith("/dashboard/terms") || pathname.startsWith("/dashboard/change-password")) return null;
  const parentParts = parts.slice(0, -1);
  const parent = `/${parentParts.join("/")}`;
  const atRoot = parentParts.length === rootParts.length;
  const label = atRoot ? rootLabel : nice(parentParts[parentParts.length - 1]);
  return (
    <nav aria-label="Back" className={`px-4 pt-4 sm:px-6 ${hideOnPhoneFor.includes(pathname) ? "hidden lg:block" : ""}`}>
      <Link href={parentHref(parent, from)} className="tap inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {label}
      </Link>
    </nav>
  );
}

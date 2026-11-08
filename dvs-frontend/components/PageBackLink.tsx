"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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

/**
 * A "back" link on every screen that is not the section's front page.
 * It goes to the page one level up (not to wherever the browser happened to be before),
 * so it always lands somewhere that makes sense, even after a refresh or a pasted link.
 */
export default function PageBackLink({
  root,
  rootLabel,
  hideOnPhoneFor = [],
}: {
  root: string;
  rootLabel: string;
  /** Pages reachable from the phone tab bar: their back link is shown only on larger screens. */
  hideOnPhoneFor?: string[];
}) {
  const pathname = usePathname() ?? "";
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
      <Link href={parent} className="tap inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-brand-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {label}
      </Link>
    </nav>
  );
}

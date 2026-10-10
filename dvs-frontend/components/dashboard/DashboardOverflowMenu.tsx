"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";

const OVERFLOW_LINKS = [
  { href: "/dashboard/billing", label: "Plan & Billing", roles: ["institution_admin"] as const },
  { href: "/dashboard/terms?view=1", label: "Terms of Use", roles: ["institution_admin"] as const },
];

function MenuIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
      <rect x="2" y="4" width="14" height="1.8" rx="0.9" />
      <rect x="2" y="8.1" width="14" height="1.8" rx="0.9" />
      <rect x="2" y="12.2" width="14" height="1.8" rx="0.9" />
    </svg>
  );
}

export default function DashboardOverflowMenu({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const { user } = useDashboardAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const links = OVERFLOW_LINKS.filter((l) => (l.roles as readonly string[]).includes(getEffectiveRole(user)));

  useEffect(() => {
    if (links.length === 0) return;
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [links.length]);

  if (links.length === 0) return null;

  return (
    <div className="relative mt-3 border-t border-slate-100 pt-3 px-2" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="More dashboard sections"
        title={compact ? "More dashboard sections" : undefined}
        className={`flex min-h-10 w-full items-center rounded-xl text-sm font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${compact ? "justify-center px-2" : "gap-2 px-3"}`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <MenuIcon />
        {!compact && "More"}
      </button>
      {open && (
        <div className={`absolute z-50 mb-1 rounded-xl border border-slate-200 bg-white py-1 shadow-lg ${compact ? "bottom-0 left-full ml-2 w-48" : "bottom-full left-2 right-2"}`}>
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className={`flex items-center gap-2 px-3 py-2 text-sm ${
                pathname === link.href ? "bg-brand-50 text-brand-800 font-medium" : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

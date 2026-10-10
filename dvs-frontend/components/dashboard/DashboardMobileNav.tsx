"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { useDashboardAuth } from "@/lib/dashboard-auth";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import { getDashboardNavItems, isDashboardNavActive } from "@/lib/permissions";
import { getEffectiveRole } from "@/lib/services/auth";

export default function DashboardMobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useDashboardAuth();
  const { holderLabelPlural } = useInstitutionSettings();
  const effectiveRole = getEffectiveRole(user);
  const items = useMemo(
    () => getDashboardNavItems(effectiveRole, holderLabelPlural),
    [effectiveRole, holderLabelPlural],
  );

  useEffect(() => {
    for (const item of items) {
      router.prefetch(item.href);
    }
  }, [items, router]);

  return (
    <nav
      aria-label="Dashboard sections"
      className="scroll-fade-x flex gap-2 border-b border-slate-200 bg-white px-3 py-2 lg:hidden"
    >
      {items.map((item) => {
        const active = isDashboardNavActive(pathname, item.href, item.alsoActiveFor);
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch
            scroll
            aria-current={active ? "page" : undefined}
            className={`flex min-h-[44px] shrink-0 items-center rounded-lg px-3.5 py-2 text-sm transition-all ${
              active
                ? "bg-brand-600 text-white font-semibold shadow-sm"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-100 font-medium"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

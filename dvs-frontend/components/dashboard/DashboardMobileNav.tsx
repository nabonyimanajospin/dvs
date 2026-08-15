"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { useDashboardAuth } from "@/lib/dashboard-auth";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import { DASHBOARD_NAV_ITEMS } from "@/lib/permissions";

export default function DashboardMobileNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useDashboardAuth();
  const { holderLabelPlural } = useInstitutionSettings();
  const items = useMemo(
    () =>
      DASHBOARD_NAV_ITEMS.filter((item) => item.roles.includes(user.role)).map((item) =>
        item.href === "/dashboard/students" ? { ...item, label: holderLabelPlural } : item,
      ),
    [user.role, holderLabelPlural],
  );

  useEffect(() => {
    for (const item of items) {
      router.prefetch(item.href);
    }
  }, [items, router]);

  return (
    <nav
      aria-label="Dashboard sections"
      className="flex gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => {
        const active =
          item.href === "/dashboard"
            ? pathname === "/dashboard"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            prefetch
            scroll
            className={`flex min-h-[44px] shrink-0 items-center rounded-lg px-3.5 py-2 text-sm font-medium ${
              active ? "bg-brand-50 text-brand-800" : "text-slate-600 active:bg-slate-100"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useDashboardAuth } from "@/lib/dashboard-auth";
import { DASHBOARD_NAV_ITEMS } from "@/lib/permissions";

export default function DashboardMobileNav() {
  const pathname = usePathname();
  const { user } = useDashboardAuth();
  const items = DASHBOARD_NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  return (
    <nav className="flex gap-2 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
      {items.map((item) => {
        const active =
          item.href === "/dashboard"
            ? pathname === "/dashboard"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${
              active ? "bg-brand-50 text-brand-800" : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

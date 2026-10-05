"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";

import { ADMIN_NAV_GROUPS, adminTabHref } from "@/lib/admin-nav";

type AdminMobileNavProps = {
  activeTab: string;
};

export default function AdminMobileNav({ activeTab }: AdminMobileNavProps) {
  const router = useRouter();
  const items = useMemo(
    () => ADMIN_NAV_GROUPS.flatMap((group) => group.items.map((item) => ({ ...item, group: group.label }))),
    [],
  );

  useEffect(() => {
    for (const item of items) {
      router.prefetch(adminTabHref(item.id));
    }
  }, [items, router]);

  return (
    <nav
      aria-label="Administration"
      className="scroll-fade-x flex gap-2 border-b border-slate-200 bg-white px-3 py-2 lg:hidden"
    >
      {items.map((item) => {
        const active = activeTab === item.id;
        return (
          <Link
            key={item.id}
            href={adminTabHref(item.id)}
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

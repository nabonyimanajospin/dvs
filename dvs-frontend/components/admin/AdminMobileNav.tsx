"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";

import { adminTabHref, getAdminNavGroups } from "@/lib/admin-nav";
import { useAdminAuth } from "@/lib/admin-auth";

type AdminMobileNavProps = {
  activeTab: string;
};

export default function AdminMobileNav({ activeTab }: AdminMobileNavProps) {
  const router = useRouter();
  const { user } = useAdminAuth();
  const navRef = useRef<HTMLElement>(null);
  const items = useMemo(
    () => getAdminNavGroups(user.role).flatMap((group) => group.items.map((item) => ({ ...item, group: group.label }))),
    [user.role],
  );

  useEffect(() => {
    for (const item of items) {
      router.prefetch(adminTabHref(item.id));
    }
  }, [items, router]);

  // Bring the current section into view so it is never hidden off the edge of the strip.
  useEffect(() => {
    navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [activeTab, items]);

  return (
    <nav
      ref={navRef}
      aria-label="Administration"
      className="scroll-fade-x flex gap-2 border-b border-slate-200 bg-white px-3 py-2 lg:hidden print:hidden"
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

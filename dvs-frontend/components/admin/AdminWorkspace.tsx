"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import AdminTabBar from "@/components/admin/AdminTabBar";
import PageBackLink from "@/components/PageBackLink";
import AdminSidebarGate from "@/components/admin/AdminSidebarGate";
import { resolveAdminActiveTab } from "@/lib/admin-nav";

export default function AdminWorkspace({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = resolveAdminActiveTab(pathname, searchParams.get("tab"), searchParams.get("from"));

  return (
    <div className="admin-workspace mx-auto flex min-h-[calc(100dvh-var(--ddvs-header-h))] max-w-[1600px]">
      <AdminSidebarGate activeTab={active} />
      {/* Room on phones for the bottom tab bar */}
      <div className="min-w-0 flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <Suspense fallback={null}>
          <AdminTabBar activeTab={active} />
        </Suspense>
        <PageBackLink root="/admin" rootLabel="the admin console" />
        {children}
      </div>
    </div>
  );
}

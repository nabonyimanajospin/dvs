import type { ReactNode } from "react";

import BackendStatusBanner from "@/components/BackendStatusBanner";
import DashboardRoleGuard from "@/components/DashboardRoleGuard";
import DashboardMobileNav from "@/components/dashboard/DashboardMobileNav";
import DashboardSidebarGate from "@/components/dashboard/DashboardSidebarGate";
import SupportContactGate from "@/components/dashboard/SupportContactGate";
import { DashboardAuthProvider } from "@/lib/dashboard-auth";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <DashboardAuthProvider>
      <BackendStatusBanner />
      <DashboardRoleGuard>
        <DashboardMobileNav />
        <div className="flex min-h-[calc(100vh-var(--ddvs-dash-top))]">
          <DashboardSidebarGate />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
        <SupportContactGate />
      </DashboardRoleGuard>
    </DashboardAuthProvider>
  );
}

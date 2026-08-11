import type { ReactNode } from "react";

import DashboardRoleGuard from "@/components/DashboardRoleGuard";
import DashboardMobileNav from "@/components/dashboard/DashboardMobileNav";
import DashboardSidebar from "@/components/dashboard/DashboardSidebar";
import { DashboardAuthProvider } from "@/lib/dashboard-auth";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <DashboardAuthProvider>
      <DashboardRoleGuard>
        <DashboardMobileNav />
        <div className="flex min-h-[calc(100vh-73px)]">
          <DashboardSidebar />
          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </DashboardRoleGuard>
    </DashboardAuthProvider>
  );
}

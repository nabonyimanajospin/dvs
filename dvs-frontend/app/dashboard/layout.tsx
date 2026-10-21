import type { ReactNode } from "react";

import BackendStatusBanner from "@/components/BackendStatusBanner";
import DashboardRoleGuard from "@/components/DashboardRoleGuard";
import DashboardMobileNav from "@/components/dashboard/DashboardMobileNav";
import DashboardSidebarGate from "@/components/dashboard/DashboardSidebarGate";
import SupportContactGate from "@/components/dashboard/SupportContactGate";
import GlobalSearch from "@/components/dashboard/GlobalSearch";
import AnnouncementFeed from "@/components/dashboard/AnnouncementFeed";
import PageBackLink from "@/components/PageBackLink";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { DashboardAuthProvider } from "@/lib/dashboard-auth";
import { BillingProvider } from "@/lib/billing-context";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <DashboardAuthProvider>
      <ErrorBoundary>
        <BackendStatusBanner />
        <DashboardRoleGuard>
          <BillingProvider>
            <DashboardMobileNav />
            <div className="border-b border-slate-200 bg-white px-3 py-2 lg:hidden">
              <GlobalSearch />
            </div>
            <div className="flex min-h-[calc(100vh-var(--ddvs-dash-top))]">
              <DashboardSidebarGate />
              <div className="min-w-0 flex-1 flex flex-col">
                <header className="sticky top-0 z-40 hidden w-full border-b border-slate-200 bg-white/80 backdrop-blur-md px-6 py-3 lg:flex lg:items-center lg:justify-between">
                  <div className="flex-1">
                    <GlobalSearch />
                  </div>
                </header>
                {/* pb-20 on phones: room for the floating chat button, so it never sits on the last button */}
                <div className="flex-1 pb-20 lg:pb-0">
                  <AnnouncementFeed />
                  <PageBackLink root="/dashboard" rootLabel="overview" />
                  <ErrorBoundary>
                    {children}
                  </ErrorBoundary>
                </div>
              </div>
            </div>
            <SupportContactGate />
          </BillingProvider>
        </DashboardRoleGuard>
      </ErrorBoundary>
    </DashboardAuthProvider>
  );
}

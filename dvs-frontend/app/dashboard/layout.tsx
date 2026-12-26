import { Suspense, type ReactNode } from "react";

import BackendStatusBanner from "@/components/BackendStatusBanner";
import DashboardRoleGuard from "@/components/DashboardRoleGuard";
import DashboardTabBar from "@/components/dashboard/DashboardTabBar";
import DashboardSidebarGate from "@/components/dashboard/DashboardSidebarGate";
import SupportContactGate from "@/components/dashboard/SupportContactGate";
import GlobalSearch from "@/components/dashboard/GlobalSearch";
import PhoneGlobalSearch from "@/components/dashboard/PhoneGlobalSearch";
import AnnouncementFeed from "@/components/dashboard/AnnouncementFeed";
import PageBackLink from "@/components/PageBackLink";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { DashboardAuthProvider } from "@/lib/dashboard-auth";
import { ACCOUNT_MENU_ITEMS, DASHBOARD_NAV_ITEMS } from "@/lib/permissions";

// Main sections are one tap away in the phone tab bar, so their "back to overview" link is only shown on larger screens.
const SECTION_PATHS = [...DASHBOARD_NAV_ITEMS, ...ACCOUNT_MENU_ITEMS].map((item) => item.href.split("?")[0]);
import { BillingProvider } from "@/lib/billing-context";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <DashboardAuthProvider>
      <ErrorBoundary>
        <BackendStatusBanner />
        <DashboardRoleGuard>
          <BillingProvider>
            <Suspense fallback={null}>
              <DashboardTabBar />
            </Suspense>
            <PhoneGlobalSearch />
            <div className="flex min-h-[calc(100vh-var(--ddvs-dash-top))]">
              <DashboardSidebarGate />
              <div className="min-w-0 flex-1 flex flex-col">
                <header className="sticky top-0 z-40 hidden w-full border-b border-slate-200 bg-white/80 backdrop-blur-md px-6 py-3 lg:flex lg:items-center lg:justify-between">
                  <div className="flex-1">
                    <GlobalSearch />
                  </div>
                  <SupportContactGate className="ml-4 shrink-0" />
                </header>
                {/* Room on phones for the bottom tab bar, so it never covers the last button */}
                <div className="flex-1 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0">
                  <AnnouncementFeed />
                  <PageBackLink root="/dashboard" rootLabel="overview" hideOnPhoneFor={SECTION_PATHS} />
                  <ErrorBoundary>
                    {children}
                  </ErrorBoundary>
                  <SupportContactGate className="flex justify-center px-4 pb-4 lg:hidden" />
                </div>
              </div>
            </div>
          </BillingProvider>
        </DashboardRoleGuard>
      </ErrorBoundary>
    </DashboardAuthProvider>
  );
}

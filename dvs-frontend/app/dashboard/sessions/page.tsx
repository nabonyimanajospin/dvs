"use client";

import PageHeader from "@/components/PageHeader";
import SessionsPanel from "@/components/account/SessionsPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";

export default function SessionsPage() {
  useDashboardAuth();
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <PageHeader title="Devices and sessions" subtitle="See every device that is signed in to your account, and end the ones you do not use." />
      <SessionsPanel />
    </div>
  );
}

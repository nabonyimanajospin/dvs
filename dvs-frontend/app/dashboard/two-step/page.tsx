"use client";

import PageHeader from "@/components/PageHeader";
import TwoStepPanel from "@/components/account/TwoStepPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";

export default function TwoStepPage() {
  useDashboardAuth();
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <PageHeader title="Two-step sign-in" subtitle="Protect your account with a code from your phone, in addition to your password." />
      <TwoStepPanel />
    </div>
  );
}

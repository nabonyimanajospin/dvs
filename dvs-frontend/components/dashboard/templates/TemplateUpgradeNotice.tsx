"use client";

import Link from "next/link";

import PageHeader from "@/components/PageHeader";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";

export default function TemplateUpgradeNotice() {
  const { user } = useDashboardAuth();
  const canManageBilling = getEffectiveRole(user) === "institution_admin";

  return (
    <div className="container-page py-8">
      <PageHeader title="Document Templates" subtitle="Bulk generate documents from an approved template." />
      <section className="mt-8 rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-950" aria-labelledby="template-upgrade-title">
        <h2 id="template-upgrade-title" className="text-lg font-semibold">Plan access required</h2>
        <p className="mt-2 text-sm leading-6">
          Template generation is available on Growth, Institutional, Professional, and Enterprise plans.
        </p>
        {canManageBilling ? (
          <Link href="/dashboard/billing" className="btn btn-primary mt-4 inline-flex">Review your plan</Link>
        ) : (
          <p className="mt-4 text-sm font-medium">Ask your institution administrator to review the subscription.</p>
        )}
      </section>
    </div>
  );
}

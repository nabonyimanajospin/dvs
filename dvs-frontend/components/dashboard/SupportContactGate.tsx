"use client";

import SupportContactPanel from "@/components/dashboard/SupportContactPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";

/**
 * "Want to talk to admin?" for institution staff. It is part of the page, never floating over it: in the top bar on a
 * wide screen, and after the page's content on a phone or tablet.
 */
export default function SupportContactGate({ className }: { className?: string }) {
  const { user } = useDashboardAuth();
  const role = getEffectiveRole(user);
  if (role !== "institution_admin" && role !== "registrar" && role !== "auditor") return null;
  return (
    <div className={className}>
      <SupportContactPanel />
    </div>
  );
}

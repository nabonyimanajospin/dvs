"use client";

import SupportContactPanel from "@/components/dashboard/SupportContactPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { getEffectiveRole } from "@/lib/services/auth";

/** Floating “Want to talk to admin?” — institution staff (admin, registrar, auditor). */
export default function SupportContactGate() {
  const { user } = useDashboardAuth();
  const role = getEffectiveRole(user);
  if (role !== "institution_admin" && role !== "registrar" && role !== "auditor") return null;
  return <SupportContactPanel />;
}

"use client";

import SupportContactPanel from "@/components/dashboard/SupportContactPanel";
import { useDashboardAuth } from "@/lib/dashboard-auth";

/** Floating “Want to talk to admin?” — institution admins only. */
export default function SupportContactGate() {
  const { user } = useDashboardAuth();
  if (user.role !== "institution_admin") return null;
  return <SupportContactPanel />;
}

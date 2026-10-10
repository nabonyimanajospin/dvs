"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

import { CardSkeleton } from "@/components/Skeleton";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import {
  canAccessDashboardPath,
  hasPermission,
  type DashboardPermission,
} from "@/lib/permissions";
import { getEffectiveRole } from "@/lib/services/auth";

type DashboardRoleGuardProps = {
  children: React.ReactNode;
  /** Explicit permission override (e.g. pages not in route rules). */
  permission?: DashboardPermission;
  fallbackHref?: string;
};

export default function DashboardRoleGuard({
  children,
  permission,
  fallbackHref = "/dashboard",
}: DashboardRoleGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useDashboardAuth();
  const role = getEffectiveRole(user);

  const required =
    permission ?? null;
  const allowed = required
    ? hasPermission(role, required)
    : canAccessDashboardPath(role, pathname);

  useEffect(() => {
    if (!allowed) {
      router.replace(fallbackHref);
    }
  }, [allowed, fallbackHref, router]);

  if (!allowed) {
    return (
      <div className="container-page py-10">
        <div className="mx-auto max-w-md">
          <CardSkeleton />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

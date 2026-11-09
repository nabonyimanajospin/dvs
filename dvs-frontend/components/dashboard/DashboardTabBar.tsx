"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FileText } from "lucide-react";

import MobileTabBar, { usePhoneWidth, type MoreGroup, type TabItem } from "@/components/mobile/MobileTabBar";
import { apiFetchWithAuth } from "@/lib/api";
import { useDashboardAuth } from "@/lib/dashboard-auth";
import { ACCOUNT_ICONS, DASHBOARD_NAV_ICONS } from "@/lib/dashboard-nav-icons";
import { useInstitutionSettings } from "@/lib/hooks/useInstitutionSettings";
import { getAccountMenuItems, getDashboardNavGroups, getDashboardNavItems, isDashboardNavActive } from "@/lib/permissions";
import { getEffectiveRole } from "@/lib/services/auth";

/** The places that earn a bottom tab, most important first. Each role gets the first four it is allowed to open. */
const TAB_PRIORITY = [
  "/dashboard",
  "/dashboard/documents",
  "/dashboard/documents/pending",
  "/dashboard/students",
  "/dashboard/documents/new",
  "/dashboard/reports",
  "/dashboard/audit-logs",
];

/** Short names that fit under an icon; the "More" sheet and the sidebar keep the full names. */
const SHORT_LABELS: Record<string, string> = {
  "/dashboard": "Home",
  "/dashboard/documents": "Credentials",
  "/dashboard/documents/pending": "Approvals",
  "/dashboard/documents/new": "Register",
  "/dashboard/reports": "Reports",
  "/dashboard/audit-logs": "Audit",
};

type ApiEnvelope<T> = { success: boolean; data: T };

export default function DashboardTabBar() {
  const pathname = usePathname() ?? "";
  const { user } = useDashboardAuth();
  const { holderLabelPlural } = useInstitutionSettings();
  const role = getEffectiveRole(user);
  const items = useMemo(() => getDashboardNavItems(role, holderLabelPlural), [role, holderLabelPlural]);
  const canApprove = items.some((item) => item.href === "/dashboard/documents/pending");
  const [waiting, setWaiting] = useState(0);
  const phone = usePhoneWidth();

  // The approvals count, like an unread count: refreshed whenever the person moves to another page.
  useEffect(() => {
    if (!canApprove || !phone) return;
    let cancelled = false;
    apiFetchWithAuth<ApiEnvelope<{ pending_approval?: number }>>("/documents/stats")
      .then((res) => {
        if (!cancelled && res.success) setWaiting(res.data.pending_approval ?? 0);
      })
      .catch(() => {
        /* no badge rather than an error */
      });
    return () => {
      cancelled = true;
    };
  }, [canApprove, phone, pathname]);

  const tabHrefs = TAB_PRIORITY.filter((href) => items.some((item) => item.href === href)).slice(0, 4);
  const toTab = (href: string, label: string, hint?: string): TabItem => ({
    href,
    label,
    hint,
    icon: DASHBOARD_NAV_ICONS[href] ?? FileText,
    active: isDashboardNavActive(pathname, href, items.find((item) => item.href === href)?.alsoActiveFor),
    badge: href === "/dashboard/documents/pending" ? waiting : undefined,
  });

  const tabs = tabHrefs.map((href) => {
    const item = items.find((entry) => entry.href === href)!;
    return toTab(href, SHORT_LABELS[href] ?? item.label);
  });
  // The same sections as the sidebar, without the ones already at the bottom of the screen.
  const workGroups: MoreGroup[] = getDashboardNavGroups(role, holderLabelPlural).map((group) => ({
    label: group.label,
    items: group.items.filter((item) => !tabHrefs.includes(item.href)).map((item) => toTab(item.href, item.label)),
  }));
  const more: MoreGroup[] = [
    ...workGroups,
    {
      label: "Your account",
      items: getAccountMenuItems(role).map((item) => {
        const path = item.href.split("?")[0];
        return {
          href: item.href,
          label: item.label,
          hint: item.hint,
          icon: ACCOUNT_ICONS[path] ?? FileText,
          active: pathname === path,
        };
      }),
    },
  ];

  return <MobileTabBar label="Dashboard sections" tabs={tabs} more={more} />;
}

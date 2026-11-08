"use client";

import { useEffect, useMemo, useState } from "react";

import MobileTabBar, { usePhoneWidth, type MoreGroup, type TabItem } from "@/components/mobile/MobileTabBar";
import { apiFetchWithAuth } from "@/lib/api";
import { useAdminAuth } from "@/lib/admin-auth";
import { adminTabHref, getAdminNavGroups } from "@/lib/admin-nav";

/** The four admin places that earn a bottom tab, with names short enough to fit under an icon. */
const TABS: Array<{ id: string; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "pending", label: "Applications" },
  { id: "reports", label: "Reports" },
  { id: "billing", label: "Payments" },
];

type ApiEnvelope<T> = { success: boolean; data: T };

export default function AdminTabBar({ activeTab }: { activeTab: string }) {
  const { user } = useAdminAuth();
  const groups = useMemo(() => getAdminNavGroups(user.role), [user.role]);
  const available = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const [waiting, setWaiting] = useState(0);
  const phone = usePhoneWidth();
  // The server refuses administrator data until two-step sign-in and a personal password are in place.
  const cleared = !user.must_enroll_mfa && !user.must_change_password;

  // Institutions waiting for a decision, like an unread count; refreshed when the person changes section.
  useEffect(() => {
    if (!phone || !cleared) return;
    let cancelled = false;
    apiFetchWithAuth<ApiEnvelope<{ institutions?: { pending?: number } }>>("/admin/stats")
      .then((res) => {
        if (!cancelled && res.success) setWaiting(res.data.institutions?.pending ?? 0);
      })
      .catch(() => {
        /* no badge rather than an error */
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, phone, cleared]);

  const tabIds = TABS.filter((tab) => available.some((item) => item.id === tab.id)).map((tab) => tab.id);
  const toTab = (id: string, label: string): TabItem => ({
    href: adminTabHref(id),
    label,
    icon: available.find((item) => item.id === id)!.icon,
    active: activeTab === id,
    badge: id === "pending" ? waiting : undefined,
  });

  const tabs = TABS.filter((tab) => tabIds.includes(tab.id)).map((tab) => toTab(tab.id, tab.label));
  const more: MoreGroup[] = groups.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => !tabIds.includes(item.id)).map((item) => toTab(item.id, item.label)),
  }));

  return <MobileTabBar label="Administration" tabs={tabs} more={more} />;
}

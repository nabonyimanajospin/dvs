import {
  Archive,
  Bell,
  Building2,
  CirclePause,
  ClipboardCheck,
  FileCheck2,
  LayoutDashboard,
  Mail,
  Receipt,
  ScrollText,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";

export type AdminNavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
};

export type AdminNavGroup = {
  label: string;
  items: readonly AdminNavItem[];
};

export const ADMIN_NAV_GROUPS = [
  {
    label: "Workspace",
    items: [{ id: "overview", label: "Overview", icon: LayoutDashboard }],
  },
  {
    label: "Institutions",
    items: [
      { id: "pending", label: "Pending applications", icon: ClipboardCheck },
      { id: "approved", label: "Approved institutions", icon: Building2 },
      { id: "suspended", label: "Suspended institutions", icon: CirclePause },
      { id: "archived", label: "Archived institutions", icon: Archive },
    ],
  },
  {
    label: "Operations",
    items: [
      { id: "documents", label: "Global documents", icon: FileCheck2 },
      { id: "disputes", label: "Disputes", icon: TriangleAlert },
      { id: "billing", label: "Payments & trials", icon: Receipt },
    ],
  },
  {
    label: "Platform",
    items: [
      { id: "manage_users", label: "All users", icon: Users },
      { id: "users", label: "Create user", icon: UserPlus },
      { id: "support", label: "Messages", icon: Mail },
      { id: "announcements", label: "Announcements", icon: Bell },
      { id: "audit", label: "Audit logs", icon: ScrollText },
      { id: "security", label: "Security & MFA", icon: ShieldCheck },
    ],
  },
] as const satisfies readonly AdminNavGroup[];

export function resolveAdminActiveTab(pathname: string, tab: string | null, from: string | null): string {
  const requested = pathname.startsWith("/admin/institutions/")
    ? from || "approved"
    : tab || "overview";
  const known = ADMIN_NAV_GROUPS.some((group) => group.items.some((item) => item.id === requested));
  return known ? requested : "overview";
}

export function adminTabHref(tabId: string): string {
  return `/admin?tab=${tabId}`;
}

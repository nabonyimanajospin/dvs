import type { UserRole } from "@/lib/services/auth";
import {
  Archive,
  BarChart3,
  Bell,
  Building2,
  CirclePause,
  ClipboardCheck,
  Activity,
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
  roles: readonly UserRole[];
};

export type AdminNavGroup = {
  label: string;
  items: readonly AdminNavItem[];
};

export const ADMIN_NAV_GROUPS = [
  {
    label: "Workspace",
    items: [
      { id: "overview", label: "Overview", icon: LayoutDashboard, roles: ["super_admin"] },
      { id: "reports", label: "Reports", icon: BarChart3, roles: ["super_admin"] },
    ],
  },
  {
    label: "Institutions",
    items: [
      { id: "pending", label: "Pending applications", icon: ClipboardCheck, roles: ["super_admin"] },
      { id: "approved", label: "Approved institutions", icon: Building2, roles: ["super_admin"] },
      { id: "suspended", label: "Suspended institutions", icon: CirclePause, roles: ["super_admin"] },
      { id: "archived", label: "Archived institutions", icon: Archive, roles: ["super_admin"] },
    ],
  },
  {
    label: "Operations",
    items: [
      { id: "documents", label: "Global documents", icon: FileCheck2, roles: ["super_admin"] },
      { id: "disputes", label: "Disputes", icon: TriangleAlert, roles: ["super_admin"] },
      { id: "billing", label: "Payments & trials", icon: Receipt, roles: ["super_admin"] },
    ],
  },
  {
    label: "Platform",
    items: [
      { id: "manage_users", label: "All users", icon: Users, roles: ["super_admin"] },
      { id: "users", label: "Create user", icon: UserPlus, roles: ["super_admin"] },
      { id: "support", label: "Messages", icon: Mail, roles: ["super_admin"] },
      { id: "announcements", label: "Announcements", icon: Bell, roles: ["super_admin"] },
      { id: "audit", label: "Audit logs", icon: ScrollText, roles: ["super_admin"] },
      { id: "system", label: "System & health", icon: Activity, roles: ["super_admin"] },
      { id: "security", label: "Security & MFA", icon: ShieldCheck, roles: ["super_admin"] },
    ],
  },
] as const satisfies readonly AdminNavGroup[];

/** Sections the signed-in role may see. Empty groups are omitted. */
export function getAdminNavGroups(role: UserRole): AdminNavGroup[] {
  return ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => (item.roles as readonly UserRole[]).includes(role)),
  })).filter((group) => group.items.length > 0);
}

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

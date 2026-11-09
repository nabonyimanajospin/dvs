import type { UserRole } from "@/lib/services/auth";

export type DashboardPermission =
  | "register_documents"
  | "manage_students"
  | "manage_settings"
  | "manage_users"
  | "manage_templates"
  | "view_verifications"
  | "view_audit_logs"
  | "approve_documents";

export type DashboardNavItem = {
  href: string;
  label: string;
  roles: UserRole[];
  /** Other pages this entry covers, so it stays highlighted there (for example the bulk screen). */
  alsoActiveFor?: string[];
};

/** Sidebar and mobile nav — only links the role may use. */
export const DASHBOARD_NAV_ITEMS: DashboardNavItem[] = [
  { href: "/dashboard", label: "Overview", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/workflow", label: "How it works", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/documents", label: "All Credentials", roles: ["institution_admin", "registrar", "auditor"] },
  {
    href: "/dashboard/documents/new",
    label: "Register documents",
    roles: ["institution_admin", "registrar"],
    alsoActiveFor: ["/dashboard/documents/bulk"], // both pages have the One by One / Bulk switch
  },
  { href: "/dashboard/documents/pending", label: "Pending Approvals", roles: ["institution_admin"] },
  { href: "/dashboard/templates", label: "Templates", roles: ["institution_admin", "registrar"] },
  { href: "/dashboard/students", label: "Holders", roles: ["institution_admin", "registrar"] },
  { href: "/dashboard/verifications", label: "Verifications", roles: ["institution_admin", "registrar"] },
  { href: "/dashboard/reports", label: "Reports", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/audit-logs", label: "Audit Logs", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/integrity", label: "Tamper check", roles: ["institution_admin"] },
  { href: "/dashboard/users", label: "Team Users", roles: ["institution_admin"] },
];

export type AccountMenuItem = { href: string; label: string; hint: string; roles: UserRole[] };

/** Everything about the person and the institution account lives under the name menu, not the sidebar. */
export const ACCOUNT_MENU_ITEMS: AccountMenuItem[] = [
  { href: "/dashboard/usage", label: "Usage", hint: "Documents used and left", roles: ["institution_admin"] },
  { href: "/dashboard/billing", label: "Plan & Billing", hint: "Your plan, payments and upgrades", roles: ["institution_admin"] },
  { href: "/dashboard/settings", label: "Settings & Logo", hint: "Institution details and defaults", roles: ["institution_admin"] },
  { href: "/dashboard/change-password", label: "Change password", hint: "Keep your account safe", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/sessions", label: "Devices & sessions", hint: "Where you are signed in", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/signing", label: "Signing key", hint: "How your documents are signed", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/two-step", label: "Two-step sign-in", hint: "Extra protection for your account", roles: ["institution_admin", "registrar", "auditor"] },
  { href: "/dashboard/terms?view=1", label: "Terms of Use", hint: "What you agreed to", roles: ["institution_admin"] },
];

export function getAccountMenuItems(role: UserRole): AccountMenuItem[] {
  return ACCOUNT_MENU_ITEMS.filter((item) => item.roles.includes(role));
}

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<DashboardPermission>> = {
  institution_admin: new Set([
    "register_documents",
    "manage_students",
    "manage_settings",
    "manage_users",
    "manage_templates",
    "view_verifications",
    "view_audit_logs",
    "approve_documents",
  ]),
  registrar: new Set([
    "register_documents",
    "manage_students",
    "manage_templates",
    "view_verifications",
    "view_audit_logs",
  ]),
  auditor: new Set(["view_audit_logs"]),
  super_admin: new Set(),
};

export const MATRIX_ROLES = ["institution_admin", "registrar", "auditor"] as const;

const PERMISSION_TEXT: { permission: DashboardPermission; label: string; hint: string }[] = [
  { permission: "register_documents", label: "Register and issue documents", hint: "One by one or in bulk; a registrar's documents wait for approval" },
  { permission: "approve_documents", label: "Approve, reject and revoke documents", hint: "Also runs the tamper check" },
  { permission: "manage_students", label: "Manage holders", hint: "Add, edit and import people" },
  { permission: "manage_templates", label: "Manage templates", hint: "Certificate layouts and generation" },
  { permission: "view_verifications", label: "See who checked documents", hint: "The verification history and its export" },
  { permission: "view_audit_logs", label: "Read reports and the audit log", hint: "Read only" },
  { permission: "manage_users", label: "Manage team users", hint: "Create users, change roles, reset passwords" },
  { permission: "manage_settings", label: "Change settings, plan and billing", hint: "Logo, defaults, usage and payments" },
];

/** Who can do what, read from the same table the sidebar and the page guards use, so it can never disagree with them. */
export function getPermissionMatrix() {
  return PERMISSION_TEXT.map((row) => ({
    ...row,
    roles: Object.fromEntries(MATRIX_ROLES.map((role) => [role, hasPermission(role, row.permission)])) as Record<(typeof MATRIX_ROLES)[number], boolean>,
  }));
}

/** Route prefixes that require specific permissions (longest match wins). */
export const DASHBOARD_ROUTE_RULES: { prefix: string; permission: DashboardPermission }[] = [
  { prefix: "/dashboard/settings", permission: "manage_settings" },
  { prefix: "/dashboard/billing", permission: "manage_settings" },
  { prefix: "/dashboard/usage", permission: "manage_settings" },
  { prefix: "/dashboard/users", permission: "manage_users" },
  { prefix: "/dashboard/templates", permission: "manage_templates" },
  { prefix: "/dashboard/verifications", permission: "view_verifications" },
  { prefix: "/dashboard/audit-logs", permission: "view_audit_logs" },
  { prefix: "/dashboard/integrity", permission: "approve_documents" },
  { prefix: "/dashboard/reports", permission: "view_audit_logs" },
  { prefix: "/dashboard/documents/new", permission: "register_documents" },
  { prefix: "/dashboard/documents/bulk", permission: "register_documents" },
  { prefix: "/dashboard/documents/pending", permission: "approve_documents" },
  { prefix: "/dashboard/students/new", permission: "manage_students" },
  { prefix: "/dashboard/students/bulk", permission: "manage_students" },
  { prefix: "/dashboard/students", permission: "manage_students" },
];

export function hasPermission(role: UserRole, permission: DashboardPermission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

function pathIsOrIsUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isDashboardNavActive(pathname: string, href: string, alsoActiveFor: string[] = []): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  if (pathname === href) return true;
  if (alsoActiveFor.some((prefix) => pathIsOrIsUnder(pathname, prefix))) return true;
  if (!pathname.startsWith(`${href}/`)) return false;

  // Prevent parent links (like /dashboard/documents) from staying highlighted
  // when a more specific dedicated nav item (like /dashboard/documents/pending or /new) matches.
  const hasMoreSpecificMatch = DASHBOARD_NAV_ITEMS.some(
    (other) =>
      other.href !== href &&
      other.href.startsWith(`${href}/`) &&
      (pathIsOrIsUnder(pathname, other.href) || (other.alsoActiveFor ?? []).some((prefix) => pathIsOrIsUnder(pathname, prefix)))
  );

  return !hasMoreSpecificMatch;
}

/** Role-filtered sidebar/mobile items. Holder label is institution-specific. */
export function getDashboardNavItems(role: UserRole, holderLabelPlural?: string): DashboardNavItem[] {
  return DASHBOARD_NAV_ITEMS.filter((item) => item.roles.includes(role)).map((item) =>
    item.href === "/dashboard/students" && holderLabelPlural
      ? { ...item, label: holderLabelPlural }
      : item,
  );
}

/** How the sections are grouped in the sidebar, like the platform console: by what the work is about. */
const DASHBOARD_NAV_GROUPS: Array<{ label: string; hrefs: string[] }> = [
  { label: "Workspace", hrefs: ["/dashboard", "/dashboard/workflow"] },
  {
    label: "Credentials",
    hrefs: ["/dashboard/documents", "/dashboard/documents/new", "/dashboard/documents/pending", "/dashboard/templates"],
  },
  { label: "People", hrefs: ["/dashboard/students", "/dashboard/users"] },
  {
    label: "Insight & security",
    hrefs: ["/dashboard/verifications", "/dashboard/reports", "/dashboard/audit-logs", "/dashboard/integrity"],
  },
];

export type DashboardNavGroup = { label: string; items: DashboardNavItem[] };

/** The sections this role may open, in their groups; a group with nothing for the role is left out. */
export function getDashboardNavGroups(role: UserRole, holderLabelPlural?: string): DashboardNavGroup[] {
  const items = getDashboardNavItems(role, holderLabelPlural);
  const grouped = DASHBOARD_NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.hrefs.map((href) => items.find((item) => item.href === href)).filter((item): item is DashboardNavItem => Boolean(item)),
  }));
  // Anything added to the menu but not yet placed in a group still shows, at the end, rather than disappearing.
  const placed = new Set(DASHBOARD_NAV_GROUPS.flatMap((group) => group.hrefs));
  const rest = items.filter((item) => !placed.has(item.href));
  if (rest.length) grouped.push({ label: "More", items: rest });
  return grouped.filter((group) => group.items.length > 0);
}

export function requiredPermissionForPath(pathname: string): DashboardPermission | null {
  const match = [...DASHBOARD_ROUTE_RULES]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`));
  return match?.permission ?? null;
}

export function canAccessDashboardPath(role: UserRole, pathname: string): boolean {
  const required = requiredPermissionForPath(pathname);
  if (!required) return true;
  return hasPermission(role, required);
}

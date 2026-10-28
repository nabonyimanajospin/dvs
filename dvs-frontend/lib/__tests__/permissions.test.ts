import { describe, expect, it } from "vitest";
import {
  canAccessDashboardPath,
  DASHBOARD_NAV_ITEMS,
  getAccountMenuItems,
  getPermissionMatrix,
  getDashboardNavItems,
  hasPermission,
  isDashboardNavActive,
  requiredPermissionForPath,
} from "../permissions";

describe("Permissions and Navigation Unit Tests", () => {
  it("institution_admin has full administrative permissions", () => {
    expect(hasPermission("institution_admin", "register_documents")).toBe(true);
    expect(hasPermission("institution_admin", "approve_documents")).toBe(true);
    expect(hasPermission("institution_admin", "manage_users")).toBe(true);
    expect(hasPermission("institution_admin", "manage_settings")).toBe(true);
  });

  it("registrar can register documents but cannot approve or manage users", () => {
    expect(hasPermission("registrar", "register_documents")).toBe(true);
    expect(hasPermission("registrar", "approve_documents")).toBe(false);
    expect(hasPermission("registrar", "manage_users")).toBe(false);
    expect(hasPermission("registrar", "manage_settings")).toBe(false);
  });

  it("auditor has read-only audit log access", () => {
    expect(hasPermission("auditor", "view_audit_logs")).toBe(true);
    expect(hasPermission("auditor", "register_documents")).toBe(false);
    expect(hasPermission("auditor", "manage_students")).toBe(false);
    expect(hasPermission("auditor", "manage_templates")).toBe(false);
  });

  it("requiredPermissionForPath maps exact and nested routes", () => {
    expect(requiredPermissionForPath("/dashboard/settings")).toBe("manage_settings");
    expect(requiredPermissionForPath("/dashboard/documents/new")).toBe("register_documents");
    expect(requiredPermissionForPath("/dashboard/documents/pending")).toBe("approve_documents");
    expect(requiredPermissionForPath("/dashboard/overview")).toBe(null);
  });

  it("canAccessDashboardPath correctly gates routes per role", () => {
    expect(canAccessDashboardPath("institution_admin", "/dashboard/settings")).toBe(true);
    expect(canAccessDashboardPath("registrar", "/dashboard/settings")).toBe(false);
    expect(canAccessDashboardPath("registrar", "/dashboard/documents/new")).toBe(true);
    expect(canAccessDashboardPath("auditor", "/dashboard/documents/new")).toBe(false);
    expect(canAccessDashboardPath("institution_admin", "/dashboard/templates/new")).toBe(true);
    expect(canAccessDashboardPath("registrar", "/dashboard/templates/123/generate")).toBe(true);
    expect(canAccessDashboardPath("auditor", "/dashboard/templates/new")).toBe(false);
    expect(canAccessDashboardPath("registrar", "/dashboard/messages")).toBe(true);
    expect(canAccessDashboardPath("auditor", "/dashboard/messages")).toBe(true);
  });

  it("isDashboardNavActive highlights correct path without matching overly broad prefixes", () => {
    expect(isDashboardNavActive("/dashboard", "/dashboard")).toBe(true);
    expect(isDashboardNavActive("/dashboard/documents", "/dashboard/documents")).toBe(true);
    expect(isDashboardNavActive("/dashboard/documents/pending", "/dashboard/documents/pending")).toBe(true);
    expect(isDashboardNavActive("/dashboard/documents/pending", "/dashboard/documents")).toBe(false);
  });

  it("getDashboardNavItems filters and customizes labels by role", () => {
    const adminItems = getDashboardNavItems("institution_admin", "Students");
    const registrarItems = getDashboardNavItems("registrar");

    expect(adminItems.some((item) => item.href === "/dashboard/users")).toBe(true);
    expect(registrarItems.some((item) => item.href === "/dashboard/users")).toBe(false);
    expect(registrarItems.some((item) => item.href === "/dashboard/messages")).toBe(false);
    expect(registrarItems.some((item) => item.href === "/dashboard/templates")).toBe(true);
    expect(getDashboardNavItems("auditor").some((item) => item.href === "/dashboard/templates")).toBe(false);
  });
});


describe("the Register documents entry", () => {
  it("covers both the one-by-one and the bulk page, and only one entry is highlighted", () => {
    const register = DASHBOARD_NAV_ITEMS.find((item) => item.label === "Register documents")!;
    expect(register.href).toBe("/dashboard/documents/new");
    for (const path of ["/dashboard/documents/new", "/dashboard/documents/bulk"]) {
      const active = DASHBOARD_NAV_ITEMS.filter((item) =>
        isDashboardNavActive(path, item.href, item.alsoActiveFor),
      );
      expect(active.map((item) => item.label)).toEqual(["Register documents"]);
    }
  });

  it("replaces the two old upload entries", () => {
    const labels = DASHBOARD_NAV_ITEMS.map((item) => item.label);
    expect(labels).not.toContain("Upload & Secure");
    expect(labels).not.toContain("Bulk Upload");
  });
});


const ALL_PERMISSIONS = ["register_documents", "manage_students", "manage_settings", "manage_users", "manage_templates", "view_verifications", "view_audit_logs", "approve_documents"];

describe("the permission matrix", () => {
  it("lists every permission exactly once, so a new one cannot be left out of the explanation", () => {
    const listed = getPermissionMatrix().map((row) => row.permission).sort();
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toEqual([...ALL_PERMISSIONS].sort());
  });

  it("agrees with what each role is actually allowed to do", () => {
    for (const row of getPermissionMatrix()) {
      for (const role of ["institution_admin", "registrar", "auditor"] as const) {
        expect(row.roles[role]).toBe(hasPermission(role, row.permission));
      }
    }
    const byLabel = Object.fromEntries(getPermissionMatrix().map((row) => [row.permission, row.roles]));
    expect(byLabel.manage_users).toEqual({ institution_admin: true, registrar: false, auditor: false });
    expect(byLabel.view_audit_logs.auditor).toBe(true);
    expect(byLabel.register_documents.auditor).toBe(false);
  });
});

describe("the account menu", () => {
  it("holds the account pages, so the sidebar is only for the work", () => {
    const sidebar = getDashboardNavItems("institution_admin").map((item) => item.href);
    for (const moved of ["/dashboard/billing", "/dashboard/settings", "/dashboard/change-password", "/dashboard/usage"]) {
      expect(sidebar).not.toContain(moved);
    }
    const admin = getAccountMenuItems("institution_admin").map((item) => item.href);
    expect(admin).toEqual(expect.arrayContaining(["/dashboard/usage", "/dashboard/billing", "/dashboard/settings", "/dashboard/change-password"]));
  });

  it("gives a registrar and an auditor only what they may open", () => {
    for (const role of ["registrar", "auditor"] as const) {
      expect(getAccountMenuItems(role).map((item) => item.href)).toEqual(["/dashboard/change-password", "/dashboard/sessions", "/dashboard/signing", "/dashboard/two-step"]);
    }
  });

  it("protects the usage page like billing", () => {
    expect(requiredPermissionForPath("/dashboard/usage")).toBe("manage_settings");
    expect(canAccessDashboardPath("registrar", "/dashboard/usage")).toBe(false);
  });
});


describe("the tamper check", () => {
  it("is for administrators only", () => {
    expect(getDashboardNavItems("institution_admin").some((item) => item.href === "/dashboard/integrity")).toBe(true);
    for (const role of ["registrar", "auditor"] as const) {
      expect(getDashboardNavItems(role).some((item) => item.href === "/dashboard/integrity")).toBe(false);
      expect(canAccessDashboardPath(role, "/dashboard/integrity")).toBe(false);
    }
    expect(canAccessDashboardPath("institution_admin", "/dashboard/integrity")).toBe(true);
  });
});

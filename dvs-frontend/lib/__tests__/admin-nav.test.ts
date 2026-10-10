import { describe, expect, it } from "vitest";

import { ADMIN_NAV_GROUPS, getAdminNavGroups } from "../admin-nav";

describe("admin navigation", () => {
  it("shows a super admin every section that exists today", () => {
    const visible = getAdminNavGroups("super_admin").flatMap((group) => group.items.map((item) => item.id));
    const defined = ADMIN_NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id));
    expect(visible).toEqual(defined);
    expect(visible).toContain("archived");
    expect(visible).toContain("security");
  });

  it("hides admin sections from institution roles", () => {
    expect(getAdminNavGroups("institution_admin")).toEqual([]);
    expect(getAdminNavGroups("registrar")).toEqual([]);
    expect(getAdminNavGroups("auditor")).toEqual([]);
  });
});

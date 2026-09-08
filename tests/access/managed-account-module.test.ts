import { describe, expect, it } from "vitest";
import {
  isAdminProvisionedClient,
  isManagedProvisionedProfile,
  managedAccountMayCreateProjects,
} from "../../src/lib/account-management";

describe("managed account client helpers", () => {
  it("treats admin_created verified profiles as login-ready without verification UI", () => {
    expect(
      isAdminProvisionedClient({
        accountSource: "admin_created",
        emailVerified: true,
      }),
    ).toBe(true);
  });

  it("blocks project creation for managed profiles", () => {
    expect(
      managedAccountMayCreateProjects({
        uid: "1",
        email: "a@b.com",
        displayName: "A",
        role: "admin",
        companyId: "",
        projectIds: [],
        active: true,
        createdAt: "",
        accountSource: "admin_created",
      }),
    ).toBe(false);
    expect(
      managedAccountMayCreateProjects({
        uid: "2",
        email: "b@b.com",
        displayName: "B",
        role: "admin",
        companyId: "siteledger",
        projectIds: [],
        active: true,
        createdAt: "",
      }),
    ).toBe(true);
  });

  it("identifies managed provisioned profiles", () => {
    expect(
      isManagedProvisionedProfile({
        uid: "1",
        email: "a@b.com",
        displayName: "A",
        role: "staff",
        companyId: "",
        projectIds: [],
        active: true,
        createdAt: "",
        accountSource: "admin_created",
      }),
    ).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { isPortalClientUser } from "@/lib/portal-client";

describe("isPortalClientUser", () => {
  it("returns true for global client role", () => {
    expect(isPortalClientUser({ role: "client", accountSource: "legacy" })).toBe(
      true,
    );
  });

  it("returns true for admin-managed client accounts", () => {
    expect(
      isPortalClientUser({
        role: "client",
        accountSource: "admin_created",
      }),
    ).toBe(true);
  });

  it("returns false for staff without project hints", () => {
    expect(isPortalClientUser({ role: "staff", accountSource: "self_signup" })).toBe(
      false,
    );
  });

  it("detects access-provisioned clients via CLIENT memberships only", () => {
    expect(
      isPortalClientUser(
        { role: "staff", accountSource: "access_provisioned" },
        [{ memberType: "CLIENT", isOwner: false }],
      ),
    ).toBe(true);
  });

  it("does not treat colleagues as portal clients", () => {
    expect(
      isPortalClientUser(
        { role: "staff", accountSource: "access_provisioned" },
        [{ memberType: "COLLEAGUE", isOwner: false }],
      ),
    ).toBe(false);
  });

  it("does not treat project owners as portal clients", () => {
    expect(
      isPortalClientUser(
        { role: "staff", accountSource: "access_provisioned" },
        [{ memberType: "OWNER", isOwner: true }],
      ),
    ).toBe(false);
  });
});
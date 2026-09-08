import { describe, expect, it } from "vitest";
import {
  ACCOUNT_TITLES,
  buildDisplayName,
  formatCreatedDateLabel,
  formatManagedAccountNameLabel,
  parseAccountTitle,
  resolveManagedAccountStatusLabel,
  validateAccountName,
} from "../../src/lib/account-name";

describe("account name helpers", () => {
  it("builds displayName from title and name", () => {
    expect(buildDisplayName("Mr", "John Smith")).toBe("Mr John Smith");
    expect(buildDisplayName(null, "Jane Doe")).toBe("Jane Doe");
  });

  it("validates account titles", () => {
    expect(parseAccountTitle("Dr")).toBe("Dr");
    expect(parseAccountTitle("")).toBeNull();
    expect(parseAccountTitle("Sir")).toBeNull();
    expect(ACCOUNT_TITLES).toContain("Mrs");
  });

  it("requires a non-empty name", () => {
    expect(() => validateAccountName("")).toThrow("Name is required.");
    expect(validateAccountName("Alex")).toBe("Alex");
  });

  it("formats created date as DD/MM/YYYY", () => {
    expect(formatCreatedDateLabel("2026-03-08T10:00:00.000Z")).toBe("08/03/2026");
    expect(formatCreatedDateLabel(null)).toBe("—");
    expect(formatCreatedDateLabel("invalid")).toBe("—");
  });

  it("prefers title+name, then legacy displayName, then email", () => {
    expect(
      formatManagedAccountNameLabel({
        title: "Ms",
        name: "Lee",
        displayName: "Legacy",
        email: "a@b.com",
      }),
    ).toBe("Ms Lee");
    expect(
      formatManagedAccountNameLabel({
        displayName: "Legacy Name",
        email: "a@b.com",
      }),
    ).toBe("Legacy Name");
    expect(formatManagedAccountNameLabel({ email: "a@b.com" })).toBe("a@b.com");
  });

  it("resolves status labels from auth and profile", () => {
    expect(
      resolveManagedAccountStatusLabel({
        provisioningStatus: "complete",
        profileActive: true,
        authDisabled: false,
      }),
    ).toBe("Active");
    expect(
      resolveManagedAccountStatusLabel({
        provisioningStatus: "complete",
        profileActive: false,
        authDisabled: true,
      }),
    ).toBe("Inactive");
    expect(
      resolveManagedAccountStatusLabel({
        provisioningStatus: "complete",
        profileActive: true,
        authDisabled: true,
      }),
    ).toBe("Unknown");
    expect(
      resolveManagedAccountStatusLabel({
        provisioningStatus: "failed",
        profileActive: false,
        authDisabled: true,
      }),
    ).toBe("Provisioning failed");
  });
});

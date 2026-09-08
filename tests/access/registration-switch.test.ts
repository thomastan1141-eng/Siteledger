import { describe, expect, it } from "vitest";
import { isPublicSignupEnabled } from "../../src/lib/registration";
import {
  isAccountCreationEnabled,
  isAdminProvisionedClient,
} from "../../src/lib/account-creation";

describe("public signup switch", () => {
  it("defaults to disabled when env is unset", () => {
    const previous = process.env.NEXT_PUBLIC_SIGNUP_ENABLED;
    delete process.env.NEXT_PUBLIC_SIGNUP_ENABLED;
    expect(isPublicSignupEnabled()).toBe(false);
    if (previous !== undefined) {
      process.env.NEXT_PUBLIC_SIGNUP_ENABLED = previous;
    }
  });

  it("enables when NEXT_PUBLIC_SIGNUP_ENABLED=true", () => {
    process.env.NEXT_PUBLIC_SIGNUP_ENABLED = "true";
    expect(isPublicSignupEnabled()).toBe(true);
    delete process.env.NEXT_PUBLIC_SIGNUP_ENABLED;
  });
});

describe("account creation switch", () => {
  it("defaults to enabled when env is unset", () => {
    const previous = process.env.NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED;
    delete process.env.NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED;
    expect(isAccountCreationEnabled()).toBe(true);
    if (previous !== undefined) {
      process.env.NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED = previous;
    }
  });

  it("disables when NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED=false", () => {
    process.env.NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED = "false";
    expect(isAccountCreationEnabled()).toBe(false);
    delete process.env.NEXT_PUBLIC_ACCOUNT_CREATION_ENABLED;
  });
});

import { isAccountCreatorEmail } from "../../src/lib/account-creator";

describe("account creator email helper", () => {
  it("matches thomas@starryhomestead.com case-insensitively", () => {
    expect(isAccountCreatorEmail("Thomas@StarryHomestead.com")).toBe(true);
    expect(isAccountCreatorEmail("other@example.com")).toBe(false);
  });
});

describe("admin provisioned client helper", () => {
  it("requires admin_created source and profile emailVerified", () => {
    expect(
      isAdminProvisionedClient({
        accountSource: "admin_created",
        emailVerified: true,
      }),
    ).toBe(true);
  });
});

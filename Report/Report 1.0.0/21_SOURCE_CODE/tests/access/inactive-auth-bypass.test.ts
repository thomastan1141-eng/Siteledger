import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const verifyIdToken = vi.fn();
const profileData = new Map<string, Record<string, unknown>>();

vi.mock("@/lib/firebase-admin", () => ({
  getAdminAuth: () => ({
    verifyIdToken: (..._args: unknown[]) => verifyIdToken(..._args),
    getUser: async (uid: string) => ({
      uid,
      email: "inactive@example.com",
      disabled: false,
      emailVerified: true,
    }),
  }),
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => {
        const data = profileData.get(path);
        return { exists: data !== undefined, data: () => data };
      },
      set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        const prev = profileData.get(path) || {};
        profileData.set(path, opts?.merge ? { ...prev, ...data } : data);
      },
    }),
    collection: () => ({
      doc: () => ({ id: "generated-workspace" }),
    }),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        set: () => {
          ops.push(() => undefined);
        },
        commit: async () => undefined,
      };
    },
  }),
}));

vi.mock("@/lib/server/registration", () => ({
  isPublicSignupEnabled: () => false,
}));

const inactiveUid = "inactive-user";

beforeEach(() => {
  verifyIdToken.mockReset();
  profileData.clear();
  verifyIdToken.mockResolvedValue({
    uid: inactiveUid,
    email: "inactive@example.com",
    email_verified: true,
  });
  profileData.set(`users/${inactiveUid}`, {
    email: "inactive@example.com",
    active: false,
    accountSource: "admin_created",
  });
});

const { POST: clearPasswordPost } = await import(
  "../../src/app/api/access/clear-password-flag/route"
);
const { POST: onboardingPost } = await import("../../src/app/api/onboarding/route");
const { POST: migratePost } = await import(
  "../../src/app/api/organization/migrate/route"
);
const { verifyAuthenticatedRequest, InactiveAccountError } = await import(
  "../../src/lib/server/auth"
);

function authedRequest(path: string, body: Record<string, unknown> = {}) {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      Authorization: "Bearer inactive-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("inactive account API enforcement", () => {
  it("verifyAuthenticatedRequest rejects inactive profiles", async () => {
    await expect(
      verifyAuthenticatedRequest(authedRequest("/api/projects/list")),
    ).rejects.toBeInstanceOf(InactiveAccountError);
  });

  it("clear-password-flag rejects inactive token", async () => {
    profileData.set(`companies/siteledger/users/${inactiveUid}`, {
      mustChangePassword: true,
      projectIds: [],
    });

    const res = await clearPasswordPost(authedRequest("/api/access/clear-password-flag"));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("account_inactive");
  });

  it("onboarding rejects inactive profiles", async () => {
    const res = await onboardingPost(authedRequest("/api/onboarding"));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("account_inactive");
  });

  it("organization migrate rejects inactive profiles", async () => {
    const res = await migratePost(
      authedRequest("/api/organization/migrate", { direction: "PERSONAL_TO_COMPANY" }),
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("account_inactive");
  });
});

describe("onboarding allows missing profile for new users", () => {
  it("does not reject inactive/deleted checks when users/{uid} is absent", async () => {
    profileData.clear();
    verifyIdToken.mockResolvedValue({
      uid: "brand-new-user",
      email: "new@example.com",
      email_verified: true,
    });

    const res = await onboardingPost(authedRequest("/api/onboarding"));
    const body = await res.json();
    expect(body.code).not.toBe("account_inactive");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/server/registration", () => ({
  isPublicSignupEnabled: () => false,
}));

const verifyIdToken = vi.fn();

vi.mock("@/lib/firebase-admin", () => ({
  getAdminAuth: () => ({
    verifyIdToken: (...args: unknown[]) => verifyIdToken(...args),
    getUser: async (uid: string) => ({
      uid,
      email: "new@example.com",
      disabled: false,
      emailVerified: true,
    }),
  }),
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => {
        if (path === "users/new-user") {
          return { exists: false, data: () => undefined };
        }
        if (path === "companies/siteledger/meta/setup") {
          return {
            exists: true,
            data: () => ({ adminUid: "someone-else" }),
          };
        }
        return { exists: false, data: () => undefined };
      },
    }),
    batch: () => ({
      set: vi.fn(),
      commit: vi.fn(),
    }),
    collection: () => ({
      doc: () => ({ id: "generated-ws" }),
    }),
  }),
}));

const { POST } = await import("../../src/app/api/onboarding/route");

beforeEach(() => {
  verifyIdToken.mockReset();
  verifyIdToken.mockResolvedValue({
    uid: "new-user",
    email: "new@example.com",
    email_verified: true,
  });
});

describe("POST /api/onboarding when signup disabled", () => {
  it("blocks workspace provisioning for non-legacy users", async () => {
    const res = await POST(
      new Request("http://localhost/api/onboarding", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("signup_disabled");
  });
});

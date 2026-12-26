import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const verifyMock = vi.fn();

vi.mock("@/lib/server/auth", () => ({
  verifyAuthenticatedRequest: (...args: unknown[]) => verifyMock(...args),
  authErrorResponse: (err: unknown) => ({
    status:
      typeof err === "object" && err && "status" in err
        ? Number((err as { status?: number }).status) || 500
        : 500,
    message: err instanceof Error ? err.message : "auth failed",
  }),
}));

vi.mock("@/lib/firebase-admin", () => ({
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => {
        if (path === "workspaces/ws-1/members/client-uid") {
          return { exists: false, data: () => undefined };
        }
        if (path === "users/client-uid") {
          return {
            exists: true,
            data: () => ({
              accountSource: "admin_created",
              onboardingComplete: true,
              role: "client",
            }),
          };
        }
        return { exists: false, data: () => undefined };
      },
    }),
  }),
}));

vi.mock("@/lib/server/idempotency", () => ({
  getCreateRequest: async () => null,
  saveCreateRequest: async () => undefined,
}));

vi.mock("@/lib/server/audit", () => ({
  writeAuditEvent: async () => undefined,
}));

const { POST } = await import("../../src/app/api/projects/create/route");

beforeEach(() => {
  verifyMock.mockReset();
  verifyMock.mockResolvedValue({
    uid: "client-uid",
    email: "client@example.com",
    emailVerified: true,
  });
});

describe("POST /api/projects/create for admin-created client", () => {
  it("returns forbidden when the user has no workspace membership", async () => {
    const res = await POST(
      new Request("http://localhost/api/projects/create", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          workspaceId: "ws-1",
          clientRequestId: "req-12345678",
          address: "1 Test St",
        }),
      }),
    );
    expect(res.status).toBe(403);
  });
});

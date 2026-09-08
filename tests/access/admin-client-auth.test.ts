import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const store = new Map<string, Record<string, unknown>>();

function fakeDoc(path: string) {
  return {
    get: async () => {
      const data = store.get(path);
      return { exists: data !== undefined, data: () => data };
    },
  };
}

vi.mock("@/lib/firebase-admin", () => ({
  getAdminDb: () => ({
    doc: (path: string) => fakeDoc(path),
    collectionGroup: () => ({
      where: () => ({
        where: () => ({
          limit: () => ({ get: async () => ({ empty: true, docs: [] }) }),
        }),
        limit: () => ({ get: async () => ({ empty: true, docs: [] }) }),
      }),
    }),
  }),
}));

const { assertProjectPermission } = await import(
  "../../src/lib/server/project-permissions"
);
const { isAdminProvisionedClient } = await import("../../src/lib/account-creation");

const WORKSPACE = "ws-siteledger";
const PROJECT = "proj-1";
const CLIENT_UID = "client-uid";
const OWNER_UID = "owner-uid";

beforeEach(() => {
  store.clear();
});

describe("admin-created client login readiness", () => {
  it("skips app verification gate when profile is admin_created with emailVerified", () => {
    const profile = {
      accountSource: "admin_created" as const,
      emailVerified: true,
      onboardingComplete: true,
      role: "client" as const,
      active: true,
      provisioningStatus: "complete" as const,
    };
    expect(isAdminProvisionedClient(profile)).toBe(true);
    expect(profile.onboardingComplete).toBe(true);
  });

  it("cannot upload without shared project membership", async () => {
    store.set(`companies/${WORKSPACE}/projects/${PROJECT}`, {
      createdBy: OWNER_UID,
      staffIds: [],
      clientUserIds: [],
      allowStaffPublish: false,
    });

    await expect(
      assertProjectPermission({
        uid: CLIENT_UID,
        projectId: PROJECT,
        workspaceId: WORKSPACE,
        action: "UPLOAD_MEDIA",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("can view media after CLIENT share membership is active", async () => {
    store.set(`companies/${WORKSPACE}/projects/${PROJECT}`, {
      createdBy: OWNER_UID,
      staffIds: [],
      clientUserIds: [CLIENT_UID],
      allowStaffPublish: false,
    });
    store.set(
      `companies/${WORKSPACE}/projects/${PROJECT}/members/${CLIENT_UID}`,
      {
        status: "ACTIVE",
        memberType: "CLIENT",
        permissionPreset: "VIEW_ONLY",
      },
    );

    const ctx = await assertProjectPermission({
      uid: CLIENT_UID,
      projectId: PROJECT,
      workspaceId: WORKSPACE,
      action: "VIEW_MEDIA",
    });
    expect(ctx.role).toBe("client");
    expect(ctx.isClientAssigned).toBe(true);

    await expect(
      assertProjectPermission({
        uid: CLIENT_UID,
        projectId: PROJECT,
        workspaceId: WORKSPACE,
        action: "UPLOAD_MEDIA",
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});

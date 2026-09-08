import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type AuthRecord = {
  uid: string;
  email: string;
  disabled: boolean;
  emailVerified: boolean;
};

const authUsers = new Map<string, AuthRecord>();
const profiles = new Map<string, Record<string, unknown>>();
const projectDocs = new Map<string, Record<string, unknown>>();
const memberDocs = new Map<string, Record<string, unknown>>();
const workspaceDocs = new Map<string, Record<string, unknown>>();
const companyUserDocs = new Map<string, Record<string, unknown>>();
let revokeCalls: string[] = [];
let deleteUserCalls: string[] = [];
let deleteUserShouldFailOnce = false;
let auditEvents: Array<Record<string, unknown>> = [];

let actorUid = "actor-1";
let actorEmail = "thomas@starryhomestead.com";
let actorEmailVerified = true;
let tokenRevoked = false;

vi.mock("@/lib/server/account-creation", () => ({
  isAccountCreationEnabled: () => true,
}));

vi.mock("@/lib/server/audit", () => ({
  writeAuditEvent: async (input: Record<string, unknown>) => {
    auditEvents.push(input);
  },
}));

vi.mock("@/lib/firebase-admin", () => ({
  getAdminAuth: () => ({
    getUser: async (uid: string) => {
      const found = [...authUsers.values()].find((u) => u.uid === uid);
      if (!found) {
        throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
      }
      return found;
    },
    verifyIdToken: async () => {
      if (tokenRevoked) throw new Error("revoked");
      return {
        uid: actorUid,
        email: actorEmail,
        email_verified: actorEmailVerified,
      };
    },
    updateUser: async (uid: string, patch: Record<string, unknown>) => {
      const record = [...authUsers.values()].find((u) => u.uid === uid);
      if (!record) throw new Error("missing user");
      if ("disabled" in patch) record.disabled = Boolean(patch.disabled);
      return record;
    },
    revokeRefreshTokens: async (uid: string) => {
      revokeCalls.push(uid);
    },
    deleteUser: async (uid: string) => {
      if (deleteUserShouldFailOnce) {
        deleteUserShouldFailOnce = false;
        throw new Error("delete failed");
      }
      deleteUserCalls.push(uid);
      const record = [...authUsers.values()].find((u) => u.uid === uid);
      if (record) {
        authUsers.delete(record.email);
      }
    },
  }),
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => {
        const data =
          profiles.get(path) ||
          projectDocs.get(path) ||
          memberDocs.get(path) ||
          workspaceDocs.get(path) ||
          companyUserDocs.get(path);
        return { exists: data !== undefined, data: () => data };
      },
      set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        const store =
          path.includes("/projects/") && path.includes("/members/")
            ? memberDocs
            : path.includes("/projects/")
              ? projectDocs
              : path.startsWith("workspaces/")
                ? workspaceDocs
                : path.includes("/companies/") && path.includes("/users/")
                  ? companyUserDocs
                  : profiles;
        if (opts?.merge && store.has(path)) {
          store.set(path, { ...store.get(path), ...data });
        } else {
          store.set(path, data);
        }
      },
    }),
    collection: (name: string) => ({
      where: (field: string, _op: string, value: string) => ({
        get: async () => {
          if (name === "users") {
            return {
              docs: [...profiles.entries()]
                .filter(([path]) => path.startsWith(`${name}/`))
                .filter(([, data]) => data.accountSource === "admin_created")
                .map(([path, data]) => ({
                  id: path.split("/")[1],
                  data: () => data,
                })),
            };
          }
          return { docs: [] };
        },
        limit: () => ({
          get: async () => {
            if (name === "workspaces" && field === "ownerUid") {
              const docs = [...workspaceDocs.entries()]
                .filter(([, data]) => data.ownerUid === value)
                .map(([path, data]) => ({
                  id: path.split("/")[1],
                  data: () => data,
                }));
              return { empty: docs.length === 0, docs };
            }
            return { empty: true, docs: [] };
          },
        }),
      }),
    }),
    collectionGroup: (name: string) => ({
      where: (field: string, _op: string, value: string) => ({
        limit: () => ({
          get: async () => {
            if (name === "projects" && field === "createdBy") {
              const docs = [...projectDocs.entries()]
                .filter(([, data]) => data.createdBy === value)
                .map(([path, data]) => ({
                  id: path.split("/").pop(),
                  data: () => data,
                }));
              return { empty: docs.length === 0, docs };
            }
            if (name === "members" && field === "uid") {
              const docs = [...memberDocs.entries()]
                .filter(([, data]) => data.uid === value)
                .map(([path, data]) => ({
                  id: path.split("/").pop(),
                  ref: { path },
                  data: () => data,
                }));
              return { empty: docs.length === 0, docs };
            }
            return { empty: true, docs: [] };
          },
        }),
        get: async () => {
          if (name === "members" && field === "uid") {
            const docs = [...memberDocs.entries()]
              .filter(([, data]) => data.uid === value)
              .map(([path, data]) => ({
                id: path.split("/").pop(),
                ref: { path },
                data: () => data,
              }));
            return { empty: docs.length === 0, docs };
          }
          return { empty: true, docs: [] };
        },
      }),
    }),
    batch: () => {
      const ops: Array<() => Promise<void>> = [];
      return {
        set: (
          ref: {
            set: (
              d: Record<string, unknown>,
              o?: { merge?: boolean },
            ) => Promise<void>;
          },
          data: Record<string, unknown>,
          opts?: { merge?: boolean },
        ) => {
          ops.push(() => ref.set(data, opts));
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
  }),
}));

function authedDeleteRequest(uid: string, confirmEmail: string) {
  return new Request(`http://localhost/api/admin/users/${uid}/delete`, {
    method: "POST",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ confirmEmail }),
  });
}

function seedManagedAccount(input: {
  uid: string;
  email: string;
  role?: string;
  projectIds?: string[];
  sharedWorkspaceIds?: string[];
}) {
  authUsers.set(input.email, {
    uid: input.uid,
    email: input.email,
    disabled: false,
    emailVerified: true,
  });
  profiles.set(`users/${input.uid}`, {
    email: input.email,
    role: input.role || "staff",
    active: true,
    accountSource: "admin_created",
    provisioningStatus: "complete",
    createdAt: "2026-01-15T08:00:00.000Z",
    projectIds: input.projectIds || [],
    sharedWorkspaceIds: input.sharedWorkspaceIds || [],
  });
}

beforeEach(() => {
  authUsers.clear();
  profiles.clear();
  projectDocs.clear();
  memberDocs.clear();
  workspaceDocs.clear();
  companyUserDocs.clear();
  revokeCalls = [];
  deleteUserCalls = [];
  deleteUserShouldFailOnce = false;
  auditEvents = [];
  actorUid = "actor-1";
  actorEmail = "thomas@starryhomestead.com";
  actorEmailVerified = true;
  tokenRevoked = false;
  profiles.set("users/actor-1", {
    active: true,
    email: actorEmail,
    defaultWorkspaceId: "ws-1",
    accountSource: "self_signup",
  });
  authUsers.set(actorEmail, {
    uid: actorUid,
    email: actorEmail,
    disabled: false,
    emailVerified: true,
  });
});

const { POST: deletePost } = await import(
  "../../src/app/api/admin/users/[uid]/delete/route"
);
const { deleteManagedAccount } = await import(
  "../../src/lib/server/delete-managed-account"
);
const { listManagedAccounts } = await import(
  "../../src/lib/server/create-managed-account"
);
const { verifyAuthenticatedRequest } = await import("../../src/lib/server/auth");

describe("delete managed account", () => {
  beforeEach(() => {
    seedManagedAccount({
      uid: "uid-target",
      email: "target@example.com",
      projectIds: ["p-1"],
      sharedWorkspaceIds: ["ws-1"],
    });
    projectDocs.set("companies/ws-1/projects/p-1", {
      createdBy: actorUid,
      address: "12 Test Street",
      staffIds: ["uid-target"],
      clientUserIds: [],
    });
    memberDocs.set("companies/ws-1/projects/p-1/members/uid-target", {
      uid: "uid-target",
      status: "ACTIVE",
      memberType: "COLLEAGUE",
    });
    companyUserDocs.set("companies/ws-1/users/uid-target", {
      active: true,
      projectIds: ["p-1"],
    });
  });

  it("rejects non-manager", async () => {
    actorEmail = "other@example.com";
    const res = await deletePost(
      authedDeleteRequest("uid-target", "target@example.com"),
      { params: Promise.resolve({ uid: "uid-target" }) },
    );
    expect(res.status).toBe(403);
  });

  it("rejects self delete", async () => {
    seedManagedAccount({ uid: actorUid, email: actorEmail });
    const res = await deletePost(
      authedDeleteRequest(actorUid, actorEmail),
      { params: Promise.resolve({ uid: actorUid }) },
    );
    expect(res.status).toBe(403);
  });

  it("rejects when target owns projects", async () => {
    projectDocs.set("companies/ws-1/projects/p-owned", {
      createdBy: "uid-target",
      address: "Owned Street",
    });
    const res = await deletePost(
      authedDeleteRequest("uid-target", "target@example.com"),
      { params: Promise.resolve({ uid: "uid-target" }) },
    );
    expect(res.status).toBe(409);
    expect(authUsers.has("target@example.com")).toBe(true);
  });

  it("deletes auth, clears memberships, and hides from list", async () => {
    const res = await deletePost(
      authedDeleteRequest("uid-target", "target@example.com"),
      { params: Promise.resolve({ uid: "uid-target" }) },
    );
    expect(res.status).toBe(200);
    expect(revokeCalls).toContain("uid-target");
    expect(deleteUserCalls).toContain("uid-target");
    expect(authUsers.has("target@example.com")).toBe(false);
    expect(profiles.get("users/uid-target")).toMatchObject({
      deleted: true,
      deletionStatus: "complete",
      active: false,
      projectIds: [],
    });
    expect(memberDocs.get("companies/ws-1/projects/p-1/members/uid-target")).toMatchObject({
      status: "REMOVED",
    });
    const list = await listManagedAccounts();
    expect(list.some((a) => a.uid === "uid-target")).toBe(false);
    expect(auditEvents.some((e) => e.action === "MANAGED_ACCOUNT_DELETED")).toBe(
      true,
    );
  });

  it("blocks deleted account auth verification", async () => {
    await deleteManagedAccount({
      actorUid,
      targetUid: "uid-target",
      confirmEmail: "target@example.com",
    });
    actorUid = "uid-target";
    authUsers.set("target@example.com", {
      uid: "uid-target",
      email: "target@example.com",
      disabled: true,
      emailVerified: true,
    });
    await expect(
      verifyAuthenticatedRequest(
        new Request("http://localhost", {
          headers: { Authorization: "Bearer test-token" },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("retries after partial auth delete failure", async () => {
    deleteUserShouldFailOnce = true;
    await expect(
      deleteManagedAccount({
        actorUid,
        targetUid: "uid-target",
        confirmEmail: "target@example.com",
      }),
    ).rejects.toMatchObject({ code: "auth_delete_failed" });
    expect(authUsers.has("target@example.com")).toBe(true);
    expect(profiles.get("users/uid-target")?.deletionStatus).toBe("failed");

    const result = await deleteManagedAccount({
      actorUid,
      targetUid: "uid-target",
      confirmEmail: "target@example.com",
    });
    expect(result.ok).toBe(true);
    expect(deleteUserCalls).toContain("uid-target");
  });

  it("does not remove actor-owned project data", async () => {
    await deleteManagedAccount({
      actorUid,
      targetUid: "uid-target",
      confirmEmail: "target@example.com",
    });
    expect(projectDocs.get("companies/ws-1/projects/p-1")?.address).toBe(
      "12 Test Street",
    );
    expect(projectDocs.get("companies/ws-1/projects/p-1")?.createdBy).toBe(
      actorUid,
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * End-to-end management API flow (isolated mocks — no real Firebase).
 * Mirrors /management UI actions: create → allocate → role → status → delete.
 */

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

let actorUid = "actor-1";
let actorEmail = "thomas@starryhomestead.com";

vi.mock("@/lib/server/account-creation", () => ({
  isAccountCreationEnabled: () => true,
}));

vi.mock("@/lib/server/invitations", () => ({
  assertCanManageProjectAccess: async (
    actor: string,
    workspaceId: string,
    projectId: string,
  ) => {
    const key = `companies/${workspaceId}/projects/${projectId}`;
    const doc = projectDocs.get(key);
    if (!doc) throw Object.assign(new Error("not found"), { status: 404 });
    if (doc.createdBy !== actor) {
      throw Object.assign(new Error("forbidden"), { status: 403 });
    }
    return { exists: true, data: () => doc };
  },
  normalizeEmail: (email: string) => email.trim().toLowerCase(),
}));

vi.mock("@/lib/server/audit", () => ({
  writeAuditEvent: async () => undefined,
}));

vi.mock("@/lib/firebase-admin", () => ({
  getAdminAuth: () => ({
    getUserByEmail: async (email: string) => {
      const normalized = email.trim().toLowerCase();
      const found = [...authUsers.values()].find((u) => u.email === normalized);
      if (!found) {
        throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
      }
      return found;
    },
    getUser: async (uid: string) => {
      const found = [...authUsers.values()].find((u) => u.uid === uid);
      if (!found) {
        throw Object.assign(new Error("not found"), { code: "auth/user-not-found" });
      }
      return found;
    },
    verifyIdToken: async () => ({
      uid: actorUid,
      email: actorEmail,
      email_verified: true,
    }),
    createUser: async (input: Record<string, unknown>) => {
      const email = String(input.email || "").trim().toLowerCase();
      const uid = `uid-${email.replace(/[^a-z0-9]/g, "-")}`;
      const record: AuthRecord = {
        uid,
        email,
        disabled: Boolean(input.disabled),
        emailVerified: true,
      };
      authUsers.set(email, record);
      return record;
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
      deleteUserCalls.push(uid);
      const record = [...authUsers.values()].find((u) => u.uid === uid);
      if (record) authUsers.delete(record.email);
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
      where: () => ({
        get: async () => ({
          docs: [...profiles.entries()]
            .filter(([path]) => path.startsWith(`${name}/`))
            .map(([path, data]) => ({
              id: path.split("/")[1],
              data: () => data,
            })),
        }),
        limit: () => ({
          get: async () => ({ empty: true, docs: [] }),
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
        get: async () => ({ empty: true, docs: [] }),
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

const { POST: createPost } = await import(
  "../../src/app/api/admin/users/create/route"
);
const { PATCH: patchRole } = await import(
  "../../src/app/api/admin/users/[uid]/role/route"
);
const { PATCH: patchStatus } = await import(
  "../../src/app/api/admin/users/[uid]/status/route"
);
const { POST: deletePost } = await import(
  "../../src/app/api/admin/users/[uid]/delete/route"
);

function request(
  method: string,
  path: string,
  body: Record<string, unknown> = {},
) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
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
  actorUid = "actor-1";
  actorEmail = "thomas@starryhomestead.com";
  profiles.set("users/actor-1", {
    email: actorEmail,
    active: true,
    role: "admin",
    accountSource: "self_signup",
  });
  authUsers.set(actorEmail, {
    uid: actorUid,
    email: actorEmail,
    disabled: false,
    emailVerified: true,
  });
  projectDocs.set("companies/ws-1/projects/p-1", {
    createdBy: actorUid,
    address: "Project One",
    staffIds: [],
    clientUserIds: [],
  });
  projectDocs.set("companies/ws-1/projects/p-2", {
    createdBy: actorUid,
    address: "Project Two",
    staffIds: [],
    clientUserIds: [],
  });
  memberDocs.set("companies/ws-1/projects/p-1/members/other-colleague", {
    uid: "other-colleague",
    status: "ACTIVE",
    memberType: "COLLEAGUE",
    permissionPreset: "EDITOR",
  });
});

describe("/management isolated API flow", () => {
  it("create, multi-project allocate, role change, deactivate/reactivate, delete without touching other members", async () => {
    const otherMemberBefore = {
      ...memberDocs.get("companies/ws-1/projects/p-1/members/other-colleague"),
    };

    const createRes = await createPost(
      request("POST", "/api/admin/users/create", {
        title: "Ms",
        name: "Flow User",
        email: "flow@example.com",
        password: "secret12",
        role: "staff",
        projectAllocations: [
          { workspaceId: "ws-1", projectId: "p-1" },
          { workspaceId: "ws-1", projectId: "p-2" },
        ],
      }),
    );
    expect(createRes.status).toBe(200);
    const created = await createRes.json();
    const targetUid = created.uid as string;

    expect(
      memberDocs.get(`companies/ws-1/projects/p-1/members/${targetUid}`),
    ).toBeTruthy();
    expect(
      memberDocs.get(`companies/ws-1/projects/p-2/members/${targetUid}`),
    ).toBeTruthy();

    const roleRes = await patchRole(
      request("PATCH", `/api/admin/users/${targetUid}/role`, { role: "client" }),
      { params: Promise.resolve({ uid: targetUid }) },
    );
    expect(roleRes.status).toBe(200);

    const deactivateRes = await patchStatus(
      request("PATCH", `/api/admin/users/${targetUid}/status`, { active: false }),
      { params: Promise.resolve({ uid: targetUid }) },
    );
    expect(deactivateRes.status).toBe(200);
    expect(revokeCalls).toContain(targetUid);

    const reactivateRes = await patchStatus(
      request("PATCH", `/api/admin/users/${targetUid}/status`, { active: true }),
      { params: Promise.resolve({ uid: targetUid }) },
    );
    expect(reactivateRes.status).toBe(200);

    const deleteRes = await deletePost(
      request("POST", `/api/admin/users/${targetUid}/delete`, {
        confirmEmail: "flow@example.com",
      }),
      { params: Promise.resolve({ uid: targetUid }) },
    );
    expect(deleteRes.status).toBe(200);
    expect(deleteUserCalls).toContain(targetUid);
    expect(profiles.get(`users/${targetUid}`)?.deleted).toBe(true);

    expect(
      memberDocs.get("companies/ws-1/projects/p-1/members/other-colleague"),
    ).toEqual(otherMemberBefore);
    expect(projectDocs.get("companies/ws-1/projects/p-1")?.createdBy).toBe(
      actorUid,
    );
  });
});

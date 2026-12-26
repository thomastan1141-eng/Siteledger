import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type AuthRecord = {
  uid: string;
  email: string;
  disabled: boolean;
  emailVerified: boolean;
  displayName?: string;
};

const authUsers = new Map<string, AuthRecord>();
const profiles = new Map<string, Record<string, unknown>>();
const projectDocs = new Map<string, Record<string, unknown>>();
const memberDocs = new Map<string, Record<string, unknown>>();
let revokeCalls: string[] = [];
let updateUserCalls: Array<{ uid: string; patch: Record<string, unknown> }> =
  [];

let actorUid = "actor-1";
let actorEmail = "thomas@starryhomestead.com";
let actorEmailVerified = true;
let tokenRevoked = false;

vi.mock("@/lib/server/account-creation", () => ({
  isAccountCreationEnabled: () => true,
}));

vi.mock("@/lib/server/invitations", () => ({
  assertCanManageProjectAccess: async (
    actorUid: string,
    workspaceId: string,
    projectId: string,
  ) => {
    const key = `companies/${workspaceId}/projects/${projectId}`;
    const doc = projectDocs.get(key);
    if (!doc) throw Object.assign(new Error("not found"), { status: 404 });
    if (doc.createdBy !== actorUid) {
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
    verifyIdToken: async () => {
      if (tokenRevoked) throw new Error("revoked");
      return {
        uid: actorUid,
        email: actorEmail,
        email_verified: actorEmailVerified,
      };
    },
    createUser: async (input: Record<string, unknown>) => {
      const email = String(input.email || "").trim().toLowerCase();
      const uid = `uid-${email.replace(/[^a-z0-9]/g, "-")}`;
      const record: AuthRecord = {
        uid,
        email,
        disabled: Boolean(input.disabled),
        emailVerified: Boolean(input.emailVerified),
        displayName: String(input.displayName || ""),
      };
      authUsers.set(email, record);
      return record;
    },
    updateUser: async (uid: string, patch: Record<string, unknown>) => {
      updateUserCalls.push({ uid, patch });
      const record = [...authUsers.values()].find((u) => u.uid === uid);
      if (!record) throw new Error("missing user");
      if ("disabled" in patch) record.disabled = Boolean(patch.disabled);
      if ("displayName" in patch) {
        record.displayName = String(patch.displayName || "");
      }
      return record;
    },
    revokeRefreshTokens: async (uid: string) => {
      revokeCalls.push(uid);
    },
  }),
  getAdminDb: () => ({
    doc: (path: string) => ({
      get: async () => {
        const data =
          profiles.get(path) ||
          projectDocs.get(path) ||
          memberDocs.get(path);
        return { exists: data !== undefined, data: () => data };
      },
      set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        const store =
          path.includes("/projects/") && path.includes("/members/")
            ? memberDocs
            : path.includes("/projects/")
              ? projectDocs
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

function authedRequest(path: string, body: Record<string, unknown>) {
  return new Request(`http://localhost${path}`, {
    method: "PATCH",
    headers: {
      Authorization: "Bearer test-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function seedManagedAccount(input: {
  uid: string;
  email: string;
  role: string;
  active?: boolean;
  disabled?: boolean;
  title?: string | null;
  name?: string | null;
  displayName?: string;
  createdAt?: string;
  provisioningStatus?: string;
  projectIds?: string[];
  sharedWorkspaceIds?: string[];
}) {
  authUsers.set(input.email, {
    uid: input.uid,
    email: input.email,
    disabled: input.disabled ?? false,
    emailVerified: true,
    displayName: input.displayName || input.name || input.email,
  });
  profiles.set(`users/${input.uid}`, {
    email: input.email,
    title: input.title ?? null,
    name: input.name ?? null,
    displayName: input.displayName || input.name || input.email,
    role: input.role,
    active: input.active ?? true,
    accountSource: "admin_created",
    provisioningStatus: input.provisioningStatus || "complete",
    createdAt: input.createdAt || "2026-01-15T08:00:00.000Z",
    projectIds: input.projectIds || [],
    sharedWorkspaceIds: input.sharedWorkspaceIds || [],
  });
}

beforeEach(() => {
  authUsers.clear();
  profiles.clear();
  projectDocs.clear();
  memberDocs.clear();
  revokeCalls = [];
  updateUserCalls = [];
  actorUid = "actor-1";
  actorEmail = "thomas@starryhomestead.com";
  actorEmailVerified = true;
  tokenRevoked = false;
  profiles.set("users/actor-1", {
    active: true,
    email: actorEmail,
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
    address: "12 Test Street",
    staffIds: ["uid-staff-example-com"],
    clientUserIds: [],
  });
  memberDocs.set("companies/ws-1/projects/p-1/members/uid-staff-example-com", {
    status: "ACTIVE",
    memberType: "COLLEAGUE",
    permissionPreset: "VIEW_ONLY",
  });
});

const { POST: createPost } = await import(
  "../../src/app/api/admin/users/create/route"
);
const { PATCH: patchRole } = await import(
  "../../src/app/api/admin/users/[uid]/role/route"
);
const { PATCH: patchStatus } = await import(
  "../../src/app/api/admin/users/[uid]/status/route"
);
const { verifyAuthenticatedRequest } = await import("../../src/lib/server/auth");

describe("create managed account with title and name", () => {
  it("stores title, name, and combined displayName", async () => {
    const res = await createPost(
      new Request("http://localhost/api/admin/users/create", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "Dr",
          name: "Alice Wong",
          email: "alice@example.com",
          password: "secret12",
          role: "staff",
        }),
      }),
    );
    expect(res.status).toBe(200);
    const profile = profiles.get("users/uid-alice-example-com");
    expect(profile).toMatchObject({
      title: "Dr",
      name: "Alice Wong",
      displayName: "Dr Alice Wong",
    });
  });

  it("rejects missing name", async () => {
    const res = await createPost(
      new Request("http://localhost/api/admin/users/create", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: "noname@example.com",
          password: "secret12",
          role: "staff",
        }),
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("managed account role updates", () => {
  beforeEach(() => {
    seedManagedAccount({
      uid: "uid-staff-example-com",
      email: "staff@example.com",
      role: "staff",
      name: "Staff User",
      projectIds: ["p-1"],
      sharedWorkspaceIds: ["ws-1"],
    });
  });

  it("updates role for managed account", async () => {
    const res = await patchRole(
      authedRequest("/api/admin/users/uid-staff-example-com/role", {
        role: "client",
      }),
      { params: Promise.resolve({ uid: "uid-staff-example-com" }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.account.role).toBe("client");
    expect(profiles.get("users/uid-staff-example-com")?.role).toBe("client");
  });

  it("rejects non-manager", async () => {
    actorEmail = "other@example.com";
    const res = await patchRole(
      authedRequest("/api/admin/users/uid-staff-example-com/role", {
        role: "admin",
      }),
      { params: Promise.resolve({ uid: "uid-staff-example-com" }) },
    );
    expect(res.status).toBe(403);
  });
});

describe("managed account status updates", () => {
  beforeEach(() => {
    seedManagedAccount({
      uid: "uid-staff-example-com",
      email: "staff@example.com",
      role: "staff",
      name: "Staff User",
    });
  });

  it("deactivates account, revokes sessions, and marks profile inactive", async () => {
    const res = await patchStatus(
      authedRequest("/api/admin/users/uid-staff-example-com/status", {
        active: false,
      }),
      { params: Promise.resolve({ uid: "uid-staff-example-com" }) },
    );
    expect(res.status).toBe(200);
    expect(authUsers.get("staff@example.com")?.disabled).toBe(true);
    expect(profiles.get("users/uid-staff-example-com")?.active).toBe(false);
    expect(revokeCalls).toContain("uid-staff-example-com");
  });

  it("reactivates account and restores auth access", async () => {
    authUsers.get("staff@example.com")!.disabled = true;
    profiles.get("users/uid-staff-example-com")!.active = false;
    const res = await patchStatus(
      authedRequest("/api/admin/users/uid-staff-example-com/status", {
        active: true,
      }),
      { params: Promise.resolve({ uid: "uid-staff-example-com" }) },
    );
    expect(res.status).toBe(200);
    expect(authUsers.get("staff@example.com")?.disabled).toBe(false);
    expect(profiles.get("users/uid-staff-example-com")?.active).toBe(true);
  });

  it("rejects self deactivation", async () => {
    seedManagedAccount({
      uid: actorUid,
      email: actorEmail,
      role: "admin",
      name: "Thomas",
    });
    const res = await patchStatus(
      authedRequest(`/api/admin/users/${actorUid}/status`, { active: false }),
      { params: Promise.resolve({ uid: actorUid }) },
    );
    expect(res.status).toBe(403);
  });

  it("rejects activating incomplete provisioning", async () => {
    profiles.get("users/uid-staff-example-com")!.provisioningStatus = "pending";
    const res = await patchStatus(
      authedRequest("/api/admin/users/uid-staff-example-com/status", {
        active: true,
      }),
      { params: Promise.resolve({ uid: "uid-staff-example-com" }) },
    );
    expect(res.status).toBe(409);
  });
});

describe("verifyAuthenticatedRequest inactive enforcement", () => {
  it("rejects inactive profiles", async () => {
    profiles.set("users/actor-1", { active: false, email: actorEmail });
    await expect(
      verifyAuthenticatedRequest(
        new Request("http://localhost", {
          headers: { Authorization: "Bearer test-token" },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects disabled auth users", async () => {
    authUsers.get(actorEmail)!.disabled = true;
    await expect(
      verifyAuthenticatedRequest(
        new Request("http://localhost", {
          headers: { Authorization: "Bearer test-token" },
        }),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects revoked tokens", async () => {
    tokenRevoked = true;
    await expect(
      verifyAuthenticatedRequest(
        new Request("http://localhost", {
          headers: { Authorization: "Bearer test-token" },
        }),
      ),
    ).rejects.toMatchObject({ status: 401 });
  });
});

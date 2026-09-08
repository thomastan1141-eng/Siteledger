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
let createUserCalls = 0;
let updateUserCalls: Array<{ uid: string; patch: Record<string, unknown> }> = [];
let lastCreateUserInput: Record<string, unknown> | null = null;
let profileSetShouldFail = false;
let enableUserShouldFail = false;
let grantShouldFail = false;

vi.mock("@/lib/server/account-creation", () => ({
  isAccountCreationEnabled: () => accountCreationEnabled,
}));

let accountCreationEnabled = true;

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
      createUserCalls += 1;
      lastCreateUserInput = input;
      const email = String(input.email || "").trim().toLowerCase();
      const uid = `uid-${email.replace(/[^a-z0-9]/g, "-")}`;
      const record: AuthRecord = {
        uid,
        email,
        disabled: Boolean(input.disabled),
        emailVerified: Boolean(input.emailVerified),
      };
      authUsers.set(email, record);
      return record;
    },
    updateUser: async (uid: string, patch: Record<string, unknown>) => {
      updateUserCalls.push({ uid, patch });
      if (enableUserShouldFail && patch.disabled === false) {
        throw new Error("enable failed");
      }
      const record = [...authUsers.values()].find((u) => u.uid === uid);
      if (!record) throw new Error("missing user");
      if ("disabled" in patch) record.disabled = Boolean(patch.disabled);
      return record;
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
        if (profileSetShouldFail && store === profiles && !opts?.merge) {
          throw new Error("profile write failed");
        }
        if (grantShouldFail && store === memberDocs && !opts?.merge) {
          throw new Error("grant failed");
        }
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
        set: (ref: { set: (d: Record<string, unknown>, o?: { merge?: boolean }) => Promise<void> }, data: Record<string, unknown>, opts?: { merge?: boolean }) => {
          ops.push(() => ref.set(data, opts));
        },
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
  }),
}));

let actorUid = "actor-1";
let actorEmail = "thomas@starryhomestead.com";
let actorEmailVerified = true;
let tokenRevoked = false;

const { POST } = await import("../../src/app/api/admin/users/create/route");
const {
  ManagedAccountError,
  createManagedAccount,
  listManagedAccounts,
} = await import("../../src/lib/server/create-managed-account");
const { projectPresetForManagedRole, grantAccessForManagedRole } = await import(
  "../../src/lib/server/managed-accounts"
);
const { verifyAccountCreatorRequest } = await import(
  "../../src/lib/server/account-creator-auth"
);

function authedRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/admin/users/create", {
    method: "POST",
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
  createUserCalls = 0;
  updateUserCalls = [];
  lastCreateUserInput = null;
  profileSetShouldFail = false;
  enableUserShouldFail = false;
  grantShouldFail = false;
  accountCreationEnabled = true;
  actorUid = "actor-1";
  actorEmail = "thomas@starryhomestead.com";
  actorEmailVerified = true;
  tokenRevoked = false;
  profiles.set("users/actor-1", { active: true, email: actorEmail });
  authUsers.set(actorEmail, {
    uid: actorUid,
    email: actorEmail,
    disabled: false,
    emailVerified: true,
  });
  projectDocs.set("companies/ws-1/projects/p-1", {
    createdBy: actorUid,
    address: "12 Test Street",
    name: null,
  });
});

describe("role to project preset mapping", () => {
  it("maps staff to VIEW_ONLY and admin to EDITOR", () => {
    expect(projectPresetForManagedRole("staff")).toBe("VIEW_ONLY");
    expect(projectPresetForManagedRole("admin")).toBe("EDITOR");
  });

  it("maps client to CLIENT invite type", () => {
    expect(grantAccessForManagedRole("client")).toEqual({
      inviteType: "CLIENT",
      colleaguePreset: null,
    });
    expect(grantAccessForManagedRole("staff")).toEqual({
      inviteType: "COLLEAGUE",
      colleaguePreset: "VIEW_ONLY",
    });
    expect(grantAccessForManagedRole("admin")).toEqual({
      inviteType: "COLLEAGUE",
      colleaguePreset: "EDITOR",
    });
  });
});

describe("createManagedAccount", () => {
  it("creates disabled auth user then enables after profile and grants", async () => {
    const result = await createManagedAccount({
      actorUid,
      email: "staff@example.com",
      name: "Staff User",
      password: "secret12",
      role: "staff",
      projectAllocations: [{ workspaceId: "ws-1", projectId: "p-1" }],
    });
    expect(result.ok).toBe(true);
    expect(lastCreateUserInput).toMatchObject({
      disabled: true,
      emailVerified: true,
    });
    const authRecord = authUsers.get("staff@example.com");
    expect(authRecord?.disabled).toBe(false);
    const profile = profiles.get(`users/${result.uid}`);
    expect(profile).toMatchObject({
      role: "staff",
      provisioningStatus: "complete",
      emailVerified: true,
    });
    const member = memberDocs.get(
      `companies/ws-1/projects/p-1/members/${result.uid}`,
    );
    expect(member).toMatchObject({
      memberType: "COLLEAGUE",
      permissionPreset: "VIEW_ONLY",
    });
  });

  it("allocates multiple projects for staff", async () => {
    projectDocs.set("companies/ws-1/projects/p-2", {
      createdBy: actorUid,
      address: "99 Second Street",
      name: null,
    });
    const result = await createManagedAccount({
      actorUid,
      email: "multi@example.com",
      name: "Multi User",
      password: "secret12",
      role: "staff",
      projectAllocations: [
        { workspaceId: "ws-1", projectId: "p-1" },
        { workspaceId: "ws-1", projectId: "p-2" },
      ],
    });
    expect(
      memberDocs.get(`companies/ws-1/projects/p-1/members/${result.uid}`),
    ).toBeTruthy();
    expect(
      memberDocs.get(`companies/ws-1/projects/p-2/members/${result.uid}`),
    ).toBeTruthy();
  });

  it("leaves disabled recoverable account when enable fails", async () => {
    enableUserShouldFail = true;
    await expect(
      createManagedAccount({
        actorUid,
        email: "fail@example.com",
        name: "Fail User",
        password: "secret12",
        role: "admin",
        projectAllocations: [],
      }),
    ).rejects.toMatchObject({ code: "provisioning_failed" });
    const authRecord = authUsers.get("fail@example.com");
    expect(authRecord?.disabled).toBe(true);
    expect(profiles.get(`users/${authRecord?.uid}`)?.provisioningStatus).toBe(
      "failed",
    );
  });

  it("does not overwrite duplicate completed accounts", async () => {
    authUsers.set("dup@example.com", {
      uid: "existing",
      email: "dup@example.com",
      disabled: false,
      emailVerified: true,
    });
    profiles.set("users/existing", {
      email: "dup@example.com",
      role: "admin",
      provisioningStatus: "complete",
      accountSource: "admin_created",
    });
    await expect(
      createManagedAccount({
        actorUid,
        email: "dup@example.com",
        name: "Dup User",
        password: "secret12",
        role: "staff",
        projectAllocations: [],
      }),
    ).rejects.toMatchObject({ code: "email_exists" });
    expect(createUserCalls).toBe(0);
  });
});

describe("POST /api/admin/users/create", () => {
  it("rejects non-creator email", async () => {
    actorEmail = "other@example.com";
    const res = await POST(
      authedRequest({
        email: "new@example.com",
        name: "New User",
        password: "secret12",
        role: "staff",
      }),
    );
    expect(res.status).toBe(403);
  });

  it("rejects extra privilege fields", async () => {
    const res = await POST(
      authedRequest({
        email: "new@example.com",
        name: "New User",
        password: "secret12",
        role: "staff",
        permissions: { uploadMedia: true },
      }),
    );
    expect(res.status).toBe(400);
  });

  it("creates admin role account", async () => {
    const res = await POST(
      authedRequest({
        email: "adminuser@example.com",
        name: "Admin User",
        password: "secret12",
        role: "admin",
        projectAllocations: [{ workspaceId: "ws-1", projectId: "p-1" }],
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.role).toBe("admin");
  });

  it("creates client role account with CLIENT membership", async () => {
    const res = await POST(
      authedRequest({
        email: "clientuser@example.com",
        name: "Client User",
        password: "secret12",
        role: "client",
        projectAllocations: [{ workspaceId: "ws-1", projectId: "p-1" }],
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.role).toBe("client");
    const member = memberDocs.get(
      "companies/ws-1/projects/p-1/members/uid-clientuser-example-com",
    );
    expect(member).toMatchObject({
      memberType: "CLIENT",
      permissionPreset: "CLIENT",
    });
  });

  it("rejects invalid role", async () => {
    const res = await POST(
      authedRequest({
        email: "badrole@example.com",
        name: "Bad Role",
        password: "secret12",
        role: "owner",
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe("listManagedAccounts", () => {
  it("returns accounts without passwords", async () => {
    profiles.set("users/u1", {
      email: "listed@example.com",
      role: "staff",
      accountSource: "admin_created",
      provisioningStatus: "complete",
      active: true,
      projectIds: ["p-1"],
      sharedWorkspaceIds: ["ws-1"],
    });
    const list = await listManagedAccounts();
    expect(list.some((a) => a.email === "listed@example.com")).toBe(true);
    expect(list[0]).not.toHaveProperty("password");
  });
});

describe("verifyAccountCreatorRequest", () => {
  it("rejects revoked tokens", async () => {
    tokenRevoked = true;
    await expect(verifyAccountCreatorRequest(authedRequest({}))).rejects.toMatchObject({
      status: 401,
    });
  });
});

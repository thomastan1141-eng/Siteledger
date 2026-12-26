import { readFileSync } from "fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";

// Must match .firebaserc for Storage Rules cross-service reads.
const PROJECT_ID = "siteledger-52e17";
const WORKSPACE = "lifecycle-ws";
const PROJECT = "lifecycle-project";
const STAFF_UID = "staff-lifecycle";
const LEGACY_UID = "legacy-user";

let testEnv: RulesTestEnvironment;

const mediaPath = `companies/${WORKSPACE}/projects/${PROJECT}/updates/2026-08-07/photos/visible.jpg`;

async function seedBaseProject() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `companies/${WORKSPACE}/projects/${PROJECT}`), {
      workspaceId: WORKSPACE,
      companyId: WORKSPACE,
      status: "in_progress",
      createdBy: "creator-1",
      staffIds: [STAFF_UID, LEGACY_UID],
      clientUserIds: [],
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await setDoc(
      doc(db, `companies/${WORKSPACE}/projects/${PROJECT}/members/${STAFF_UID}`),
      {
        uid: STAFF_UID,
        memberType: "COLLEAGUE",
        permissionPreset: "EDITOR",
        status: "ACTIVE",
        permissions: { editProjectDetails: true },
      },
    );
    await setDoc(
      doc(db, `companies/${WORKSPACE}/projects/${PROJECT}/members/${LEGACY_UID}`),
      {
        uid: LEGACY_UID,
        memberType: "COLLEAGUE",
        permissionPreset: "VIEW_ONLY",
        status: "ACTIVE",
        permissions: {
          viewProject: true,
          viewMedia: true,
          downloadMedia: true,
        },
      },
    );
    await setDoc(
      doc(db, `companies/${WORKSPACE}/projects/${PROJECT}/media/m1`),
      {
        mediaLifecycle: "active",
        clientVisible: true,
        uploadedBy: "creator-1",
      },
    );
    await uploadBytes(
      ref(ctx.storage(), mediaPath),
      new Uint8Array([1, 2, 3]),
      {
        contentType: "image/jpeg",
        customMetadata: {
          mediaId: "m1",
          clientVisible: "true",
          uploadedBy: "creator-1",
          projectId: PROJECT,
          workspaceId: WORKSPACE,
        },
      },
    );
  });
}

async function seedUserProfile(
  uid: string,
  profile: Record<string, unknown>,
) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `users/${uid}`), profile);
  });
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
    storage: {
      rules: readFileSync("storage.rules", "utf8"),
      host: "127.0.0.1",
      port: 9199,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
  await seedBaseProject();
});

describe("inactive and deleted account lifecycle", () => {
  it("blocks inactive staff from Firestore project get and Storage media read", async () => {
    await seedUserProfile(STAFF_UID, {
      email: "staff@example.com",
      displayName: "Staff User",
      active: false,
      accountSource: "admin_created",
      role: "staff",
    });

    const fs = testEnv.authenticatedContext(STAFF_UID).firestore();
    await assertFails(
      getDoc(doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}`)),
    );

    const storage = testEnv.authenticatedContext(STAFF_UID).storage();
    await assertFails(getBytes(ref(storage, mediaPath)));
  });

  it("blocks deleted-profile staff the same way", async () => {
    await seedUserProfile(STAFF_UID, {
      email: "deleted@example.com",
      displayName: "Deleted User",
      active: false,
      deleted: true,
      deletionStatus: "complete",
      accountSource: "admin_created",
    });

    const fs = testEnv.authenticatedContext(STAFF_UID).firestore();
    await assertFails(
      getDoc(doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}`)),
    );
    const storage = testEnv.authenticatedContext(STAFF_UID).storage();
    await assertFails(getBytes(ref(storage, mediaPath)));
  });

  it("restores Firestore and Storage access when active:true again", async () => {
    await seedUserProfile(STAFF_UID, {
      email: "staff@example.com",
      displayName: "Staff User",
      active: true,
      accountSource: "admin_created",
      role: "staff",
    });

    const fs = testEnv.authenticatedContext(STAFF_UID).firestore();
    await assertSucceeds(
      getDoc(doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}`)),
    );
    const storage = testEnv.authenticatedContext(STAFF_UID).storage();
    await assertSucceeds(getBytes(ref(storage, mediaPath)));
  });
});

describe("role downgrade with existing session", () => {
  it("prevents write after member preset downgraded to VIEW_ONLY", async () => {
    await seedUserProfile(STAFF_UID, {
      email: "staff@example.com",
      active: true,
      accountSource: "admin_created",
      role: "staff",
    });

    const fs = testEnv.authenticatedContext(STAFF_UID).firestore();
    const projectRef = doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}`);
    await assertSucceeds(
      updateDoc(projectRef, { internalNotes: "before downgrade" }),
    );

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(
        doc(
          ctx.firestore(),
          `companies/${WORKSPACE}/projects/${PROJECT}/members/${STAFF_UID}`,
        ),
        {
          uid: STAFF_UID,
          memberType: "COLLEAGUE",
          permissionPreset: "VIEW_ONLY",
          status: "ACTIVE",
          permissions: {
            viewProject: true,
            viewMedia: true,
            downloadMedia: true,
          },
        },
      );
    });

    await assertFails(
      updateDoc(projectRef, { internalNotes: "after downgrade" }),
    );
    await assertSucceeds(getDoc(projectRef));
  });
});

describe("legacy profiles without new name fields", () => {
  it("still reads assigned project and client-visible media", async () => {
    await seedUserProfile(LEGACY_UID, {
      email: "legacy@example.com",
      displayName: "Legacy Display Only",
      active: true,
      accountSource: "admin_created",
      role: "staff",
      projectIds: [PROJECT],
      sharedWorkspaceIds: [WORKSPACE],
    });

    const fs = testEnv.authenticatedContext(LEGACY_UID).firestore();
    const snap = await assertSucceeds(
      getDoc(doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}`)),
    );
    expect(snap.exists()).toBe(true);

    const mediaSnap = await assertSucceeds(
      getDoc(doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}/media/m1`)),
    );
    expect(mediaSnap.exists()).toBe(true);

    const storage = testEnv.authenticatedContext(LEGACY_UID).storage();
    await assertSucceeds(getBytes(ref(storage, mediaPath)));
  });

  it("still works when active field is absent (legacy default)", async () => {
    await seedUserProfile(LEGACY_UID, {
      email: "legacy@example.com",
      displayName: "Legacy No Active Field",
      accountSource: "admin_created",
      role: "staff",
      projectIds: [PROJECT],
      sharedWorkspaceIds: [WORKSPACE],
    });

    const fs = testEnv.authenticatedContext(LEGACY_UID).firestore();
    await assertSucceeds(
      getDoc(doc(fs, `companies/${WORKSPACE}/projects/${PROJECT}`)),
    );
  });
});

describe("deleted and self-escalation hardening", () => {
  it("blocks deleted profiles from company reads", async () => {
    await seedUserProfile(STAFF_UID, {
      email: "deleted@example.com",
      active: false,
      deleted: true,
      deletionStatus: "complete",
    });

    const fs = testEnv.authenticatedContext(STAFF_UID).firestore();
    await assertFails(getDoc(doc(fs, `companies/${WORKSPACE}`)));
  });

  it("prevents users from self-updating role or active", async () => {
    await seedUserProfile(STAFF_UID, {
      email: "staff@example.com",
      active: true,
      role: "staff",
    });

    const fs = testEnv.authenticatedContext(STAFF_UID).firestore();
    await assertFails(
      updateDoc(doc(fs, `users/${STAFF_UID}`), { role: "admin" }),
    );
    await assertFails(
      updateDoc(doc(fs, `users/${STAFF_UID}`), { active: false }),
    );
  });
});

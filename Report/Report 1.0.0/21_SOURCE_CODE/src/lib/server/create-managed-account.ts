import "server-only";

import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { normalizeAccountEmail } from "@/lib/account-creator";
import { grantProjectAccessToUid } from "@/lib/server/grant-project-access";
import {
  grantAccessForManagedRole,
  parseManagedAccountRole,
  type ManagedAccountRole,
  normalizeUserRoleForDisplay,
} from "@/lib/server/managed-accounts";
import {
  formatManagedAccountNameLabel,
  resolveManagedAccountStatusLabel,
} from "@/lib/account-name";
import { resolveManagedPersonFields } from "@/lib/server/account-name";
import { sanitizeForFirestore } from "@/lib/sanitize";
import { getProjectDisplayTitle } from "@/lib/utils";
import type { AccountProvisioningStatus } from "@/lib/types";

const ALLOWED_BODY_KEYS = new Set([
  "email",
  "password",
  "displayName",
  "title",
  "name",
  "role",
  "projectAllocations",
]);

export type ProjectAllocationInput = {
  workspaceId: string;
  projectId: string;
};

export class ManagedAccountError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ManagedAccountError";
    this.status = status;
    this.code = code;
  }
}

/** @deprecated use ManagedAccountError */
export const CreateClientAccountError = ManagedAccountError;

export function rejectUnexpectedCreateAccountFields(
  body: Record<string, unknown>,
): void {
  const extras = Object.keys(body).filter((key) => !ALLOWED_BODY_KEYS.has(key));
  if (extras.length > 0) {
    throw new ManagedAccountError(
      `Unexpected fields: ${extras.join(", ")}`,
      400,
      "invalid_fields",
    );
  }
}

function validateEmail(email: string): string {
  const normalized = normalizeAccountEmail(email);
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new ManagedAccountError(
      "Enter a valid email address.",
      400,
      "invalid_email",
    );
  }
  return normalized;
}

function validatePassword(password: string): string {
  const value = String(password || "");
  if (value.length < 6) {
    throw new ManagedAccountError(
      "Password must be at least 6 characters.",
      400,
      "invalid_password",
    );
  }
  return value;
}

async function markProvisioningFailed(
  uid: string,
  email: string,
  person: { title: string | null; name: string; displayName: string },
  role: ManagedAccountRole,
) {
  const now = new Date().toISOString();
  await getAdminDb()
    .doc(`users/${uid}`)
    .set(
      sanitizeForFirestore({
        email,
        title: person.title,
        name: person.name,
        displayName: person.displayName,
        role,
        projectIds: [],
        sharedWorkspaceIds: [],
        onboardingComplete: true,
        emailVerified: true,
        active: false,
        accountSource: "admin_created",
        provisioningStatus: "failed",
        provisioningErrorAt: now,
        updatedAt: now,
      }),
      { merge: true },
    );
}

async function assertActorOwnsAllocations(
  actorUid: string,
  allocations: ProjectAllocationInput[],
) {
  const db = getAdminDb();
  for (const alloc of allocations) {
    const snap = await db
      .doc(`companies/${alloc.workspaceId}/projects/${alloc.projectId}`)
      .get();
    if (!snap.exists) {
      throw new ManagedAccountError(
        `Project ${alloc.projectId} was not found.`,
        404,
        "project_not_found",
      );
    }
    if (String(snap.data()?.createdBy || "") !== actorUid) {
      throw new ManagedAccountError(
        "You can only allocate projects you created.",
        403,
        "project_not_owned",
      );
    }
  }
}

export async function createManagedAccount(input: {
  actorUid: string;
  email: string;
  password: string;
  title?: string | null;
  name?: string | null;
  displayName?: string | null;
  role: ManagedAccountRole;
  projectAllocations?: ProjectAllocationInput[];
}) {
  const email = validateEmail(input.email);
  const password = validatePassword(input.password);
  const role = input.role;
  const person = resolveManagedPersonFields({
    title: input.title,
    name: input.name,
    displayName: input.displayName,
    email,
  });
  const allocations = input.projectAllocations || [];

  await assertActorOwnsAllocations(input.actorUid, allocations);

  const auth = getAdminAuth();
  const db = getAdminDb();

  try {
    const existing = await auth.getUserByEmail(email);
    if (existing) {
      const existingProfile = await db.doc(`users/${existing.uid}`).get();
      const status = existingProfile.data()?.provisioningStatus as
        | AccountProvisioningStatus
        | undefined;
      if (status === "complete" || !status) {
        throw new ManagedAccountError(
          "An account with this email already exists.",
          409,
          "email_exists",
        );
      }
      throw new ManagedAccountError(
        "An account with this email exists but provisioning is incomplete. Contact support to recover it.",
        409,
        "provisioning_incomplete",
      );
    }
  } catch (err) {
    if (err instanceof ManagedAccountError) throw err;
    const code =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: string }).code || "")
        : "";
    if (code !== "auth/user-not-found") throw err;
  }

  const now = new Date().toISOString();
  let uid: string | null = null;
  const grantAccess = grantAccessForManagedRole(role);

  try {
    const created = await auth.createUser({
      email,
      password,
      displayName: person.displayName,
      emailVerified: true,
      disabled: true,
    });
    uid = created.uid;

    const userRef = db.doc(`users/${uid}`);
    const existingProfile = await userRef.get();
    if (existingProfile.exists) {
      const status = existingProfile.data()?.provisioningStatus as
        | AccountProvisioningStatus
        | undefined;
      if (status === "complete" || !status) {
        throw new ManagedAccountError(
          "A profile for this account already exists.",
          409,
          "profile_exists",
        );
      }
    }

    await userRef.set(
      sanitizeForFirestore({
        email,
        title: person.title,
        name: person.name,
        displayName: person.displayName,
        role,
        projectIds: [],
        sharedWorkspaceIds: [],
        onboardingComplete: true,
        emailVerified: true,
        active: false,
        accountSource: "admin_created",
        provisioningStatus: "pending",
        createdAt: existingProfile.exists
          ? existingProfile.data()?.createdAt || now
          : now,
        updatedAt: now,
      }),
    );

    for (const alloc of allocations) {
      await grantProjectAccessToUid({
        actorUid: input.actorUid,
        workspaceId: alloc.workspaceId,
        projectId: alloc.projectId,
        targetUid: uid,
        targetEmail: email,
        displayName: person.displayName,
        inviteType: grantAccess.inviteType,
        colleaguePreset: grantAccess.colleaguePreset,
      });
    }

    await auth.updateUser(uid, { disabled: false });

    await userRef.set(
      sanitizeForFirestore({
        active: true,
        provisioningStatus: "complete",
        provisioningCompletedAt: now,
        updatedAt: now,
      }),
      { merge: true },
    );

    const allocatedProjects = await resolveAllocatedProjectLabels(uid);

    return {
      ok: true as const,
      uid,
      email,
      title: person.title,
      name: person.name,
      displayName: person.displayName,
      role,
      allocatedProjects,
    };
  } catch (err) {
    if (uid) {
      try {
        await auth.updateUser(uid, { disabled: true });
      } catch {
        /* keep disabled */
      }
      try {
        await markProvisioningFailed(uid, email, person, role);
      } catch (markErr) {
        console.error("[createManagedAccount] mark failed", markErr);
      }
    }
    if (err instanceof ManagedAccountError) throw err;
    throw new ManagedAccountError(
      err instanceof Error
        ? err.message
        : "Account creation failed. The account may be left disabled for recovery.",
      500,
      "provisioning_failed",
    );
  }
}

export async function resolveAllocatedProjectLabels(uid: string) {
  const db = getAdminDb();
  const accountSnap = await db.doc(`users/${uid}`).get();
  if (!accountSnap.exists) return [];
  const projectIds = Array.isArray(accountSnap.data()?.projectIds)
    ? (accountSnap.data()?.projectIds as string[]).map(String)
    : [];
  const sharedWorkspaceIds = Array.isArray(accountSnap.data()?.sharedWorkspaceIds)
    ? (accountSnap.data()?.sharedWorkspaceIds as string[]).map(String)
    : [];

  const labels: Array<{
    workspaceId: string;
    projectId: string;
    address: string;
  }> = [];

  for (const projectId of projectIds) {
    let found = false;
    for (const workspaceId of sharedWorkspaceIds) {
      const snap = await db
        .doc(`companies/${workspaceId}/projects/${projectId}`)
        .get();
      if (!snap.exists) continue;
      const data = snap.data() || {};
      labels.push({
        workspaceId,
        projectId,
        address: getProjectDisplayTitle({
          address: (data.address as string) ?? null,
          name: (data.name as string) ?? null,
        }),
      });
      found = true;
      break;
    }
    if (!found) {
      labels.push({
        workspaceId: "",
        projectId,
        address: projectId,
      });
    }
  }

  return labels;
}

export async function listManagedAccounts() {
  const db = getAdminDb();
  const auth = getAdminAuth();
  const snap = await db
    .collection("users")
    .where("accountSource", "==", "admin_created")
    .get();

  const accounts = await Promise.all(
    snap.docs
      .filter((doc) => {
        const data = doc.data();
        return data.deleted !== true && data.deletionStatus !== "complete";
      })
      .map(async (doc) => {
      const data = doc.data();
      const role = normalizeUserRoleForDisplay(data.role);
      const allocatedProjects = await resolveAllocatedProjectLabels(doc.id);
      let authDisabled = false;
      try {
        const authUser = await auth.getUser(doc.id);
        authDisabled = authUser.disabled;
      } catch {
        authDisabled = true;
      }
      const title = data.title ? String(data.title) : null;
      const name = data.name ? String(data.name) : null;
      const displayName = String(data.displayName || data.email || "");
      const createdAt = data.createdAt ? String(data.createdAt) : null;
      const statusLabel = resolveManagedAccountStatusLabel({
        provisioningStatus: String(data.provisioningStatus || "complete"),
        profileActive: data.active !== false,
        authDisabled,
      });
      return {
        uid: doc.id,
        email: String(data.email || ""),
        title,
        name,
        displayName,
        nameLabel: formatManagedAccountNameLabel({
          title,
          name,
          displayName,
          email: String(data.email || ""),
        }),
        role,
        active: data.active !== false && !authDisabled,
        authDisabled,
        provisioningStatus: String(data.provisioningStatus || "complete"),
        createdAt,
        statusLabel,
        allocatedProjects,
      };
    }),
  );

  return accounts
    .filter((a) => a.provisioningStatus !== "pending")
    .sort((a, b) => {
      const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
      const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
      if (aTime !== bTime) return bTime - aTime;
      return a.email.localeCompare(b.email);
    });
}

export { parseManagedAccountRole };

/** @deprecated use createManagedAccount */
export const createClientAccount = createManagedAccount;

import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import {
  ACCOUNT_CREATOR_EMAIL,
  normalizeAccountEmail,
} from "@/lib/account-creator";
import { isManagedProvisionedAccount } from "@/lib/server/managed-accounts";
import { writeAuditEvent } from "@/lib/server/audit";
import { sanitizeForFirestore } from "@/lib/sanitize";

export type ManagedAccountDeletionStatus =
  | "pending"
  | "access_revoked"
  | "members_cleared"
  | "auth_deleted"
  | "complete"
  | "failed";

export class ManagedAccountDeleteError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ManagedAccountDeleteError";
    this.status = status;
    this.code = code;
  }
}

function logDeletionEvent(input: {
  operatorUid: string;
  targetUid: string;
  result: "success" | "failed" | "rejected";
  code?: string;
  message?: string;
}) {
  console.info("[managed-account-delete]", {
    operatorUid: input.operatorUid,
    targetUid: input.targetUid,
    result: input.result,
    code: input.code || null,
    message: input.message || null,
    at: new Date().toISOString(),
  });
}

async function loadManagedDeleteTarget(uid: string) {
  const db = getAdminDb();
  const profileSnap = await db.doc(`users/${uid}`).get();
  if (!profileSnap.exists) {
    throw new ManagedAccountDeleteError("Account not found.", 404, "not_found");
  }
  const profile = profileSnap.data() || {};
  if (!isManagedProvisionedAccount(profile)) {
    throw new ManagedAccountDeleteError(
      "Only managed accounts can be deleted here.",
      403,
      "not_managed",
    );
  }
  if (profile.deleted === true || profile.deletionStatus === "complete") {
    throw new ManagedAccountDeleteError(
      "This account has already been deleted.",
      409,
      "already_deleted",
    );
  }

  const auth = getAdminAuth();
  let authUser: { uid: string; email?: string; disabled: boolean } | null = null;
  try {
    authUser = await auth.getUser(uid);
  } catch {
    authUser = null;
  }

  return { profile, authUser };
}

function assertDeleteAllowed(
  actorUid: string,
  targetUid: string,
  targetEmail: string | null | undefined,
) {
  if (actorUid === targetUid) {
    throw new ManagedAccountDeleteError(
      "You cannot delete your own account.",
      403,
      "self_delete_forbidden",
    );
  }
  const normalized = normalizeAccountEmail(targetEmail);
  if (normalized === ACCOUNT_CREATOR_EMAIL) {
    throw new ManagedAccountDeleteError(
      "The account manager cannot be deleted.",
      403,
      "creator_protected",
    );
  }
}

async function assertTargetHasNoOwnership(uid: string) {
  const db = getAdminDb();
  const [ownedProjects, ownedWorkspaces] = await Promise.all([
    db.collectionGroup("projects").where("createdBy", "==", uid).limit(1).get(),
    db.collection("workspaces").where("ownerUid", "==", uid).limit(1).get(),
  ]);

  if (!ownedProjects.empty) {
    throw new ManagedAccountDeleteError(
      "This account owns one or more projects. Transfer or remove project ownership before deleting the account.",
      409,
      "owns_projects",
    );
  }
  if (!ownedWorkspaces.empty) {
    throw new ManagedAccountDeleteError(
      "This account owns one or more workspaces. Transfer or remove workspace ownership before deleting the account.",
      409,
      "owns_workspaces",
    );
  }
}

async function revokeAuthAccess(uid: string) {
  const auth = getAdminAuth();
  try {
    await auth.updateUser(uid, { disabled: true });
  } catch (err) {
    throw new ManagedAccountDeleteError(
      err instanceof Error
        ? err.message
        : "Could not disable the auth account.",
      500,
      "auth_disable_failed",
    );
  }
  try {
    await auth.revokeRefreshTokens(uid);
  } catch (err) {
    throw new ManagedAccountDeleteError(
      err instanceof Error
        ? err.message
        : "Auth was disabled but session revocation failed. Retry deletion.",
      500,
      "token_revoke_failed",
    );
  }
}

async function markDeletionStatus(
  uid: string,
  patch: Record<string, unknown>,
) {
  const now = new Date().toISOString();
  await getAdminDb()
    .doc(`users/${uid}`)
    .set(
      sanitizeForFirestore({
        ...patch,
        updatedAt: now,
      }),
      { merge: true },
    );
}

async function clearManagedMemberships(
  uid: string,
  profile: Record<string, unknown>,
  actorUid: string,
) {
  const db = getAdminDb();
  const now = new Date().toISOString();
  const projectIds = Array.isArray(profile.projectIds)
    ? (profile.projectIds as string[]).map(String)
    : [];
  const sharedWorkspaceIds = Array.isArray(profile.sharedWorkspaceIds)
    ? (profile.sharedWorkspaceIds as string[]).map(String)
    : [];

  const refs: Array<{ workspaceId: string; projectId: string }> = [];
  for (const projectId of projectIds) {
    for (const workspaceId of sharedWorkspaceIds) {
      const projectSnap = await db
        .doc(`companies/${workspaceId}/projects/${projectId}`)
        .get();
      if (projectSnap.exists) {
        refs.push({ workspaceId, projectId });
        break;
      }
    }
  }

  const memberSnap = await db
    .collectionGroup("members")
    .where("uid", "==", uid)
    .get();
  for (const doc of memberSnap.docs) {
    const parts = doc.ref.path.split("/");
    const workspaceId = parts[1];
    const projectId = parts[3];
    if (
      workspaceId &&
      projectId &&
      !refs.some((r) => r.workspaceId === workspaceId && r.projectId === projectId)
    ) {
      refs.push({ workspaceId, projectId });
    }
  }

  for (const ref of refs) {
    const memberRef = db.doc(
      `companies/${ref.workspaceId}/projects/${ref.projectId}/members/${uid}`,
    );
    const projectRef = db.doc(
      `companies/${ref.workspaceId}/projects/${ref.projectId}`,
    );
    const companyUserRef = db.doc(
      `companies/${ref.workspaceId}/users/${uid}`,
    );
    const batch = db.batch();
    batch.set(
      memberRef,
      sanitizeForFirestore({
        status: "REMOVED",
        updatedAt: now,
        revokedAt: now,
        revokedBy: actorUid,
        removedReason: "managed_account_deleted",
      }),
      { merge: true },
    );
    batch.set(
      projectRef,
      sanitizeForFirestore({
        clientUserIds: FieldValue.arrayRemove(uid),
        staffIds: FieldValue.arrayRemove(uid),
        updatedAt: now,
      }),
      { merge: true },
    );
    batch.set(
      companyUserRef,
      sanitizeForFirestore({
        active: false,
        projectIds: [],
        updatedAt: now,
      }),
      { merge: true },
    );
    await batch.commit();
  }

  await markDeletionStatus(uid, {
    projectIds: [],
    sharedWorkspaceIds: [],
    active: false,
    deletionStatus: "members_cleared",
    membersClearedAt: now,
    membersClearedBy: actorUid,
  });
}

async function deleteAuthUser(uid: string) {
  const auth = getAdminAuth();
  try {
    await auth.deleteUser(uid);
  } catch (err) {
    const code =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: string }).code || "")
        : "";
    if (code === "auth/user-not-found") return;
    throw new ManagedAccountDeleteError(
      err instanceof Error
        ? err.message
        : "Could not delete the auth account. Retry deletion.",
      500,
      "auth_delete_failed",
    );
  }
}

async function finalizeDeletedProfile(
  uid: string,
  actorUid: string,
  email: string,
) {
  const now = new Date().toISOString();
  await markDeletionStatus(uid, {
    email,
    active: false,
    deleted: true,
    authDeleted: true,
    deletionStatus: "complete",
    deletedAt: now,
    deletedBy: actorUid,
    projectIds: [],
    sharedWorkspaceIds: [],
  });
}

async function writeDeletionAudit(
  actorUid: string,
  targetUid: string,
  targetEmail: string,
) {
  const actorSnap = await getAdminDb().doc(`users/${actorUid}`).get();
  const workspaceId = String(
    actorSnap.data()?.defaultWorkspaceId ||
      actorSnap.data()?.companyId ||
      "",
  ).trim();
  if (!workspaceId) return;
  await writeAuditEvent({
    workspaceId,
    action: "MANAGED_ACCOUNT_DELETED",
    performedBy: actorUid,
    affectedUserId: targetUid,
    newValue: {
      email: targetEmail,
      source: "account_management",
    },
  });
}

export async function deleteManagedAccount(input: {
  actorUid: string;
  targetUid: string;
  confirmEmail: string;
}) {
  const targetUid = input.targetUid.trim();
  const confirmEmail = normalizeAccountEmail(input.confirmEmail);
  if (!targetUid || !confirmEmail) {
    throw new ManagedAccountDeleteError(
      "Target account and confirmation email are required.",
      400,
      "missing_fields",
    );
  }

  const { profile, authUser } = await loadManagedDeleteTarget(targetUid);
  const targetEmail = normalizeAccountEmail(
    String(profile.email || authUser?.email || ""),
  );
  if (!targetEmail) {
    throw new ManagedAccountDeleteError(
      "Target account has no email address.",
      400,
      "missing_email",
    );
  }
  if (confirmEmail !== targetEmail) {
    throw new ManagedAccountDeleteError(
      "Confirmation email does not match.",
      400,
      "confirm_email_mismatch",
    );
  }

  assertDeleteAllowed(input.actorUid, targetUid, targetEmail);
  await assertTargetHasNoOwnership(targetUid);

  const deletionStatus = String(
    profile.deletionStatus || "",
  ) as ManagedAccountDeletionStatus;
  const now = new Date().toISOString();

  try {
    let latestSnap = await getAdminDb().doc(`users/${targetUid}`).get();
    let latestStatus = String(latestSnap.data()?.deletionStatus || deletionStatus);

    if (
      latestStatus !== "access_revoked" &&
      latestStatus !== "members_cleared" &&
      latestStatus !== "auth_deleted" &&
      latestStatus !== "complete"
    ) {
      await markDeletionStatus(targetUid, {
        deletionStatus: "pending",
        deletionRequestedAt: now,
        deletionRequestedBy: input.actorUid,
        active: false,
      });
      if (authUser) {
        await revokeAuthAccess(targetUid);
      }
      await markDeletionStatus(targetUid, {
        deletionStatus: "access_revoked",
        accessRevokedAt: now,
        accessRevokedBy: input.actorUid,
        active: false,
      });
      latestSnap = await getAdminDb().doc(`users/${targetUid}`).get();
      latestStatus = String(latestSnap.data()?.deletionStatus || "access_revoked");
    }

    if (latestStatus !== "members_cleared" && latestStatus !== "auth_deleted") {
      await clearManagedMemberships(
        targetUid,
        latestSnap.data() || profile,
        input.actorUid,
      );
      latestSnap = await getAdminDb().doc(`users/${targetUid}`).get();
      latestStatus = String(latestSnap.data()?.deletionStatus || "members_cleared");
    }

    let authStillExists = false;
    try {
      await getAdminAuth().getUser(targetUid);
      authStillExists = true;
    } catch {
      authStillExists = false;
    }

    if (authStillExists) {
      await deleteAuthUser(targetUid);
      await markDeletionStatus(targetUid, {
        deletionStatus: "auth_deleted",
        authDeletedAt: now,
        authDeletedBy: input.actorUid,
        authDeleted: true,
        active: false,
      });
    }

    await finalizeDeletedProfile(targetUid, input.actorUid, targetEmail);
    await writeDeletionAudit(input.actorUid, targetUid, targetEmail);
    logDeletionEvent({
      operatorUid: input.actorUid,
      targetUid,
      result: "success",
    });

    return { ok: true as const, uid: targetUid, email: targetEmail };
  } catch (err) {
    try {
      await markDeletionStatus(targetUid, {
        deletionStatus: "failed",
        deletionFailedAt: now,
        deletionError:
          err instanceof Error ? err.message : "Managed account deletion failed.",
      });
    } catch {
      /* keep prior state for retry */
    }
    logDeletionEvent({
      operatorUid: input.actorUid,
      targetUid,
      result: "failed",
      code:
        err instanceof ManagedAccountDeleteError
          ? err.code
          : "deletion_failed",
      message: err instanceof Error ? err.message : "Deletion failed.",
    });
    if (err instanceof ManagedAccountDeleteError) throw err;
    throw new ManagedAccountDeleteError(
      err instanceof Error ? err.message : "Managed account deletion failed.",
      500,
      "deletion_failed",
    );
  }
}

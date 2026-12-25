import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import {
  ACCOUNT_CREATOR_EMAIL,
  normalizeAccountEmail,
} from "@/lib/account-creator";
import {
  resolveManagedAccountStatusLabel,
  formatManagedAccountNameLabel,
} from "@/lib/account-name";
import {
  grantAccessForManagedRole,
  isManagedProvisionedAccount,
  normalizeUserRoleForDisplay,
  type ManagedAccountRole,
} from "@/lib/server/managed-accounts";
import {
  resolveAllocatedProjectLabels,
} from "@/lib/server/create-managed-account";
import { sanitizeForFirestore } from "@/lib/sanitize";
import {
  accessLevelToLegacyPreset,
  colleaguePresetToAccessLevel,
  permissionsForPreset,
} from "@/lib/permissions";
import type { AccountProvisioningStatus } from "@/lib/types";

export class ManagedAccountUpdateError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ManagedAccountUpdateError";
    this.status = status;
    this.code = code;
  }
}

async function loadManagedTarget(uid: string) {
  const db = getAdminDb();
  const profileSnap = await db.doc(`users/${uid}`).get();
  if (!profileSnap.exists) {
    throw new ManagedAccountUpdateError("Account not found.", 404, "not_found");
  }
  const profile = profileSnap.data() || {};
  if (!isManagedProvisionedAccount(profile)) {
    throw new ManagedAccountUpdateError(
      "Only managed accounts can be updated here.",
      403,
      "not_managed",
    );
  }
  const auth = getAdminAuth();
  let authUser;
  try {
    authUser = await auth.getUser(uid);
  } catch {
    throw new ManagedAccountUpdateError(
      "Auth account not found.",
      404,
      "auth_not_found",
    );
  }
  return { profile, authUser };
}

function assertNotSelf(actorUid: string, targetUid: string) {
  if (actorUid === targetUid) {
    throw new ManagedAccountUpdateError(
      "You cannot change the status of your own account.",
      403,
      "self_status_forbidden",
    );
  }
}

function assertNotAccountCreatorTarget(email: string | null | undefined) {
  const normalized = normalizeAccountEmail(email);
  if (normalized === ACCOUNT_CREATOR_EMAIL) {
    throw new ManagedAccountUpdateError(
      "The account manager cannot be deactivated.",
      403,
      "creator_protected",
    );
  }
}

async function listTargetProjectRefs(uid: string, profile: Record<string, unknown>) {
  const projectIds = Array.isArray(profile.projectIds)
    ? (profile.projectIds as string[]).map(String)
    : [];
  const sharedWorkspaceIds = Array.isArray(profile.sharedWorkspaceIds)
    ? (profile.sharedWorkspaceIds as string[]).map(String)
    : [];
  const refs: Array<{ workspaceId: string; projectId: string }> = [];
  const db = getAdminDb();

  for (const projectId of projectIds) {
    for (const workspaceId of sharedWorkspaceIds) {
      const snap = await db
        .doc(`companies/${workspaceId}/projects/${projectId}`)
        .get();
      if (!snap.exists) continue;
      refs.push({ workspaceId, projectId });
      break;
    }
  }
  return refs;
}

async function syncProjectMembershipsForRole(
  uid: string,
  role: ManagedAccountRole,
  profile: Record<string, unknown>,
  actorUid: string,
) {
  const grantAccess = grantAccessForManagedRole(role);
  const refs = await listTargetProjectRefs(uid, profile);
  const db = getAdminDb();
  const now = new Date().toISOString();

  for (const ref of refs) {
    const memberRef = db.doc(
      `companies/${ref.workspaceId}/projects/${ref.projectId}/members/${uid}`,
    );
    const projectRef = db.doc(
      `companies/${ref.workspaceId}/projects/${ref.projectId}`,
    );
    const memberSnap = await memberRef.get();
    if (!memberSnap.exists) continue;
    if (String(memberSnap.data()?.status || "") !== "ACTIVE") continue;

    const isClient = grantAccess.inviteType === "CLIENT";
    const accessLevel = isClient
      ? "VIEWER"
      : colleaguePresetToAccessLevel(grantAccess.colleaguePreset) || "VIEWER";
    const permissionPreset = isClient
      ? "CLIENT"
      : accessLevelToLegacyPreset(accessLevel);
    const permissions = isClient
      ? null
      : permissionsForPreset(grantAccess.colleaguePreset || "VIEW_ONLY");

    const batch = db.batch();
    batch.set(
      memberRef,
      sanitizeForFirestore({
        role: isClient ? "CLIENT" : "COLLEAGUE",
        memberType: isClient ? "CLIENT" : "COLLEAGUE",
        accessLevel,
        permissionPreset,
        permissions,
        updatedAt: now,
        sharedBy: actorUid,
      }),
      { merge: true },
    );

    const projectPatch: Record<string, unknown> = {
      updatedAt: now,
      workspaceId: ref.workspaceId,
      companyId: ref.workspaceId,
    };
    if (isClient) {
      projectPatch.clientUserIds = FieldValue.arrayUnion(uid);
      projectPatch.staffIds = FieldValue.arrayRemove(uid);
    } else {
      projectPatch.staffIds = FieldValue.arrayUnion(uid);
      projectPatch.clientUserIds = FieldValue.arrayRemove(uid);
    }
    batch.set(projectRef, sanitizeForFirestore(projectPatch), { merge: true });
    await batch.commit();
  }
}

export async function updateManagedAccountRole(input: {
  actorUid: string;
  targetUid: string;
  role: ManagedAccountRole;
}) {
  const role = input.role;
  const { profile, authUser } = await loadManagedTarget(input.targetUid);
  const now = new Date().toISOString();
  const db = getAdminDb();

  await syncProjectMembershipsForRole(
    input.targetUid,
    role,
    profile,
    input.actorUid,
  );

  await db.doc(`users/${input.targetUid}`).set(
    sanitizeForFirestore({
      role,
      displayName: String(profile.displayName || authUser.displayName || ""),
      updatedAt: now,
      roleUpdatedAt: now,
      roleUpdatedBy: input.actorUid,
    }),
    { merge: true },
  );

  await getAdminAuth().updateUser(input.targetUid, {
    displayName: String(profile.displayName || authUser.displayName || ""),
  });

  return summarizeManagedAccount(input.targetUid);
}

export async function updateManagedAccountStatus(input: {
  actorUid: string;
  targetUid: string;
  active: boolean;
}) {
  assertNotSelf(input.actorUid, input.targetUid);
  const { profile } = await loadManagedTarget(input.targetUid);
  assertNotAccountCreatorTarget(profile.email as string | undefined);

  const provisioningStatus = String(
    profile.provisioningStatus || "complete",
  ) as AccountProvisioningStatus;
  if (input.active && provisioningStatus !== "complete") {
    throw new ManagedAccountUpdateError(
      "This account has not finished provisioning and cannot be activated.",
      409,
      "provisioning_incomplete",
    );
  }
  if (!input.active && provisioningStatus === "failed") {
    throw new ManagedAccountUpdateError(
      "Failed provisioning accounts stay disabled until recovered manually.",
      409,
      "provisioning_failed",
    );
  }

  const auth = getAdminAuth();
  const db = getAdminDb();
  const now = new Date().toISOString();
  const userRef = db.doc(`users/${input.targetUid}`);

  if (!input.active) {
    try {
      await auth.updateUser(input.targetUid, { disabled: true });
    } catch (err) {
      throw new ManagedAccountUpdateError(
        err instanceof Error
          ? err.message
          : "Could not disable the auth account.",
        500,
        "auth_disable_failed",
      );
    }

    try {
      await auth.revokeRefreshTokens(input.targetUid);
    } catch (err) {
      throw new ManagedAccountUpdateError(
        err instanceof Error
          ? err.message
          : "Auth was disabled but session revocation failed. Retry status update.",
        500,
        "token_revoke_failed",
      );
    }

    try {
      await userRef.set(
        sanitizeForFirestore({
          active: false,
          deactivatedAt: now,
          deactivatedBy: input.actorUid,
          updatedAt: now,
        }),
        { merge: true },
      );
    } catch (err) {
      throw new ManagedAccountUpdateError(
        err instanceof Error
          ? err.message
          : "Auth was disabled but the profile could not be updated. Retry status update.",
        500,
        "profile_deactivate_failed",
      );
    }
  } else {
    try {
      await userRef.set(
        sanitizeForFirestore({
          active: true,
          deactivatedAt: null,
          deactivatedBy: null,
          updatedAt: now,
          reactivatedAt: now,
          reactivatedBy: input.actorUid,
        }),
        { merge: true },
      );
    } catch (err) {
      throw new ManagedAccountUpdateError(
        err instanceof Error
          ? err.message
          : "Could not update the account profile.",
        500,
        "profile_activate_failed",
      );
    }

    try {
      await auth.updateUser(input.targetUid, { disabled: false });
    } catch (err) {
      try {
        await userRef.set(
          sanitizeForFirestore({
            active: false,
            updatedAt: now,
          }),
          { merge: true },
        );
      } catch {
        /* best effort rollback */
      }
      throw new ManagedAccountUpdateError(
        err instanceof Error
          ? err.message
          : "Profile was updated but auth could not be re-enabled.",
        500,
        "auth_enable_failed",
      );
    }
  }

  return summarizeManagedAccount(input.targetUid);
}

export async function summarizeManagedAccount(uid: string) {
  const { profile, authUser } = await loadManagedTarget(uid);
  const allocatedProjects = await resolveAllocatedProjectLabels(uid);
  const title = profile.title ? String(profile.title) : null;
  const name = profile.name ? String(profile.name) : null;
  const displayName = String(
    profile.displayName || authUser.displayName || profile.email || "",
  );
  const statusLabel = resolveManagedAccountStatusLabel({
    provisioningStatus: String(profile.provisioningStatus || "complete"),
    profileActive: profile.active !== false,
    authDisabled: authUser.disabled,
  });

  return {
    uid,
    email: String(profile.email || authUser.email || ""),
    title,
    name,
    displayName,
    nameLabel: formatManagedAccountNameLabel({
      title,
      name,
      displayName,
      email: String(profile.email || authUser.email || ""),
    }),
    role: normalizeUserRoleForDisplay(profile.role),
    active: profile.active !== false && !authUser.disabled,
    authDisabled: authUser.disabled,
    provisioningStatus: String(profile.provisioningStatus || "complete"),
    createdAt: profile.createdAt ? String(profile.createdAt) : null,
    statusLabel,
    allocatedProjects,
  };
}

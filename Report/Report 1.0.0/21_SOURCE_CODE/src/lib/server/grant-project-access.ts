import "server-only";

import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { assertCanManageProjectAccess } from "@/lib/server/invitations";
import { writeAuditEvent } from "@/lib/server/audit";
import {
  accessLevelToLegacyPreset,
  colleaguePresetToAccessLevel,
  permissionsForPreset,
} from "@/lib/permissions";
import { sanitizeForFirestore } from "@/lib/sanitize";
import type { ColleaguePreset, InviteType } from "@/lib/types";

export type ProjectAllocationRef = {
  workspaceId: string;
  projectId: string;
};

/**
 * Admin SDK grant for account provisioning — target uid is known and may be disabled.
 * Reuses the same member + staffIds atomic write model as direct share.
 */
export async function grantProjectAccessToUid(input: {
  actorUid: string;
  workspaceId: string;
  projectId: string;
  targetUid: string;
  targetEmail: string;
  displayName: string;
  inviteType: InviteType;
  colleaguePreset?: ColleaguePreset | null;
}) {
  const workspaceId = input.workspaceId.trim();
  const projectId = input.projectId.trim();
  const targetUid = input.targetUid.trim();
  if (!workspaceId || !projectId || !targetUid) {
    throw Object.assign(new Error("Invalid project allocation."), { status: 400 });
  }

  await assertCanManageProjectAccess(input.actorUid, workspaceId, projectId);

  const db = getAdminDb();
  const memberRef = db.doc(
    `companies/${workspaceId}/projects/${projectId}/members/${targetUid}`,
  );
  const projectRef = db.doc(`companies/${workspaceId}/projects/${projectId}`);
  const accountRef = db.doc(`users/${targetUid}`);

  const [memberSnap, accountSnap] = await Promise.all([
    memberRef.get(),
    accountRef.get(),
  ]);

  if (
    memberSnap.exists &&
    String(memberSnap.data()?.status || "") === "ACTIVE"
  ) {
    return { alreadyShared: true as const };
  }

  const now = new Date().toISOString();
  const isClient = input.inviteType === "CLIENT";
  const memberType = isClient ? "CLIENT" : "COLLEAGUE";
  const memberRole = isClient ? "CLIENT" : "COLLEAGUE";
  const accessLevel = isClient
    ? "VIEWER"
    : colleaguePresetToAccessLevel(input.colleaguePreset) || "VIEWER";
  const permissionPreset = isClient
    ? "CLIENT"
    : accessLevelToLegacyPreset(accessLevel);
  const permissions = isClient
    ? null
    : permissionsForPreset(input.colleaguePreset || "VIEW_ONLY");

  const batch = db.batch();
  batch.set(
    memberRef,
    sanitizeForFirestore({
      uid: targetUid,
      workspaceId,
      projectId,
      displayName: input.displayName,
      email: input.targetEmail,
      role: memberRole,
      memberType,
      accessLevel,
      permissionPreset,
      permissions,
      status: "ACTIVE",
      invitedBy: input.actorUid,
      invitedAt: now,
      acceptedAt: now,
      createdBy: input.actorUid,
      createdAt: memberSnap.exists
        ? memberSnap.data()?.createdAt || now
        : now,
      updatedAt: now,
      sharedAt: now,
      sharedBy: input.actorUid,
      source: "account_management",
    }),
    { merge: true },
  );

  const projectPatch: Record<string, unknown> = {
    updatedAt: now,
    workspaceId,
    companyId: workspaceId,
  };
  if (isClient) {
    projectPatch.clientUserIds = FieldValue.arrayUnion(targetUid);
    projectPatch.staffIds = FieldValue.arrayRemove(targetUid);
  } else {
    projectPatch.staffIds = FieldValue.arrayUnion(targetUid);
    projectPatch.clientUserIds = FieldValue.arrayRemove(targetUid);
  }
  batch.set(projectRef, sanitizeForFirestore(projectPatch), { merge: true });

  const accountPatch: Record<string, unknown> = {
    email: input.targetEmail,
    displayName:
      (accountSnap.exists && accountSnap.data()?.displayName) ||
      input.displayName,
    projectIds: FieldValue.arrayUnion(projectId),
    sharedWorkspaceIds: FieldValue.arrayUnion(workspaceId),
    updatedAt: now,
  };
  if (!accountSnap.exists) {
    accountPatch.createdAt = now;
  }
  batch.set(accountRef, sanitizeForFirestore(accountPatch), { merge: true });

  await batch.commit();

  await writeAuditEvent({
    workspaceId,
    projectId,
    action: "PROJECT_MEMBER_SHARED",
    performedBy: input.actorUid,
    affectedUserId: targetUid,
    newValue: {
      inviteType: input.inviteType,
      email: input.targetEmail,
      source: "account_management",
      permissionPreset: isClient ? "CLIENT" : input.colleaguePreset,
    },
  });

  return { alreadyShared: false as const };
}

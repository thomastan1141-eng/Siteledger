import "server-only";

import {
  FieldValue,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import {
  ACCOUNT_CREATOR_EMAIL,
  normalizeAccountEmail,
} from "@/lib/account-creator";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import {
  assertCanManageProjectAccess,
  normalizeEmail,
} from "@/lib/server/invitations";
import { writeAuditEvent } from "@/lib/server/audit";
import {
  accessLevelToLegacyPreset,
  colleaguePresetToAccessLevel,
  mergePermissions,
  permissionsForPreset,
} from "@/lib/permissions";
import { sanitizeForFirestore } from "@/lib/sanitize";
import type {
  ColleaguePermissions,
  ColleaguePreset,
  InviteType,
} from "@/lib/types";

export class ProjectAccessError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "ProjectAccessError";
    this.status = status;
    this.code = code;
  }
}

function validateTemporaryPassword(raw: string) {
  const password = String(raw || "").trim();
  if (password.length < 6) {
    throw new ProjectAccessError(
      "Temporary password must be at least 6 characters.",
      400,
      "weak_password",
    );
  }
  return password;
}

type ShareTarget = {
  uid: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  provisionedWithTemporaryPassword: boolean;
};

async function resolveShareTarget(input: {
  email: string;
  inviteType: InviteType;
  displayName?: string | null;
  temporaryPassword?: string | null;
}): Promise<ShareTarget> {
  const normalized = normalizeEmail(input.email);
  if (input.inviteType === "CLIENT") {
    const rawPassword = String(input.temporaryPassword || "").trim();
    if (!rawPassword) {
      const existing = await lookupShareableAuthUser(input.email);
      return {
        ...existing,
        displayName: existing.displayName,
        provisionedWithTemporaryPassword: false,
      };
    }
    const temporaryPassword = validateTemporaryPassword(rawPassword);
    try {
      const existing = await getAdminAuth().getUserByEmail(normalized);
      if (existing?.uid) {
        await reclaimAuthEmailForAccessClient(existing);
      }
    } catch (err) {
      if (err instanceof ProjectAccessError) throw err;
      const code =
        typeof err === "object" && err && "code" in err
          ? String((err as { code?: string }).code || "")
          : "";
      if (code !== "auth/user-not-found") throw err;
    }

    const label =
      input.displayName?.trim() ||
      normalized.split("@")[0] ||
      normalized;
    const created = await getAdminAuth().createUser({
      email: normalized,
      password: temporaryPassword,
      displayName: label,
      emailVerified: true,
    });
    return {
      uid: created.uid,
      email: normalized,
      displayName: label,
      emailVerified: true,
      provisionedWithTemporaryPassword: true,
    };
  }

  const existing = await lookupShareableAuthUser(input.email);
  return {
    ...existing,
    displayName: existing.displayName,
    provisionedWithTemporaryPassword: false,
  };
}

export async function lookupShareableAuthUser(email: string) {
  const normalized = normalizeEmail(email);
  if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new ProjectAccessError("Enter a valid email.", 400, "invalid_email");
  }

  try {
    const user = await getAdminAuth().getUserByEmail(normalized);
    if (user.disabled) {
      throw new ProjectAccessError(
        "This SiteLedger account is disabled.",
        403,
        "disabled",
      );
    }
    if (!user.emailVerified) {
      throw new ProjectAccessError(
        "This SiteLedger account has not verified its email yet.",
        403,
        "unverified",
      );
    }
    return {
      uid: user.uid,
      email: user.email || normalized,
      displayName: user.displayName || null,
      emailVerified: true,
    };
  } catch (err) {
    if (err instanceof ProjectAccessError) throw err;
    const code =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: string }).code || "")
        : "";
    if (code === "auth/user-not-found") {
      throw new ProjectAccessError(
        "This email is not registered with SiteLedger.",
        404,
        "not_registered",
      );
    }
    throw err;
  }
}

function resolveColleaguePermissions(
  preset: ColleaguePreset | null | undefined,
  permissions?: Partial<ColleaguePermissions> | null,
) {
  const resolvedPreset = preset || "VIEW_ONLY";
  return {
    preset: resolvedPreset,
    permissions: mergePermissions(
      permissionsForPreset(resolvedPreset),
      permissions,
    ),
  };
}

/**
 * Immediate project share — no invitation token. Atomic member + array writes.
 */
export async function shareProjectAccess(input: {
  actorUid: string;
  workspaceId: string;
  projectId: string;
  email: string;
  inviteType: InviteType;
  displayName?: string | null;
  colleaguePreset?: ColleaguePreset | null;
  permissions?: Partial<ColleaguePermissions> | null;
  temporaryPassword?: string | null;
}) {
  const workspaceId = input.workspaceId.trim();
  const projectId = input.projectId.trim();
  if (!workspaceId || !projectId) {
    throw new ProjectAccessError("Workspace and project are required.", 400);
  }
  if (input.inviteType !== "CLIENT" && input.inviteType !== "COLLEAGUE") {
    throw new ProjectAccessError("Share as Client or Colleague.", 400);
  }

  const projectSnap = await assertCanManageProjectAccess(
    input.actorUid,
    workspaceId,
    projectId,
  );
  const project = projectSnap.data() || {};
  const target = await resolveShareTarget({
    email: input.email,
    inviteType: input.inviteType,
    displayName: input.displayName,
    temporaryPassword: input.temporaryPassword,
  });

  if (target.uid === input.actorUid) {
    throw new ProjectAccessError(
      "You cannot share a project with your own account.",
      400,
      "self_share",
    );
  }
  if (project.createdBy && String(project.createdBy) === target.uid) {
    throw new ProjectAccessError(
      "The project owner already has access.",
      400,
      "owner_share",
    );
  }

  const db = getAdminDb();
  const memberRef = db.doc(
    `companies/${workspaceId}/projects/${projectId}/members/${target.uid}`,
  );
  const projectRef = db.doc(`companies/${workspaceId}/projects/${projectId}`);
  const companyUserRef = db.doc(`companies/${workspaceId}/users/${target.uid}`);
  const accountRef = db.doc(`users/${target.uid}`);

  const [memberSnap, companyUserSnap, accountSnap] = await Promise.all([
    memberRef.get(),
    companyUserRef.get(),
    accountRef.get(),
  ]);

  if (
    memberSnap.exists &&
    String(memberSnap.data()?.status || "") === "ACTIVE"
  ) {
    return {
      ok: true as const,
      alreadyShared: true as const,
      uid: target.uid,
      email: target.email,
      inviteType: input.inviteType,
      projectId,
      workspaceId,
    };
  }

  const now = new Date().toISOString();
  const displayName =
    input.displayName?.trim() ||
    target.displayName ||
    target.email.split("@")[0] ||
    target.email;

  const colleague =
    input.inviteType === "COLLEAGUE"
      ? resolveColleaguePermissions(input.colleaguePreset, input.permissions)
      : null;

  const memberType = input.inviteType === "CLIENT" ? "CLIENT" : "COLLEAGUE";
  const memberRole = input.inviteType === "CLIENT" ? "CLIENT" : "COLLEAGUE";
  // Canonical accessLevel + legacy permissionPreset (VIEWER ≡ VIEW_ONLY).
  // Rules still whitelist VIEW_ONLY; new code prefers accessLevel.
  const accessLevel =
    input.inviteType === "CLIENT"
      ? "VIEWER"
      : colleaguePresetToAccessLevel(colleague?.preset) || "VIEWER";
  const permissionPreset =
    input.inviteType === "CLIENT"
      ? "CLIENT"
      : accessLevelToLegacyPreset(accessLevel);

  const batch = db.batch();

  batch.set(
    memberRef,
    sanitizeForFirestore({
      uid: target.uid,
      workspaceId,
      projectId,
      displayName,
      email: target.email,
      role: memberRole,
      memberType,
      accessLevel,
      permissionPreset,
      permissions: input.inviteType === "CLIENT" ? null : colleague?.permissions,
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
      ...(target.provisionedWithTemporaryPassword
        ? { mustChangePassword: true, source: "access_temporary_password" }
        : {}),
    }),
    { merge: true },
  );

  const projectPatch: Record<string, unknown> = {
    updatedAt: now,
    workspaceId,
    companyId: workspaceId,
  };
  if (input.inviteType === "CLIENT") {
    projectPatch.clientUserIds = FieldValue.arrayUnion(target.uid);
    projectPatch.staffIds = FieldValue.arrayRemove(target.uid);
  } else {
    projectPatch.staffIds = FieldValue.arrayUnion(target.uid);
    projectPatch.clientUserIds = FieldValue.arrayRemove(target.uid);
  }
  batch.set(projectRef, projectPatch, { merge: true });

  const existingCompanyRole = companyUserSnap.exists
    ? String(companyUserSnap.data()?.role || "")
    : "";
  // Keep company-admin if present. Do not stamp permanent global staff/client roles;
  // Client/Colleague live on the project member document only.
  const companyUserPatch: Record<string, unknown> = {
    email: target.email,
    displayName,
    companyId: workspaceId,
    projectIds: FieldValue.arrayUnion(projectId),
    active: true,
    onboardingComplete: true,
    updatedAt: now,
    ...(companyUserSnap.exists ? {} : { createdAt: now }),
    ...(target.provisionedWithTemporaryPassword
      ? { mustChangePassword: true }
      : {}),
  };
  if (existingCompanyRole === "admin") {
    companyUserPatch.role = "admin";
  }

  batch.set(companyUserRef, sanitizeForFirestore(companyUserPatch), { merge: true });

  // Never write emailVerified. Never overwrite defaultWorkspaceId/companyId/role
  // on an existing account — sharedWorkspaceIds drives cross-workspace discovery.
  const accountPatch: Record<string, unknown> = {
    email: target.email,
    displayName:
      (accountSnap.exists && accountSnap.data()?.displayName) || displayName,
    projectIds: FieldValue.arrayUnion(projectId),
    sharedWorkspaceIds: FieldValue.arrayUnion(workspaceId),
    active: accountSnap.exists
      ? accountSnap.data()?.active !== false
      : true,
    updatedAt: now,
  };
  if (!accountSnap.exists) {
    // Do not assign global Client/Colleague roles. Shared access is project-scoped.
    accountPatch.onboardingComplete = true;
    accountPatch.createdAt = now;
  } else {
    // Never overwrite defaultWorkspaceId / companyId / role on existing accounts.
    accountPatch.onboardingComplete = true;
  }
  if (target.provisionedWithTemporaryPassword) {
    accountPatch.accountSource = "access_provisioned";
    accountPatch.emailVerified = true;
    accountPatch.mustChangePassword = true;
    accountPatch.active = true;
  }
  batch.set(accountRef, sanitizeForFirestore(accountPatch), { merge: true });

  await batch.commit();

  await writeAuditEvent({
    workspaceId,
    projectId,
    action: "PROJECT_MEMBER_SHARED",
    performedBy: input.actorUid,
    affectedUserId: target.uid,
    newValue: {
      inviteType: input.inviteType,
      email: normalizeEmail(target.email),
      source: target.provisionedWithTemporaryPassword
        ? "access_temporary_password"
        : "direct_share",
    },
  });

  return {
    ok: true as const,
    alreadyShared: false as const,
    uid: target.uid,
    email: target.email,
    inviteType: input.inviteType,
    projectId,
    workspaceId,
    provisionedWithTemporaryPassword: target.provisionedWithTemporaryPassword,
  };
}

function isAccessProvisionedMember(
  memberData: Record<string, unknown>,
  accountData: Record<string, unknown> | undefined,
): boolean {
  if (accountData?.accountSource === "access_provisioned") return true;
  return (
    memberData.source === "access_temporary_password" &&
    String(memberData.memberType || "") === "CLIENT"
  );
}

async function otherActiveMembershipExists(
  uid: string,
  currentMemberPath: string,
): Promise<boolean> {
  const db = getAdminDb();
  const snap = await db
    .collectionGroup("members")
    .where("uid", "==", uid)
    .get();
  return snap.docs.some(
    (doc) =>
      doc.ref.path !== currentMemberPath &&
      String(doc.data()?.status || "") === "ACTIVE",
  );
}

async function deleteAuthUserBestEffort(uid: string) {
  try {
    await getAdminAuth().deleteUser(uid);
  } catch (err) {
    const code =
      typeof err === "object" && err && "code" in err
        ? String((err as { code?: string }).code || "")
        : "";
    if (code === "auth/user-not-found") return;
    throw err;
  }
}

/** True when an Auth user may be replaced for a fresh Access client provision. */
async function canReclaimAuthForAccessClient(uid: string): Promise<boolean> {
  const db = getAdminDb();
  const profileSnap = await db.doc(`users/${uid}`).get();
  const profile = profileSnap.exists
    ? (profileSnap.data() as Record<string, unknown>)
    : undefined;

  if (profile) {
    const source = String(profile.accountSource || "");
    if (source === "self_signup" || source === "admin_created") {
      return false;
    }
    if (
      source !== "access_provisioned" &&
      profile.onboardingComplete === true &&
      profile.deleted !== true
    ) {
      return false;
    }
  }

  const membersSnap = await db
    .collectionGroup("members")
    .where("uid", "==", uid)
    .get();
  const hasActive = membersSnap.docs.some(
    (doc) => String(doc.data()?.status || "") === "ACTIVE",
  );
  return !hasActive;
}

async function purgeStaleAccessClientRecords(uid: string) {
  const db = getAdminDb();
  const membersSnap = await db
    .collectionGroup("members")
    .where("uid", "==", uid)
    .get();

  const workspaces = new Set<string>();
  const batch = db.batch();
  for (const doc of membersSnap.docs) {
    batch.delete(doc.ref);
    const parts = doc.ref.path.split("/");
    if (parts[0] === "companies" && parts[1]) workspaces.add(parts[1]);
  }
  for (const workspaceId of workspaces) {
    const companyUserRef = db.doc(`companies/${workspaceId}/users/${uid}`);
    const snap = await companyUserRef.get();
    if (snap.exists) batch.delete(companyUserRef);
  }
  const accountRef = db.doc(`users/${uid}`);
  const accountSnap = await accountRef.get();
  if (accountSnap.exists) batch.delete(accountRef);
  await batch.commit();
}

async function reclaimAuthEmailForAccessClient(existing: { uid: string }) {
  if (!(await canReclaimAuthForAccessClient(existing.uid))) {
    throw new ProjectAccessError(
      "This email already has a SiteLedger account. Use another email or share with the client's existing login.",
      409,
      "email_exists",
    );
  }
  await purgeStaleAccessClientRecords(existing.uid);
  await deleteAuthUserBestEffort(existing.uid);
}

/**
 * Immediately revoke every project access reference for a member.
 */
export async function revokeProjectAccess(input: {
  actorUid: string;
  workspaceId: string;
  projectId: string;
  uid: string;
}) {
  const workspaceId = input.workspaceId.trim();
  const projectId = input.projectId.trim();
  const uid = input.uid.trim();
  if (!workspaceId || !projectId || !uid) {
    throw new ProjectAccessError(
      "Workspace, project, and user are required.",
      400,
    );
  }

  await assertCanManageProjectAccess(input.actorUid, workspaceId, projectId);

  const db = getAdminDb();
  const memberRef = db.doc(
    `companies/${workspaceId}/projects/${projectId}/members/${uid}`,
  );
  const memberSnap = await memberRef.get();
  if (!memberSnap.exists) {
    throw new ProjectAccessError("Member not found.", 404, "not_found");
  }
  const memberData = memberSnap.data() || {};
  if (
    memberData.memberType === "OWNER" ||
    memberData.permissionPreset === "OWNER"
  ) {
    throw new ProjectAccessError(
      "The project owner cannot be revoked.",
      400,
      "owner_revoke",
    );
  }

  const now = new Date().toISOString();
  const companyUserRef = db.doc(`companies/${workspaceId}/users/${uid}`);
  const accountRef = db.doc(`users/${uid}`);
  const [companyUserSnap, accountSnap] = await Promise.all([
    companyUserRef.get(),
    accountRef.get(),
  ]);
  const accountData = accountSnap.exists
    ? (accountSnap.data() as Record<string, unknown>)
    : undefined;

  const purgeAccessProvisioned =
    isAccessProvisionedMember(memberData, accountData) &&
    !(await otherActiveMembershipExists(uid, memberRef.path));

  const batch = db.batch();
  if (purgeAccessProvisioned) {
    batch.delete(memberRef);
  } else {
    batch.set(
      memberRef,
      {
        status: "REMOVED",
        updatedAt: FieldValue.serverTimestamp(),
        revokedAt: now,
        revokedBy: input.actorUid,
      },
      { merge: true },
    );
  }
  batch.set(
    db.doc(`companies/${workspaceId}/projects/${projectId}`),
    {
      clientUserIds: FieldValue.arrayRemove(uid),
      staffIds: FieldValue.arrayRemove(uid),
      updatedAt: now,
    },
    { merge: true },
  );

  if (purgeAccessProvisioned) {
    if (companyUserSnap.exists) {
      batch.delete(companyUserRef);
    }
    if (accountSnap.exists) {
      batch.delete(accountRef);
    }
  } else if (companyUserSnap.exists) {
    const projectIds = Array.isArray(companyUserSnap.data()?.projectIds)
      ? (companyUserSnap.data()?.projectIds as string[]).filter(
          (id) => id !== projectId,
        )
      : [];
    batch.set(
      companyUserRef,
      {
        projectIds,
        updatedAt: now,
      },
      { merge: true },
    );

    if (accountSnap.exists) {
      const accountProjectIds = Array.isArray(accountSnap.data()?.projectIds)
        ? (accountSnap.data()?.projectIds as string[]).filter(
            (id) => id !== projectId,
          )
        : [];
      const accountPatch: Record<string, unknown> = {
        projectIds: accountProjectIds,
        updatedAt: now,
      };
      // Drop shared workspace index when no remaining projects under this tenant.
      if (projectIds.length === 0) {
        accountPatch.sharedWorkspaceIds = FieldValue.arrayRemove(workspaceId);
      }
      batch.set(accountRef, accountPatch, { merge: true });
    }
  } else if (accountSnap.exists) {
    const accountProjectIds = Array.isArray(accountSnap.data()?.projectIds)
      ? (accountSnap.data()?.projectIds as string[]).filter(
          (id) => id !== projectId,
        )
      : [];
    batch.set(
      accountRef,
      {
        projectIds: accountProjectIds,
        sharedWorkspaceIds: FieldValue.arrayRemove(workspaceId),
        updatedAt: now,
      },
      { merge: true },
    );
  }

  await batch.commit();

  if (purgeAccessProvisioned) {
    await deleteAuthUserBestEffort(uid);
  }

  await writeAuditEvent({
    workspaceId,
    projectId,
    action: "PROJECT_MEMBER_REMOVED",
    performedBy: input.actorUid,
    affectedUserId: uid,
    newValue: purgeAccessProvisioned
      ? { source: "access_provisioned_purged" }
      : { source: "direct_unshare" },
  });

  return {
    ok: true as const,
    accessProvisionedPurged: purgeAccessProvisioned,
  };
}

type ProjectMembershipRef = {
  workspaceId: string;
  projectId: string;
  memberPath: string;
};

function parseProjectMemberDoc(
  doc: QueryDocumentSnapshot,
): ProjectMembershipRef | null {
  const parts = doc.ref.path.split("/");
  if (parts.length < 6 || parts[0] !== "companies" || parts[2] !== "projects") {
    return null;
  }
  const data = doc.data() || {};
  const status = String(data.status || "ACTIVE");
  if (status === "REMOVED") return null;
  if (data.memberType === "OWNER" || data.permissionPreset === "OWNER") {
    return null;
  }
  return {
    workspaceId: parts[1]!,
    projectId: parts[3]!,
    memberPath: doc.ref.path,
  };
}

async function listActiveProjectMemberships(
  uid: string,
): Promise<ProjectMembershipRef[]> {
  const db = getAdminDb();
  const snap = await db
    .collectionGroup("members")
    .where("uid", "==", uid)
    .get();
  const refs: ProjectMembershipRef[] = [];
  for (const doc of snap.docs) {
    const parsed = parseProjectMemberDoc(doc);
    if (parsed) refs.push(parsed);
  }
  return refs;
}

async function assertTargetNotProtectedForRemoval(
  actorUid: string,
  targetUid: string,
  targetEmail: string | null | undefined,
) {
  if (actorUid === targetUid) {
    throw new ProjectAccessError(
      "You cannot remove your own account from here.",
      403,
      "self_remove_forbidden",
    );
  }
  const normalized = normalizeAccountEmail(targetEmail);
  if (normalized === ACCOUNT_CREATOR_EMAIL) {
    throw new ProjectAccessError(
      "The account manager cannot be removed.",
      403,
      "creator_protected",
    );
  }
}

async function assertTargetHasNoProjectOrWorkspaceOwnership(uid: string) {
  const db = getAdminDb();
  const [ownedProjects, ownedWorkspaces] = await Promise.all([
    db.collectionGroup("projects").where("createdBy", "==", uid).limit(1).get(),
    db.collection("workspaces").where("ownerUid", "==", uid).limit(1).get(),
  ]);
  if (!ownedProjects.empty) {
    throw new ProjectAccessError(
      "This account owns one or more projects and cannot be removed.",
      409,
      "owns_projects",
    );
  }
  if (!ownedWorkspaces.empty) {
    throw new ProjectAccessError(
      "This account owns a workspace and cannot be removed.",
      409,
      "owns_workspaces",
    );
  }
}

async function assertActorOwnsAllActiveMemberships(
  actorUid: string,
  memberships: ProjectMembershipRef[],
) {
  const db = getAdminDb();
  for (const m of memberships) {
    const projectSnap = await db
      .doc(`companies/${m.workspaceId}/projects/${m.projectId}`)
      .get();
    if (!projectSnap.exists) continue;
    const data = projectSnap.data() || {};
    if (data.status === "trashed" || data.status === "purging") continue;
    if (String(data.createdBy || "") !== actorUid) {
      throw new ProjectAccessError(
        "This member has project access outside the projects you created. Remove those assignments before deleting the account.",
        403,
        "foreign_membership",
      );
    }
  }
}

/**
 * Remove a client or colleague from all projects the actor created, then delete
 * the Firebase Auth user when no other active project memberships remain.
 */
export async function removeAccessMember(input: {
  actorUid: string;
  targetUid: string;
}) {
  const actorUid = input.actorUid.trim();
  const targetUid = input.targetUid.trim();
  if (!actorUid || !targetUid) {
    throw new ProjectAccessError(
      "Actor and target user are required.",
      400,
      "missing_fields",
    );
  }

  const db = getAdminDb();
  const accountRef = db.doc(`users/${targetUid}`);
  const accountSnap = await accountRef.get();
  const accountData = accountSnap.exists
    ? (accountSnap.data() as Record<string, unknown>)
    : undefined;
  const targetEmail = String(
    accountData?.email || "",
  ).trim();

  await assertTargetNotProtectedForRemoval(
    actorUid,
    targetUid,
    targetEmail || null,
  );
  await assertTargetHasNoProjectOrWorkspaceOwnership(targetUid);

  const activeMemberships = await listActiveProjectMemberships(targetUid);
  await assertActorOwnsAllActiveMemberships(actorUid, activeMemberships);

  if (!activeMemberships.length) {
    let authExists = false;
    try {
      await getAdminAuth().getUser(targetUid);
      authExists = true;
    } catch {
      authExists = false;
    }
    if (!authExists) {
      return { ok: true as const, alreadyRemoved: true };
    }
    await deleteAuthUserBestEffort(targetUid);
    return { ok: true as const, alreadyRemoved: true };
  }

  const seenProjects = new Set<string>();
  const uniqueProjects = activeMemberships
    .filter((m) => {
      const key = `${m.workspaceId}/${m.projectId}`;
      if (seenProjects.has(key)) return false;
      seenProjects.add(key);
      return true;
    })
    .sort((a, b) =>
      `${a.workspaceId}/${a.projectId}`.localeCompare(
        `${b.workspaceId}/${b.projectId}`,
      ),
    );

  for (const m of uniqueProjects) {
    await assertCanManageProjectAccess(
      actorUid,
      m.workspaceId,
      m.projectId,
    );
    await revokeProjectAccess({
      actorUid,
      workspaceId: m.workspaceId,
      projectId: m.projectId,
      uid: targetUid,
    });
  }

  const remaining = await listActiveProjectMemberships(targetUid);
  if (remaining.length > 0) {
    throw new ProjectAccessError(
      "Some project access could not be removed. Retry removal.",
      500,
      "membership_leftover",
    );
  }

  const accountSnapAfter = await accountRef.get();
  if (accountSnapAfter.exists) {
    const now = new Date().toISOString();
    const source = String(accountSnapAfter.data()?.accountSource || "");
    if (source === "access_provisioned") {
      await accountRef.delete();
    } else {
      await accountRef.set(
        sanitizeForFirestore({
          active: false,
          deleted: true,
          authDeleted: true,
          projectIds: [],
          sharedWorkspaceIds: [],
          updatedAt: now,
          removedFromAccessAt: now,
          removedFromAccessBy: actorUid,
        }),
        { merge: true },
      );
    }
  }

  await deleteAuthUserBestEffort(targetUid);

  const actorSnap = await db.doc(`users/${actorUid}`).get();
  const actorData = actorSnap.data() || {};
  const workspaceId = String(
    actorData.defaultWorkspaceId || actorData.companyId ||
      uniqueProjects[0]?.workspaceId ||
      "",
  ).trim();

  if (workspaceId) {
    await writeAuditEvent({
      workspaceId,
      action: "PROJECT_MEMBER_REMOVED",
      performedBy: actorUid,
      affectedUserId: targetUid,
      newValue: {
        email: targetEmail || null,
        projectCount: uniqueProjects.length,
        source: "access_remove_member",
      },
    });
  }

  return { ok: true as const, uid: targetUid };
}

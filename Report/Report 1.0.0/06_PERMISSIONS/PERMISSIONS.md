# Permission decisions (PER-001–012)

**Rules** (`firestore.rules`): `accountIsActive`, `signedIn`, `canManageProject`, `colleagueAllows(companyId, projectId, key)`, `canPublishToClient`, `isAssignedClient`, Storage helpers mirroring media visibility.

**Server** (`project-permissions.ts`): `assertProjectPermission`, `assertClientVisibleAllowed` — used before destructive media/Bunny operations.

**Management** (`account-management.ts`, PER-011): email allowlist for `/management` nav; APIs use `verifyAccountCreatorRequest` (FUN-006).

**Known gap**: PER-003 meta read is wider than tenant membership (defect D001). API profile missing gap D004 vs PER-001.
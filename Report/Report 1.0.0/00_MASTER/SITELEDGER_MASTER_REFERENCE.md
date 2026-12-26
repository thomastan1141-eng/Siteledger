# SiteLedger — Master System Reference (Report 1.0.0)

Independent engineering reference for the SiteLedger codebase baseline at git `1e77a68`. Evidence paths refer to the authorized tree and mirror under `21_SOURCE_CODE/`.

---

## 1. System purpose

SiteLedger (package name `projecttrack`) is a multi-tenant construction / project progress platform: staff manage **projects**, **media**, **schedules**, **daily plans**, **journals**, and **purchases**; **clients** consume a filtered portal view. Data is isolated per company workspace (`companies/{workspaceId}`) and per project. Evidence: `README.md`, `src/lib/constants.ts`, staff nav in `src/components/progress/staff-shell.tsx`.

## 2. Architecture

- **Frontend**: Next.js 16 App Router, React 19, client components for interactive modules; route groups `(staff)` and `(client)`.
- **Backend**: Next.js Route Handlers under `src/app/api/**/route.ts` using `firebase-admin` (no separate Cloud Functions runtime).
- **Data**: Cloud Firestore (primary), Cloud Storage (binary media), Bunny.net (video pipeline).
- **Hosting**: Firebase App Hosting (`apphosting.yaml`). Evidence: `firebase.json`, `DEC-012` in `MASTER_ID_REGISTRY.csv`.

```text
Browser → Next.js (RSC + client) → Firebase Auth ID token
              ↓ Bearer token
         API route → Admin SDK → Firestore / Storage / Auth
              ↓
         Bunny REST / webhooks (video)
```

## 3. Technology stack

| Layer | Technology | Evidence |
|-------|------------|----------|
| UI | Next 16.2.12, Tailwind 4 | `package.json` |
| Auth | Firebase Auth | `src/lib/firebase.ts` |
| DB | Firestore | `firestore.rules` |
| Files | Storage + Sharp thumbnails | `storage.rules`, `scripts/backfill-thumbnails.ts` |
| Video | Bunny + tus upload | `src/lib/bunny/*`, `api/bunny/*` |
| Tests | Vitest + rules-unit-testing | `vitest.config.ts`, `vitest.rules.config.ts` |

## 4. Modules (MOD-xxx)

| ID | Module | Entry / service |
|----|--------|-----------------|
| MOD-001 | Dashboard | `(staff)/dashboard/page.tsx` |
| MOD-002 | Projects | `services/projects.ts`, `project-directory.ts` |
| MOD-003 | Media | `services/media.ts`, `hooks/use-media-page.ts` |
| MOD-004 | Journal | `services/updates.ts`, `journal-composer.tsx` |
| MOD-005 | Schedule / daily plans | `services/schedule.ts`, `daily-plans.ts` |
| MOD-006 | Auth | `auth-context.tsx`, `server/auth.ts` |
| MOD-007 | Client portal | `(client)/client/*` |
| MOD-008 | Purchases | `services/purchases.ts` |
| MOD-009 | Overview 3D | `overview-3d.tsx` |
| MOD-012 | Access | `(staff)/access/page.tsx`, `project-access.ts` |
| MOD-013 | Bunny | `bunny/server.ts`, video API routes |
| MOD-014 | Account management | `(staff)/management/page.tsx` |
| MOD-015 | Purge cron | `api/cron/purge-trashed` |

Full list: `MASTER_ID_REGISTRY.csv`.

## 5. Account types

- **Tenant admin / company admin**: company-level roles in `companies/{id}/users` and bootstrap via `meta/setup` (PER-003). Evidence: `firestore.rules` `isCompanyAdmin`, `isTenantAdmin`.
- **Staff (project creator)**: `projects.createdBy`; full manage when creator (DEC-001).
- **Colleague**: ACTIVE `members` doc with preset permissions (`COLLEAGUE`, access levels). Evidence: `types.ts`, `permissions.ts`.
- **Client**: `memberType` CLIENT, VIEWER, client-visible flags on schedule/media/journal. Evidence: rules `isAssignedClient`.
- **Managed accounts**: provisioned via `/management` (`create-managed-account.ts`), `accountSource` distinctions in `account-creation.ts`.
- **Access-provisioned client**: `accountSource: access_provisioned`, `mustChangePassword` (DEC-007). Evidence: `project-access.ts`, `auth-context.tsx`.

## 6. Permission architecture

- **Firestore rules** are authoritative for client-side reads/writes; functions like `canManageProject`, `colleagueAllows`, `accountIsActive()`. Evidence: `firestore.rules`.
- **Server APIs** re-check via `assertProjectPermission`, `assertCanManageProjectAccess`, `verifyAuthenticatedRequest`. Evidence: `project-permissions.ts`, `invitations.ts`.
- **Project scope**: creator OR uid in `staffIds`/`clientUserIds` **and** ACTIVE member doc (DEC-001, DEC-002). Evidence: rules L348–370.
- **Company admin does not** inherit project access (explicit comment rules L348–352).

Details: `06_PERMISSIONS/PERMISSIONS.md`.

## 7. Authentication lifecycle (LIF-006 / MOD-006)

1. Sign-in via Firebase Auth (`login/page.tsx`).
2. Profile loaded from `users/{uid}` in `auth-context.tsx`.
3. Inactive/deleted profiles rejected in `verifyBearerToken` when profile exists (DEC-006).
4. Email verification flow: `verify-email/page.tsx`.
5. Forced password change: `mustChangePassword` → `/set-password` + `api/access/clear-password-flag`.
6. Onboarding: `api/onboarding` with `verifyOnboardingRequest` (allows missing profile FUN-005).

**Defect**: missing profile defaults to allow in `assertProfileAllowsSession` (D004).

## 8. Admin lifecycle

1. First user creates `companies/{id}/meta/setup` and company user admin record (rules meta/users create paths).
2. `api/onboarding` completes workspace linkage (server).
3. Tenant admin manages categories, reminders (rules `canAccessTenant`).

## 9. Client lifecycle

1. Staff shares project via Access with CLIENT + temporary password (WIR-001).
2. Server may create Auth user + member doc (`resolveShareTarget` in `project-access.ts`).
3. Client logs in → redirect to set password if `mustChangePassword`.
4. Client portal routes under `/client/*` with visibility-filtered data (rules + UI).

## 10. Colleague lifecycle

1. Share with COLLEAGUE + preset (`shareProjectAccess`).
2. Optional invitation flow: `invitations/*` APIs + `invite/[token]`.
3. Permissions enforced via `member.permissions` and `colleagueAllows` in rules.

## 11. Project lifecycle

1. Create: `api/projects/create` + Firestore project doc under `companies/{ws}/projects/{id}`.
2. Discovery: `listProjectsForUser` (FUN-003) — owned + ACTIVE memberships only.
3. Trash: status `trashed` → `api/projects/[id]/trash`, restore, purge endpoints.
4. Cron: `api/cron/purge-trashed` scans collectionGroup projects (MOD-015).

Evidence: `services/projects.ts`, `project-directory.ts`.

## 12. Firebase architecture (FB-xxx)

| Component | Role | Verification |
|-----------|------|----------------|
| Auth | Identity, disabled flag | SOURCE_CODE + EMULATOR (partial) |
| Firestore | All structured data | LOCAL_CONFIGURATION + EMULATOR_VERIFIED (tests) |
| Storage | Media bytes | LOCAL_CONFIGURATION + EMULATOR_VERIFIED |
| App Hosting | Next server | LOCAL_CONFIGURATION |
| Cloud Functions | **Not used** | `firebase.json` |

## 13. Firestore relationships (DB-xxx)

- Global `users/{uid}` profile index (projectIds, sharedWorkspaceIds, flags).
- `companies/{companyId}` tenant root; `projects/{projectId}` holds `staffIds`, `clientUserIds`, `createdBy`, `workspaceId`.
- Subcollections: `members`, `media`, `schedule`, `dailyPlans`, `updates`, `purchases`, `invitations`.
- Parallel `workspaces/{id}` legacy paths still in rules for membership. Evidence: `firestore.rules` top sections.

## 14. Storage architecture

Paths derived from `media-storage-paths.ts`; rules tie read/write to project membership and media visibility. Secure image component uses tokenized access patterns. Evidence: `storage.rules`, `secure-storage-image.tsx`, tests `storage-permissions.test.ts`.

## 15. Bunny integration (MOD-013)

- Create upload session → client tus upload → webhook / sync routes update Firestore media docs.
- Playback via signed URL route `api/bunny/videos/[mediaId]/playback`.
- Config: `server/bunny-config.ts`, env via App Hosting secrets (names only in repo).

## 16. API architecture (API-001–035)

All HTTP APIs listed in `16_API/API_INVENTORY.csv`. Pattern: extract Bearer → `verifyAuthenticatedRequest` or specialized verifier → Admin SDK mutation → JSON response.

## 17. Function relationships (FUN-xxx)

Server orchestration concentrates in `src/lib/server/*` (see registry). APIs are thin wrappers calling these functions. No background workers except HTTP cron.

## 18. Business decisions (DEC-xxx)

Documented in `17_BUSINESS_DECISIONS/DECISIONS.md` with registry cross-refs.

## 19. Data ownership

- **User-owned**: Auth record; `users/{uid}` profile.
- **Tenant-owned**: company collections; audit events server-only write.
- **Project-owned**: media, schedule, etc., scoped by `workspaceId` + `projectId` on every query (global multi-project rule).

## 20. Data synchronization

- Share/unshare: atomic batch updates member doc + project id arrays (`staffIds` / `clientUserIds`). Evidence: `project-access.ts`.
- Thumbnail backfill: CLI script with required `workspaceId` + `projectId` params (`scripts/backfill-thumbnails.ts`).
- Media processing: Bunny webhook + `sync-processing` route.

## 21. Error handling

- API errors use thrown objects with `status` (auth.ts pattern).
- `InactiveAccountError` → 403 `account_inactive`.
- Client UI: `auth-errors.ts`, form errors on Access page.

## 22. Background operations

- `api/cron/purge-trashed` — requires `CRON_SECRET` header (D007).
- Maintenance scripts in `scripts/` (manual CLI, not scheduled in repo).

## 23. Deployment architecture

- Deploy Firestore/Storage rules via Firebase CLI (historical commits reference this).
- App Hosting builds Next from repo (`apphosting.yaml`).
- Environment: `.env.example` documents local; production secrets NOT in repo (redaction log in `01_BASELINE/REDACTION_LOG.md`).

## 24. Legacy compatibility

- `permissionPreset` alongside `accessLevel` (comments in `project-access.ts`).
- Schedule `clientVisible` defaults true when missing (DEC-013).
- `companyId` field mirrored with `workspaceId` on project patches.

## 25. Known technical limitations

- Firestore `list` rules cannot `get()` member doc — dual gate only on `get` (rules comment L350–352).
- collectionGroup queries require broad indexes (`firestore.indexes.json`).
- `workspaces/*/members` vs project `members` — filtered in `isProjectMemberDoc` (D008).

## 26. Confirmed defects

See `20_FINDINGS/DEFECT_REGISTER.csv` — **D001, D003, D004, D007, D010** confirmed in source; others suspected or not verified.

## 27. Unverified production behaviour

See `22_VERIFICATION/UNVERIFIED_ITEMS.md` (App Hosting revision, live rules, Auth console, cron).

## 28. Module dependencies

```text
MOD-006 Auth → all staff/client routes + every API
MOD-002 Projects → MOD-003 Media, MOD-004 Journal, MOD-005 Schedule, MOD-008 Purchases
MOD-012 Access → MOD-006, MOD-002 (membership arrays)
MOD-014 Management → FUN-007/008/012, APIs admin/users/*
MOD-013 Bunny → MOD-003 Media
MOD-015 Cron → MOD-002 trash statuses
```

---

*Report 1.0.0 — read-only baseline. No repairs applied.*
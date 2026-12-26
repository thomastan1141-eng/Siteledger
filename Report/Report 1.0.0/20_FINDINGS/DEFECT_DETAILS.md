# Defect details — Report 1.0.0

## D001 — Company `meta` readable by any signed-in user

- **Severity**: P1 | **Status**: CONFIRMED | **Module**: MOD-006
- **File**: `firestore.rules` ~283–290
- **Actual**: `match /meta/{docId}` allows `read` when `accountIsActive() && signedIn()` with **no** `companyId` membership check.
- **Expected**: Only workspace members / company users / tenant admins for that `companyId` should read company meta (including setup completion flags).
- **Root cause**: Over-broad read predicate on meta subcollection.
- **Evidence**: `21_SOURCE_CODE/firestore.rules`; rules tests may not cover cross-tenant meta read.
- **Affected**: All account types with valid Auth session.
- **Repair direction**: Tie read to `isWorkspaceMember(companyId) || hasCompanyUser(companyId) || isAccountTenantAdmin(companyId)`.
- **Regression tests**: Add rules test: user A cannot read `companies/{B}/meta/setup`.

## D002 — `grantProjectAccessToUid` skips `companies/{id}/users` mirror

- **Severity**: P2 | **Status**: SUSPECTED (code path confirmed; user-visible impact depends on features reading company user mirror)
- **Related**: FUN-012 vs FUN-011
- **Files**: `src/lib/server/grant-project-access.ts` (batch ends at `users/{uid}` only); `src/lib/server/project-access.ts` ~226+ writes `companyUserRef`.
- **Actual**: Account Management allocation uses grant helper without company user document.
- **Expected**: Same mirror model as Access share for consistent `hasCompanyUser` / staff-side reads.
- **Repair direction**: Reuse share batch logic or extract shared writer.
- **Tests**: Extend `management-api-flow.test.ts` / integration assertion on `companies/x/users/y`.

## D003 — `dailyPlans` missing client publish gate

- **Severity**: P2 | **Status**: CONFIRMED
- **File**: `firestore.rules` — compare `schedule` (lines 454–470) vs `dailyPlans` (484–491)
- **Actual**: Colleagues with `updateSchedule` can create/update `dailyPlans` without `canPublishToClient` when setting `clientVisible`.
- **Expected**: Parity with `schedule` create/update guards.
- **Evidence**: `21_SOURCE_CODE/firestore.rules`; unit test `daily-plans-visibility.test.ts` covers client read defaults, not colleague publish abuse.
- **Repair direction**: Copy schedule publish guards onto dailyPlans writes.

## D004 — API auth allows missing `users/{uid}` profile

- **Severity**: P1 | **Status**: CONFIRMED
- **File**: `src/lib/server/auth.ts` `assertProfileAllowsSession` lines 33–36
- **Actual**: When profile missing and `allowMissingProfile` not set, function **returns without error** (does not throw).
- **Expected**: Default-deny for routes using `verifyAuthenticatedRequest` unless explicitly onboarding.
- **Note**: `verifyOnboardingRequest` passes `allowMissingProfile: true` (intended).
- **Repair direction**: Throw 403 when profile missing on default verification path.
- **Tests**: `inactive-auth-bypass.test.ts` family; add missing-profile API denial case.

## D005 — Production Firebase config parity

- **Severity**: P2 | **Status**: NOT_VERIFIED
- **Evidence**: LOCAL_CONFIGURATION in repo only; no deploy read during audit.

## D006 — Client share copy vs existing Auth user

- **Severity**: P3 | **Status**: SUSPECTED
- **UI**: `access/page.tsx` describes creating client login with temporary password.
- **Server**: `resolveShareTarget` in `project-access.ts` may attach to existing users — behavior must match product copy when email already registered.

## D007 — Cron purge secret not in committed App Hosting env

- **Severity**: P3 | **Status**: CONFIRMED (repo); production NOT_VERIFIED
- **File**: `apphosting.yaml` — no `CRON_SECRET` entry in snapshot; route `api/cron/purge-trashed` expects header secret.

## D008 — collectionGroup(`members`) collision guard

- **Severity**: P4 | **Status**: OBSERVATION (mitigated in code)
- **File**: `project-directory.ts` `isProjectMemberDoc` comment and checks.

## D009 — Rules vs API inactive enforcement gap

- **Severity**: P2 | **Status**: SUSPECTED
- **Related**: D004; Firestore rules use `accountIsActive()` on reads; API may accept tokens before profile exists.

## D010 — Bunny webhook verification

- **Severity**: P3 | **Status**: CONFIRMED in tests; production NOT_VERIFIED

## D011 — Management UI gating

- **Severity**: P4 | **Status**: OBSERVATION
- **File**: `account-management.ts` + `staff-shell.tsx`; APIs use `verifyAccountCreatorRequest` — verify allowlist parity.

## D012 — Index deployment drift

- **Severity**: P2 | **Status**: SUSPECTED / NOT_VERIFIED
- **File**: `firestore.indexes.json` many collectionGroup indexes required by Admin SDK queries.
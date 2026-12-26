# Server functions (`src/lib/server`)

| FUN ID | Function | File |
|--------|----------|------|
| FUN-001 | shareProjectAccess | project-access.ts |
| FUN-002 | revokeProjectAccess | project-access.ts |
| FUN-003 | listProjectsForUser | project-directory.ts |
| FUN-004 | verifyAuthenticatedRequest | auth.ts |
| FUN-005 | verifyOnboardingRequest | auth.ts |
| FUN-006 | verifyAccountCreatorRequest | account-creator-auth.ts |
| FUN-007 | createManagedAccount | create-managed-account.ts |
| FUN-008 | deleteManagedAccount | delete-managed-account.ts |
| FUN-009 | assertProjectPermission | project-permissions.ts |
| FUN-010 | deleteProjectMediaItem | delete-media.ts |
| FUN-012 | grantProjectAccessToUid | grant-project-access.ts |
| FUN-013 | writeAuditEvent | audit.ts |

Additional helpers: `invitations.ts`, `managed-accounts.ts`, `registration.ts`, `delete-collection.ts`, `idempotency.ts`, `bunny-config.ts`.
# Lifecycles (LIF-001–008)

| ID | Flow | Steps | Evidence |
|----|------|-------|----------|
| LIF-001 | Admin onboarding | Auth signup → POST `/api/onboarding` → company/meta | `onboarding/route.ts` |
| LIF-002 | Client password reset | Login → `/set-password` → clear flag API | `set-password/page.tsx`, `clear-password-flag` |
| LIF-003 | Invitation | create → email token → accept | `invitations/*`, `invite/[token]` |
| LIF-004 | Share/unshare | Access UI → share API → member + arrays | `project-access.ts` |
| LIF-005 | Managed account | Management UI → admin APIs → Auth+Firestore | `create-managed-account.ts` |
| LIF-006 | Project trash | trash → restore → purge/cron | project trash routes, cron |
| LIF-007 | Video upload | create-upload → tus → webhook/sync | bunny routes |
| LIF-008 | Email verify | verify-email page + Auth state | `verify-email/page.tsx` |
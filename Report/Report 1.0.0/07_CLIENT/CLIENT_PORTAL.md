# Client portal

Routes: `src/app/(client)/client/*` (home, gallery, videos, timeline, purchases, completed, account). Shell: `client-shell.tsx`. Data visibility enforced by Firestore rules (`isAssignedClient`, visibility fields).

Lifecycle: LIF-002 temporary password → set-password.
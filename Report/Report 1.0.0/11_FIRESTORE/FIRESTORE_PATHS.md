# Firestore paths (DB-001–012)

Documented in `firestore.rules` match blocks. Company tenant root: `companies/{companyId}` with subcollections `projects`, `users`, `meta`, `workCategories`, `reminders`, `auditEvents`.

Project subcollections: `members`, `invitations`, `schedule`, `dailyPlans`, `updates`, `media`, `purchases` (+ `private`).

Global: `users/{userId}`, `workspaces/{workspaceId}/members`.

Indexes: `firestore.indexes.json` (collectionGroup for projects, members, media, invitations, etc.).